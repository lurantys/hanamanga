import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { unstable_cache } from "next/cache";
import {
  fetchChapterReader,
  chapterPageUrl,
  type Chapter,
} from "@/lib/mangadex";
import { buildAtsuReader } from "@/lib/atsu";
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

export type ReaderPage = {
  id: string;
  image: string;
  width?: number;
  height?: number;
};

export type ReaderChapter = {
  id: string;
  label: string;
  number?: number | null;
};

export type ReaderSource = "atsu" | "weebcentral" | "mangakatana" | "mangadex";

export type ReaderOptions = {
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

const cachedReaderProps = unstable_cache(
  async (
    mangaId: string,
    chapterId: string,
    chapterNumber: number | undefined,
    skipAtsu: boolean,
  ): Promise<ReaderProps> => {
    return buildReaderPropsUncached(mangaId, chapterId, chapterNumber, skipAtsu);
  },
  // Keep the cached assignment well inside its ~15 minute validity window.
  ["reader-props-v9"],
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
      fetchCatalogMangaWithFallback(mangaId, { withStats: false }),
      getAtsuMatch(mangaId).catch((error) => {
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
  let targetNumber = atsuChapters.find((chapter) => chapter.id === chapterId)?.number
    ?? (typeof chapterNumber === "number" && Number.isFinite(chapterNumber) ? chapterNumber : null);

  if (atsuMatchData && !atsuMatch) {
    console.warn(`[reader] no atsu match ${tag}`);
  }
  if (atsuMatch && !skipAtsu) {
    started = Date.now();
    try {
      const atsuReader = await buildAtsuReader({
        mangaId: manga.id,
        atsuMangaId: atsuMatch.manga.id,
        atsuChapters,
        chapterId,
      });
if (atsuReader && atsuReader.pages.length > 0) {
          return {
           mangaId: manga.id,
           source: "atsu",
           mangaTitle: manga.title,
           mangaCoverUrl: manga.coverUrl ?? null,
           mangaHref: `/manga/${manga.id}`,
           chapterLabel: atsuReader.chapterLabel,
           chapterNumber: atsuReader.chapterNumber,
           currentChapterId: chapterId,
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
    const lookup = await getWeebLookup(manga);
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
        const pages = await fetchWeebPages(current.url).catch(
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
    const lookup = await getKatanaLookup(manga);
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
        const pages = await fetchKatanaPages(lookup.manga, current).catch(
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
