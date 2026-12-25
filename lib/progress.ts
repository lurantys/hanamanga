import { normalizeTitleKey } from "./title";
import { getLibrarySnapshot, setLibraryStatus } from "./library";

export type ProgressEntry = {
  mangaId: string;
  chapterId: string;
  chapterLabel: string;
  /** Lets a saved chapter resolve on another provider if its ID is gone. */
  chapterNumber?: number | null;
  mangaTitle: string;
  coverUrl?: string | null;
  scrollFraction: number;
  mangaFraction?: number;
  updatedAt: number;
};

type ContinueHeroManga = {
  id: string;
  title: string;
  coverUrl?: string | null;
  bannerUrl?: string | null;
  rating?: number;
  description?: string;
  status?: string;
  year?: number;
  follows?: number;
};

type ContinueHeroSnapshot = {
  manga: ContinueHeroManga;
  chapterId: string;
  chapterLabel: string;
  chapterNumber?: number | null;
  scrollFraction: number;
  mangaFraction?: number;
  updatedAt: number;
};

function numberFromLabel(label: string): number | null {
  const match = label.match(/(?:chapter|ch\.?)\s*(\d+(?:\.\d+)?)/i)
    ?? label.match(/^(\d+(?:\.\d+)?)\b/);
  return match ? Number(match[1]) : null;
}

/**
 * Label to store in the account. Synced rows have no chapter number column, so
 * a title-only label such as "Day 2" gets its number added ("Chapter 2: Day 2")
 * for progressReadHref to read back on any device.
 */
export function syncedChapterLabel(entry: { chapterLabel: string; chapterNumber?: number | null }): string {
  const { chapterLabel, chapterNumber } = entry;
  if (chapterNumber == null || numberFromLabel(chapterLabel) === chapterNumber) return chapterLabel;
  const prefix = `Chapter ${chapterNumber}`;
  return !chapterLabel || chapterLabel === "Chapter" ? prefix : `${prefix}: ${chapterLabel}`;
}

/**
 * Reader link for saved progress. Includes `?chapter=N` so a chapter ID from
 * a provider that is no longer available (e.g. Atsu) still resolves by number.
 * Older saves have no number, so it is read from labels like "Chapter 23".
 */
export function progressReadHref(
  mangaId: string,
  entry: { chapterId: string; chapterLabel?: string; chapterNumber?: number | null },
): string {
  const number = entry.chapterNumber ?? numberFromLabel(entry.chapterLabel ?? "");
  const base = `/read/${mangaId}/${encodeURIComponent(entry.chapterId)}`;
  return number != null && Number.isFinite(number) ? `${base}?chapter=${number}` : base;
}

const STORAGE_KEY = "hana:progress";
const CONTINUE_HERO_STORAGE_KEY = "hana:continue-hero";
export const CONTINUE_HERO_EVENT = "hana:continue-hero-updated";
export const PROGRESS_EVENT = "hana:progress-updated";

let activeUserId: string | null = null;

function effectiveProgressKey(): string {
  return activeUserId ? `${STORAGE_KEY}:${activeUserId}` : STORAGE_KEY;
}

function effectiveHeroKey(): string {
  return activeUserId ? `${CONTINUE_HERO_STORAGE_KEY}:${activeUserId}` : CONTINUE_HERO_STORAGE_KEY;
}

export function getProgressUserId(): string | null {
  return activeUserId;
}

let cachedHeroSnapshot: ContinueHeroSnapshot | null | undefined;
let cachedContinueSorted: ProgressEntry[] | null = null;
const cachedContinueSlices = new Map<number, ProgressEntry[]>();
let cachedProgressMap: Record<string, ProgressEntry> | null = null;

export function setProgressUserId(userId: string | null): void {
  if (activeUserId === userId) return;
  activeUserId = userId;
  cachedProgressMap = null;
  cachedHeroSnapshot = undefined;
  cachedContinueSorted = null;
  cachedContinueSlices.clear();
}

function readAll(): Record<string, ProgressEntry> {
  if (typeof window === "undefined") return {};
  if (cachedProgressMap) return cachedProgressMap;
  try {
    const raw = window.localStorage.getItem(effectiveProgressKey());
    cachedProgressMap = raw ? (JSON.parse(raw) as Record<string, ProgressEntry>) : {};
  } catch {
    cachedProgressMap = {};
  }
  return cachedProgressMap;
}

function writeAll(map: Record<string, ProgressEntry>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(effectiveProgressKey(), JSON.stringify(map));
    cachedProgressMap = map;
    cachedContinueSorted = null;
    cachedContinueSlices.clear();
    window.dispatchEvent(new CustomEvent(PROGRESS_EVENT));
  } catch {
    // storage full or blocked — ignore
  }
}

export function invalidateProgressCache(): void {
  cachedProgressMap = null;
  cachedContinueSorted = null;
  cachedContinueSlices.clear();
}

/** Replace the entire progress map (used by sync/import). */
export function replaceProgress(map: Record<string, ProgressEntry>): void {
  writeAll(map);
}

export function saveProgress(entry: ProgressEntry): void {
  const map = readAll();
  map[entry.mangaId] = entry;
  writeAll(map);
  // Reading progress promotes a saved title to Reading; never add unsaved
  // titles to the library as a side effect of opening the reader.
  // Reading after completion keeps the user's explicit Read state until
  // they choose Mark as unread.
  if (getLibrarySnapshot()[entry.mangaId]?.status !== "read") {
    setLibraryStatus(entry.mangaId, "reading");
  }
}

export function getProgress(
  mangaId: string,
  alternateIds?: (string | null | undefined)[],
  mangaTitle?: string | null,
): ProgressEntry | null {
  const map = readAll();
  if (!map || Object.keys(map).length === 0) return null;

  // 1. Direct match
  if (map[mangaId]) return map[mangaId];

  // 2. Decode/Encode variations
  const keysToTry: string[] = [];
  try {
    const decoded = decodeURIComponent(mangaId);
    if (decoded !== mangaId) keysToTry.push(decoded);
    const encoded = encodeURIComponent(mangaId);
    if (encoded !== mangaId) keysToTry.push(encoded);
  } catch {
    // ignore
  }

  // 3. Prefix variations: al:123 <-> 123, atsu:123 <-> 123
  for (const k of [mangaId, ...keysToTry]) {
    if (k.startsWith("al:")) {
      keysToTry.push(k.slice(3));
      keysToTry.push(`al%3A${k.slice(3)}`);
    } else if (k.startsWith("al%3A")) {
      keysToTry.push(k.slice(5));
      keysToTry.push(`al:${k.slice(5)}`);
    } else if (k.startsWith("atsu:")) {
      keysToTry.push(k.slice(5));
      keysToTry.push(`atsu%3A${k.slice(5)}`);
    } else if (k.startsWith("atsu%3A")) {
      keysToTry.push(k.slice(7));
      keysToTry.push(`atsu:${k.slice(7)}`);
    } else {
      keysToTry.push(`al:${k}`);
      keysToTry.push(`atsu:${k}`);
    }
  }

  // 4. Alternate IDs (e.g. from catalog/atsu match/links)
  if (alternateIds?.length) {
    for (const alt of alternateIds) {
      if (!alt) continue;
      keysToTry.push(alt);
      try {
        const decoded = decodeURIComponent(alt);
        if (decoded !== alt) keysToTry.push(decoded);
      } catch {
        // ignore
      }
    }
  }

  for (const key of keysToTry) {
    if (map[key]) return map[key];
  }

  // 5. Fallback: exact title match only (no token-subset fuzzy match).
  // Previously used titleHits which treated "Jujutsu Kaisen" ⊂ "Jujutsu Kaisen 0"
  // as same work, causing Continue/Chapter 145 to leak onto spin-offs/sequels.
  if (mangaTitle) {
    const normalizedTarget = normalizeTitleKey(mangaTitle);
    if (normalizedTarget) {
      for (const entry of Object.values(map)) {
        if (entry.mangaTitle && normalizeTitleKey(entry.mangaTitle) === normalizedTarget) {
          return entry;
        }
      }
    }
  }

  return null;
}

export function getAllProgress(): Record<string, ProgressEntry> {
  return readAll();
}

export function subscribeProgress(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === effectiveProgressKey()) invalidateProgressCache();
    onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(PROGRESS_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(PROGRESS_EVENT, onChange);
  };
}

export function getContinueList(limit = 18): ProgressEntry[] {
  if (!cachedContinueSorted) {
    cachedContinueSorted = Object.values(readAll()).sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
    cachedContinueSlices.clear();
  }
  // Return a stable reference per limit: useSyncExternalStore subscribers
  // (ContinueRow, library page) require getSnapshot to return the same
  // object unless the underlying data changed, otherwise React throws
  // an infinite-loop error and the error boundary takes over the page.
  let slice = cachedContinueSlices.get(limit);
  if (!slice) {
    slice = cachedContinueSorted.slice(0, limit);
    cachedContinueSlices.set(limit, slice);
  }
  return slice;
}

export function saveContinueHero(snapshot: ContinueHeroSnapshot): void {
  if (typeof window === "undefined") return;
  // Reader updates contain progress and a cover, but must not erase artwork
  // and metadata already fetched for this title.
  const previous = readContinueHero();
  if (previous?.manga.id === snapshot.manga.id) {
    snapshot = {
      ...snapshot,
      manga: {
        ...previous.manga,
        ...snapshot.manga,
        bannerUrl: snapshot.manga.bannerUrl || previous.manga.bannerUrl,
        description: snapshot.manga.description || previous.manga.description,
        rating: snapshot.manga.rating || previous.manga.rating,
      },
    };
  }
  try {
    window.localStorage.setItem(effectiveHeroKey(), JSON.stringify(snapshot));
    cachedHeroSnapshot = snapshot;
    window.dispatchEvent(new CustomEvent(CONTINUE_HERO_EVENT));
  } catch {
    // storage full or blocked — ignore
  }
}

export function invalidateContinueHero(): void {
  cachedHeroSnapshot = undefined;
}

export function readContinueHero(): ContinueHeroSnapshot | null {
  if (typeof window === "undefined") return null;
  if (cachedHeroSnapshot !== undefined) return cachedHeroSnapshot;
  try {
    const raw = window.localStorage.getItem(effectiveHeroKey());
    cachedHeroSnapshot = raw
      ? (JSON.parse(raw) as ContinueHeroSnapshot)
      : null;
  } catch {
    cachedHeroSnapshot = null;
  }
  return cachedHeroSnapshot;
}

export function clearProgress(mangaId: string): void {
  const map = readAll();
  if (map[mangaId]) {
    delete map[mangaId];
    writeAll(map);
  }
}

export function subscribeContinueHero(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === effectiveHeroKey()) {
      invalidateContinueHero();
      onChange();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CONTINUE_HERO_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CONTINUE_HERO_EVENT, onChange);
  };
}
