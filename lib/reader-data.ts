import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { stableCache } from "@/lib/stable-cache";
import {
  fetchChapterById,
  fetchChapterReader,
  chapterPageUrl,
  type Chapter,
} from "@/lib/mangadex";
import { buildAtsuReader, primaryScanlator, type AtsuChapter, type AtsuManga } from "@/lib/atsu";
import { withDeadline } from "@/lib/deadline";
import {
  fetchCatalogMangaWithFallback,
  isNotFoundError,
} from "@/lib/catalog";
import {
  getAtsuMatch,
  getKatanaLookup,
  getMdFeed,
  getWeebLookup,
  mdRefForManga,
} from "@/lib/read";
import { parseMangaId } from "@/lib/source";
import { fetchKatanaPages, resolveLegacyChapter } from "@/lib/mangakatana";
import { fetchWeebPages, resolveWeebLegacyChapter } from "@/lib/weebcentral";

type ReaderPage = {
  id: string;
  image: string;
  width?: number;
  height?: number;
};

type ReaderChapter = {
  id: string;
  label: string;
  number?: number | null;
};

type ReaderSource = "atsu" | "weebcentral" | "mangakatana" | "mangadex";

type ReaderOptions = {
  /** Skip Atsu, e.g. when its image proxy fails in the visitor's browser. */
  skipAtsu?: boolean;
};

export type ReaderProps = {
  mangaId: string;
  /** Provider that served these pages; lets the client fall back on failure. */
  source: ReaderSource;
  mangaTitle: string;
  mangaCoverUrl?: string | null;
  mangaHref: string;
  chapterLabel: string;
  chapterNumber?: number | null;
  currentChapterId: string;
  chapters: ReaderChapter[];
  pages: ReaderPage[];
  prevHref?: string | null;
  nextHref?: string | null;
};

/** Log slow or failed provider steps; failures here are otherwise silent. */
function logStep(label: string, started: number, error?: unknown): void {
  const ms = Date.now() - started;
  if (!error && ms < 3_000) return;
  const reason = error instanceof Error ? error.message : error ? String(error) : "slow";
  console.warn(`[reader] ${label} ${error ? "failed" : "ok"} after ${ms}ms: ${reason}`);
}

// Upper bounds per provider step, so one stuck upstream call cannot hold the
// reader past Cloudflare's 100s origin timeout.
const STEP_DEADLINE_MS = 20_000;
const LOOKUP_DEADLINE_MS = 8_000;

const MANGADEX_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KATANA_ID = /^c(\d+(?:\.\d+)?)$/;

/**
 * Chapter number for an ID saved from another provider (a reading-history or
 * library link from before the title switched providers). Without it, no other
 * provider can find the chapter and the reader fails.
 */
async function inferChapterNumber(chapterId: string): Promise<number | null> {
  const katana = chapterId.match(KATANA_ID);
  if (katana) return Number(katana[1]);
  if (!MANGADEX_ID.test(chapterId)) return null;
  try {
    const chapter = await withDeadline(fetchChapterById(chapterId), LOOKUP_DEADLINE_MS, "mangadex chapter");
    const number = chapter.chapter != null ? Number(chapter.chapter) : NaN;
    return Number.isFinite(number) ? number : null;
  } catch {
    return null;
  }
}

/** Atsu chapter with this number, preferring the title's main scanlation group. */
function atsuChapterByNumber(
  manga: AtsuManga,
  chapters: AtsuChapter[],
  number: number,
): AtsuChapter | null {
  const matches = chapters.filter(
    (chapter) => chapter.number != null && Math.abs(chapter.number - number) < 1e-9 && chapter.pageCount > 0,
  );
  if (!matches.length) return null;
  const primaryId = primaryScanlator(manga.scanlators, chapters)?.id;
  return matches.find((chapter) => chapter.scanlationMangaId === primaryId) ?? matches[0];
}

function mdChapterLabel(chapter: Chapter): string {
  if (chapter.chapter && chapter.title) return `${chapter.chapter}: ${chapter.title}`;
  if (chapter.chapter) return `Chapter ${chapter.chapter}`;
  if (chapter.title) return chapter.title;
  return "Chapter";
}

function mdChapterNumber(chapter: Chapter): number | null {
  if (chapter.chapter === null || chapter.chapter === undefined) return null;
  const parsed = Number(chapter.chapter);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Chapter number for a saved Atsu chapter ID, from the cached Atsu match. This
 * must run outside cachedReaderProps: Next skips the data cache for cached
 * functions nested in another one, so inside it a blocked Atsu means no number,
 * and then no other provider can find the chapter.
 */
async function savedAtsuChapterNumber(mangaId: string, chapterId: string): Promise<number | undefined> {
  if (KATANA_ID.test(chapterId) || MANGADEX_ID.test(chapterId)) return undefined;
  // Route params may arrive URL-encoded, and each spelling has its own entry.
  const { source, ref } = parseMangaId(mangaId);
  const spellings = source === "mangadex"
    ? [mangaId]
    : [...new Set([mangaId, `${source}%3A${ref}`, `${source}:${ref}`])];
  for (const id of spellings) {
    const match = await withDeadline(getAtsuMatch(id), LOOKUP_DEADLINE_MS, "saved atsu chapter").catch(() => null);
    const number = match?.chapters.find((chapter) => chapter.id === chapterId)?.number;
    if (number != null) return number;
    if (match) return undefined;
  }
  return undefined;
}

/**
 * Resolve everything the reader needs for a chapter, trying Atsumaru, then
 * MangaKatana, then MangaDex. Shared by the reader page and the preload route so
 * chapter navigation stays consistent across both code paths.
 */
export async function buildReaderProps(
  mangaId: string,
  chapterId: string,
  chapterNumber?: number,
  options: ReaderOptions = {},
): Promise<ReaderProps> {
  chapterNumber ??= await savedAtsuChapterNumber(mangaId, chapterId);
  if (options.skipAtsu) {
    try {
      return await cachedReaderProps(mangaId, chapterId, chapterNumber, true);
    } catch (error) {
      // Keep redirects/notFound; otherwise Atsu is still the best remaining source.
      unstable_rethrow(error);
    }
  }
  return cachedReaderProps(mangaId, chapterId, chapterNumber, false);
}

const cachedReaderProps = stableCache(
  async (
    mangaId: string,
    chapterId: string,
    chapterNumber: number | undefined,
    skipAtsu: boolean,
  ): Promise<ReaderProps> => {
    return buildReaderPropsUncached(mangaId, chapterId, chapterNumber, skipAtsu);
  },
  // Keep the cached assignment well inside its ~15 minute validity window.
  ["reader-props-v10"],
  { revalidate: 300 },
);

async function buildReaderPropsUncached(
  mangaId: string,
  chapterId: string,
  chapterNumber: number | undefined,
  skipAtsu: boolean,
): Promise<ReaderProps> {
  const { source, ref } = parseMangaId(mangaId);
  const tag = `${mangaId}/${chapterId}`;
  const startedAll = Date.now();
  let started = Date.now();

  let manga;
  let providerFailed = false;
  let atsuMatchData: Awaited<ReturnType<typeof getAtsuMatch>>;
  try {
    [manga, atsuMatchData] = await Promise.all([
      withDeadline(fetchCatalogMangaWithFallback(mangaId, { withStats: false }), STEP_DEADLINE_MS, "catalog"),
      withDeadline(getAtsuMatch(mangaId), STEP_DEADLINE_MS, "atsu match").catch((error) => {
        logStep(`atsu match ${tag}`, started, error);
        providerFailed = true;
        return null;
      }),
    ]);
    logStep(`catalog+match ${tag}`, started);
  } catch (error) {
    logStep(`catalog ${tag}`, started, error);
    if (isNotFoundError(error)) notFound();
    throw error;
  }
  const atsuMatch = atsuMatchData?.match ?? null;
  const atsuChapters = atsuMatchData?.chapters ?? [];
  const exactAtsuChapter = atsuChapters.find((chapter) => chapter.id === chapterId) ?? null;
  let targetNumber = exactAtsuChapter?.number
    ?? (typeof chapterNumber === "number" && Number.isFinite(chapterNumber) ? chapterNumber : null);
  if (targetNumber === null && !exactAtsuChapter) {
    targetNumber = await inferChapterNumber(chapterId);
  }

  if (atsuMatchData && !atsuMatch) {
    console.warn(`[reader] no atsu match ${tag}`);
  }
  const atsuTarget = exactAtsuChapter
    ?? (atsuMatch && targetNumber !== null
      ? atsuChapterByNumber(atsuMatch.manga, atsuChapters, targetNumber)
      : null);
  if (atsuMatch && !skipAtsu) {
    started = Date.now();
    try {
      const atsuReader = atsuTarget ? await withDeadline(buildAtsuReader({
        mangaId: manga.id,
        atsuMangaId: atsuMatch.manga.id,
        atsuChapters,
        chapterId: atsuTarget.id,
      }), STEP_DEADLINE_MS, "atsu chapter") : null;
if (atsuReader && atsuReader.pages.length > 0) {
          return {
           mangaId: manga.id,
           source: "atsu",
           mangaTitle: manga.title,
           mangaCoverUrl: manga.coverUrl ?? null,
           mangaHref: `/manga/${manga.id}`,
           chapterLabel: atsuReader.chapterLabel,
           chapterNumber: atsuReader.chapterNumber,
           currentChapterId: atsuTarget!.id,
           chapters: atsuReader.chapters,
           pages: atsuReader.pages,
           prevHref: atsuReader.prevHref,
           nextHref: atsuReader.nextHref,
         };
       }
      logStep(`atsu chapter ${tag}`, started, atsuReader ? undefined : "no matching chapter");
    } catch (error) {
      logStep(`atsu chapter ${tag}`, started, error);
      providerFailed = true;
    }
  }
  started = Date.now();

  // Native provider chapters need no MangaDex title match. Resolve that only
  // for legacy IDs or the final MangaDex fallback, not before image fetching.
  let mdRefPromise: Promise<string | null> | undefined;
  const resolveMdRef = () => mdRefPromise ??= source === "mangadex"
    ? Promise.resolve(ref)
    : mdRefForManga(manga).catch(() => null);

  let weebReader: {
    currentId: string;
    chapterLabel: string;
    chapterNumber: number | null;
    chapters: ReaderChapter[];
    pages: ReaderPage[];
    prevHref: string | null;
    nextHref: string | null;
  } | null = null;

  try {
    const lookup = await withDeadline(getWeebLookup(manga), STEP_DEADLINE_MS, "weebcentral lookup");
    if (lookup.manga && lookup.chapters.length > 0) {
      let current =
        lookup.chapters.find((chapter) => chapter.id === chapterId) ?? null;
      if (!current && targetNumber !== null) {
        current = lookup.chapters.find((chapter) => chapter.number === targetNumber) ?? null;
      }
      if (!current && targetNumber === null) {
        const mdRef = await resolveMdRef();
        if (mdRef) current = await resolveWeebLegacyChapter(
          lookup.chapters, mdRef, chapterId,
        );
      }
      if (current) {
        targetNumber = current.number;
        const pages = await withDeadline(fetchWeebPages(current.url), STEP_DEADLINE_MS, "weebcentral pages").catch(
          () => [] as string[],
        );
        if (!pages.length) providerFailed = true;
        if (pages.length > 0) {
          const index = lookup.chapters.indexOf(current);
          const prev = index > 0 ? lookup.chapters[index - 1] : null;
          const next =
            index < lookup.chapters.length - 1
              ? lookup.chapters[index + 1]
              : null;
          weebReader = {
            currentId: current.id,
            chapterLabel: current.label,
            chapterNumber: current.number,
            chapters: lookup.chapters.map((chapter) => ({
              id: chapter.id,
              label: chapter.label,
            })),
            pages: pages.map((image) => ({ id: image, image })),
prevHref: prev ? `/read/${manga.id}/${prev.id}` : null,
           nextHref: next ? `/read/${manga.id}/${next.id}` : null,
          };
        }
      }
    }
  } catch (error) {
    logStep(`weebcentral ${tag}`, started, error);
    providerFailed = true;
  }
  logStep(`weebcentral ${tag}`, started, weebReader ? undefined : "no chapter");
  started = Date.now();

if (weebReader) {
     return {
       mangaId: manga.id,
       source: "weebcentral",
       mangaTitle: manga.title,
       mangaCoverUrl: manga.coverUrl ?? null,
       mangaHref: `/manga/${manga.id}`,
       chapterLabel: weebReader.chapterLabel,
       chapterNumber: weebReader.chapterNumber,
       currentChapterId: weebReader.currentId,
       chapters: weebReader.chapters,
       pages: weebReader.pages,
       prevHref: weebReader.prevHref,
       nextHref: weebReader.nextHref,
     };
   }

  let katanaReader: {
    currentId: string;
    chapterLabel: string;
    chapterNumber: number | null;
    chapters: ReaderChapter[];
    pages: ReaderPage[];
    prevHref: string | null;
    nextHref: string | null;
  } | null = null;

  try {
    const lookup = await withDeadline(getKatanaLookup(manga), STEP_DEADLINE_MS, "mangakatana lookup");
    if (lookup.manga && lookup.chapters.length > 0) {
      let current =
        lookup.chapters.find((chapter) => chapter.id === chapterId) ?? null;
      if (!current && targetNumber !== null) {
        current = lookup.chapters.find((chapter) => chapter.number === targetNumber) ?? null;
      }
      if (!current && targetNumber === null) {
        const mdRef = await resolveMdRef();
        if (mdRef) current = await resolveLegacyChapter(
          lookup.chapters, mdRef, chapterId,
        );
      }
      if (current) {
        targetNumber = current.number;
        const pages = await withDeadline(fetchKatanaPages(lookup.manga, current), STEP_DEADLINE_MS, "mangakatana pages").catch(
          () => [] as string[],
        );
        if (!pages.length) providerFailed = true;
        if (pages.length > 0) {
          const index = lookup.chapters.indexOf(current);
          const prev = index > 0 ? lookup.chapters[index - 1] : null;
          const next =
            index < lookup.chapters.length - 1
              ? lookup.chapters[index + 1]
              : null;
          katanaReader = {
            currentId: current.id,
            chapterLabel: current.label,
            chapterNumber: current.number,
            chapters: lookup.chapters.map((chapter) => ({
              id: chapter.id,
              label: chapter.label,
            })),
            pages: pages.map((image) => ({ id: image, image })),
prevHref: prev ? `/read/${manga.id}/${prev.id}` : null,
           nextHref: next ? `/read/${manga.id}/${next.id}` : null,
          };
        }
      }
    }
  } catch (error) {
    logStep(`mangakatana ${tag}`, started, error);
    providerFailed = true;
  }
  logStep(`mangakatana ${tag}`, started, katanaReader ? undefined : "no chapter");

if (katanaReader) {
     return {
       mangaId: manga.id,
       source: "mangakatana",
       mangaTitle: manga.title,
       mangaCoverUrl: manga.coverUrl ?? null,
       mangaHref: `/manga/${manga.id}`,
       chapterLabel: katanaReader.chapterLabel,
       chapterNumber: katanaReader.chapterNumber,
       currentChapterId: katanaReader.currentId,
       chapters: katanaReader.chapters,
       pages: katanaReader.pages,
       prevHref: katanaReader.prevHref,
       nextHref: katanaReader.nextHref,
     };
   }

  const mdRef = await resolveMdRef();
  const unavailable = () => {
    logStep(`all providers ${tag}`, startedAll, "nothing found");
    if (providerFailed || targetNumber !== null) {
      throw new Error("Chapter providers are unavailable. Please try again shortly.");
    }
    notFound();
  };
  if (!mdRef) return unavailable();
  let feed;
  try {
    feed = await getMdFeed(mdRef);
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    throw error;
  }

  let currentIndex = feed.data.findIndex((item) => item.id === chapterId);
  if (currentIndex === -1 && targetNumber !== null) {
    currentIndex = feed.data.findIndex((item) => mdChapterNumber(item) === targetNumber && !item.externalUrl);
  }
  if (currentIndex === -1) return unavailable();
  const mdChapter = feed.data[currentIndex];

  if (mdChapter.externalUrl) {
    redirect(mdChapter.externalUrl);
  }
  const reader = await fetchChapterReader(mdChapter.id);

  const prev = currentIndex > 0 ? feed.data[currentIndex - 1] : null;
  const next =
    currentIndex < feed.data.length - 1 ? feed.data[currentIndex + 1] : null;

return {
     mangaId: manga.id,
     source: "mangadex",
     mangaTitle: manga.title,
     mangaCoverUrl: manga.coverUrl ?? null,
     mangaHref: `/manga/${manga.id}`,
     chapterLabel: mdChapterLabel(mdChapter),
     chapterNumber: mdChapterNumber(mdChapter),
     currentChapterId: mdChapter.id,
     chapters: feed.data.map((item) => ({
       id: item.id,
       label: mdChapterLabel(item),
     })),
      pages: reader.pages.map((file) => ({
        id: file,
        // MangaDex at-home URLs are temporary (~15 min); cached reader props
        // are revalidated after 5 minutes to keep this assignment fresh.
        image: chapterPageUrl(reader.baseUrl, reader.hash, file),
      })),
     prevHref: prev ? `/read/${manga.id}/${prev.id}` : null,
     nextHref: next ? `/read/${manga.id}/${next.id}` : null,
   };
}
