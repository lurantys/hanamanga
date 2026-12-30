import { cache } from "react";
import { stableCache } from "@/lib/stable-cache";
import { withDeadline } from "./deadline";
import type { Manga, MangaListResult } from "./mangadex";
import {
  AniListError, fetchAniListById, fetchAniListList, searchAniList, searchAniListByAuthor,
} from "./anilist";
import { readMangaSnapshot, saveMangaSnapshot } from "./manga-snapshot";
import { parseMangaId } from "./source";
import { sameTitle } from "./title";
import type { SortKey } from "./genres";

const CATALOG_PAGE_SIZE = 24;
const SEARCH_POOL_SIZE = 60;

type BrowseOptions = {
  sort: SortKey;
  genres: string[];
  status?: string;
  rating?: string;
  origin?: string;
  yearFrom?: number;
  yearTo?: number;
  minScore?: number;
  page?: number;
};

async function fetchBrowseUncached({ page = 1, ...options }: BrowseOptions) {
  return fetchAniListList({
    ...options,
    limit: CATALOG_PAGE_SIZE,
    offset: (page - 1) * CATALOG_PAGE_SIZE,
  });
}

const cachedBrowseCatalog = stableCache(fetchBrowseUncached,
  ["catalog-browse-al-v4"], { revalidate: 300, tags: ["catalog-browse"] });

// Deep browse pages are crawler territory (page=1..N enumerations) and
// almost never re-hit. Persisting each one to the Data Cache burns
// ISR-write quota for zero benefit, so pages past this cut fetch fresh.
const BROWSE_CACHED_PAGES = 25;

export async function fetchBrowseCatalog(options: BrowseOptions): Promise<MangaListResult> {
  // Sort genres so equivalent filter sets share one cache key regardless
  // of the order query params arrived in.
  const normalized: BrowseOptions = {
    ...options,
    genres: [...options.genres].sort(),
    page: Math.max(1, options.page ?? 1),
  };
  return (normalized.page ?? 1) > BROWSE_CACHED_PAGES
    ? fetchBrowseUncached(normalized)
    : cachedBrowseCatalog(normalized);
}

const cachedSearchCatalog = stableCache(
  (query: string) => searchAniList(query, SEARCH_POOL_SIZE),
  ["catalog-search-al-v4"],
  { revalidate: 300 },
);

const cachedAuthorCatalog = stableCache(
  (author: string) => searchAniListByAuthor(author, SEARCH_POOL_SIZE),
  ["catalog-author-search-al-v4"],
  { revalidate: 300 },
);

// Search keys are raw user input with unbounded cardinality ("fire force",
// "Fire Force ", "FIRE  FORCE", ...). Normalize so cosmetic variants share
// one Data Cache entry, and skip the cache entirely for <2-char stubs —
// live-as-you-type keystrokes would otherwise write an entry per prefix.
function normalizeSearchKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 100);
}

// Only index results from non-adult searches, never unrestricted detail pages.
const recentTitles = new Map<string, Manga>();

export async function fetchCachedSearchCatalog(query: string): ReturnType<typeof searchAniList> {
  const key = normalizeSearchKey(query);
  if (key.length < 2) return searchAniList(query, SEARCH_POOL_SIZE);
  try {
    const result = await cachedSearchCatalog(key);
    for (const manga of result.data) {
      recentTitles.delete(manga.id);
      recentTitles.set(manga.id, manga);
    }
    while (recentTitles.size > 2000) recentTitles.delete(recentTitles.keys().next().value!);
    return result;
  } catch (error) {
    const data = [...recentTitles.values()].filter(manga =>
      [manga.title, ...(manga.altTitles ?? [])].some(title => normalizeSearchKey(title).includes(key))
    ).slice(0, SEARCH_POOL_SIZE);
    if (!data.length) throw error;
    return { data, total: data.length, offset: 0, limit: SEARCH_POOL_SIZE, partial: true };
  }
}

export function fetchCachedAuthorCatalog(author: string): Promise<AuthorSearchResult> {
  const key = normalizeSearchKey(author);
  if (key.length < 2) return searchAniListByAuthor(author, SEARCH_POOL_SIZE);
  return cachedAuthorCatalog(key);
}

type AuthorSearchResult = Awaited<ReturnType<typeof searchAniListByAuthor>>;

export function isNotFoundError(error: unknown): boolean {
  return error instanceof AniListError && error.status === 404;
}

// Preserve old library/progress keys while using only AniList for display.
// Old snapshots are identity hints, never a source of artwork or descriptions.
export const aniListRef = cache(async (id: string): Promise<string | null> => {
  const { source, ref } = parseMangaId(id);
  if (source === "al") return /^\d+$/.test(ref) ? ref : null;
  const saved = await readMangaSnapshot(id);
  const linked = saved?.links?.al;
  if (linked && /^\d+$/.test(linked)) return linked;
  if (!saved?.title) return null;
  const { data } = await fetchCachedSearchCatalog(saved.title);
  const matches = data.filter((item) =>
    sameTitle([saved.title], [item.title, ...(item.altTitles ?? [])]) &&
    (!saved.year || !item.year || item.year === saved.year));
  return matches.length === 1 ? matches[0].links?.al ?? null : null;
});

async function fetchCatalogMangaUncached(id: string): Promise<Manga> {
  const ref = await aniListRef(id);
  if (!ref) throw new AniListError("No AniList mapping for this title", 404);
  const manga = await fetchAniListById(ref);
  return { ...manga, id: decodeURIComponent(id) };
}

const cachedCatalogManga = stableCache(
  fetchCatalogMangaUncached,
  ["catalog-manga-al-v3"],
  // AniList allows this server only 30 requests a minute; titles, covers and
  // descriptions rarely change, so refetching every 30 minutes wasted it.
  { revalidate: 21600 },
);

/**
 * Last-known-good copies of catalog manga. When an upstream provider goes
 * down past the revalidate window (unstable_cache throws on failed
 * regeneration), these keep pages working for everyone — guests included.
 */
const STALE_MANGA_LIMIT = 1000;
const staleMangaStore = new Map<string, { value: Manga; storedAt: number }>();

function rememberManga(id: string, manga: Manga, { persist = true } = {}): void {
  if (persist) {
    saveMangaSnapshot(id, manga);
    const canonical = manga.links?.al && "al:" + manga.links.al;
    if (canonical && canonical !== id) saveMangaSnapshot(canonical, { ...manga, id: canonical });
  }
  if (staleMangaStore.size >= STALE_MANGA_LIMIT && !staleMangaStore.has(id)) {
    const oldest = staleMangaStore.keys().next().value;
    if (oldest !== undefined) staleMangaStore.delete(oldest);
  }
  staleMangaStore.delete(id);
  staleMangaStore.set(id, { value: manga, storedAt: Date.now() });
}

async function catalogMangaResilient(id: string): Promise<Manga> {
  try {
    const manga = await cachedCatalogManga(id);
    rememberManga(id, manga);
    return manga;
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    const saved = await lastKnownManga(id);
    if (saved) return saved;
    throw error;
  }
}

async function lastKnownManga(id: string): Promise<Manga | null> {
  const stale = staleMangaStore.get(id)?.value;
  if (stale) return stale;
  const parsed = parseMangaId(id);
  const ref = parsed.source === "al" ? parsed.ref : (await readMangaSnapshot(id))?.links?.al;
  if (!ref) return null;
  const saved = await readMangaSnapshot(`al:${ref}`);
  if (!saved) return null;
  const manga = { ...saved, id: decodeURIComponent(id) };
  rememberManga(id, manga, { persist: false });
  return manga;
}

export const fetchCatalogManga = cache(catalogMangaResilient);

const PRIMARY_CATALOG_DEADLINE_MS = 8_000;

/**
 * Catalog manga that never fails when an earlier fetch succeeded: a slow or
 * rate-limited AniList falls back to the in-memory or on-disk copy. This must
 * not read cookies (no per-user library lookup): it runs inside ISR renders
 * and unstable_cache, where reading cookies crashes the render with a 500.
 */
export async function fetchCatalogMangaWithFallback(
  id: string,
): Promise<Manga> {
  try {
    // Bounded so a slow AniList falls through to the saved copy instead of
    // eating the whole page deadline.
    return await withDeadline(
      fetchCatalogManga(id),
      PRIMARY_CATALOG_DEADLINE_MS,
      "catalog primary",
    );
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    const saved = await lastKnownManga(id);
    if (saved) return saved;
    throw error;
  }
}
