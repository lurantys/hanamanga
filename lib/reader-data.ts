import { notFound } from "next/navigation";
import { buildAtsuReader, primaryScanlator, type AtsuChapter } from "@/lib/atsu";
import { withDeadline } from "@/lib/deadline";
import { fetchCatalogMangaWithFallback, isNotFoundError } from "@/lib/catalog";
import { getChapterSource, getProviderChapters, type ChapterSource } from "@/lib/read";
import { fetchWeebPages } from "@/lib/weebcentral";
import { fetchKakalotPages, KAKALOT_ID } from "@/lib/mangakakalot";

const WEEB_ID = /^[A-Z0-9]{26}$/;

/** The provider a saved chapter ID came from, when it is not Atsu's. */
function providerOf(chapterId: string): "weebcentral" | "kakalot" | null {
  if (WEEB_ID.test(chapterId)) return "weebcentral";
  if (KAKALOT_ID.test(chapterId)) return "kakalot";
  return null;
}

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

export type ReaderProps = {
  mangaId: string;
  source: ChapterSource["source"];
  atsuHref?: string;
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

function selectChapter(list: ChapterSource, id: string, number?: number): AtsuChapter | undefined {
  const exact = list.chapters.find((chapter) => chapter.id === id);
  if (exact) return exact;
  if (number == null || !Number.isFinite(number)) return;
  const group = primaryScanlator(list.scanlators, list.chapters);
  const matches = list.chapters.filter((chapter) => chapter.number === number);
  return matches.find((chapter) => chapter.scanlationMangaId === group?.id) ?? matches[0];
}

async function loadChapter(mangaId: string, chapterId: string, chapterNumber?: number, alternateOnly = false): Promise<ReaderProps> {
  const [manga, list] = await Promise.all([
    fetchCatalogMangaWithFallback(mangaId),
    getChapterSource(mangaId, alternateOnly || providerOf(chapterId) !== null),
  ]);
  if (!list) throw new Error("No chapters available for this title");
  const legacy = /^c(\d+(?:\.\d+)?)$/.exec(chapterId);
  const hint = chapterNumber ?? (legacy ? Number(legacy[1]) : undefined);
  const target = selectChapter(list, chapterId, hint);
  const metadata = {
    mangaId: manga.id,
    mangaTitle: manga.title,
    mangaCoverUrl: manga.coverUrl ?? null,
    mangaHref: `/manga/${manga.id}`,
  };
  if (list.atsuId && target) {
    const reader = await withDeadline(buildAtsuReader({
      mangaId: manga.id,
      atsuMangaId: list.atsuId,
      atsuChapters: list.chapters,
      chapterId: target.id,
    }), 12000, "Atsu pages").catch(() => null);
    if (reader?.pages.length) {
      return {
        ...reader, ...metadata, source: "atsu", currentChapterId: target.id,
        atsuHref: `https://atsu.moe/read/${encodeURIComponent(list.atsuId)}/${encodeURIComponent(target.id)}`,
      };
    }
  }

  const alternate = list.source !== "atsu" ? list : await getChapterSource(mangaId, true);
  let number = target?.number ?? hint;
  // A link saved while the other provider was further ahead: find its number there.
  const savedFrom = providerOf(chapterId);
  if (alternate && number == null && savedFrom && savedFrom !== alternate.source) {
    const saved = await getProviderChapters(mangaId, savedFrom);
    number = saved?.chapters.find((chapter) => chapter.id === chapterId)?.number ?? undefined;
  }
  const chapter = alternate && selectChapter(alternate, chapterId, number);
  if (!alternate || alternate.source === "atsu" || !chapter || providerOf(chapter.id) !== alternate.source) {
    throw new Error("Requested chapter is unavailable");
  }
  const kakalotChapter = KAKALOT_ID.exec(chapter.id)?.[1];
  const images = alternate.source === "kakalot"
    ? await withDeadline(fetchKakalotPages(alternate.kakalotSlug ?? "", kakalotChapter ?? ""), 15000, "MangaKakalot pages")
    : await withDeadline(fetchWeebPages(`https://weebcentral.com/chapters/${chapter.id}`), 15000, "WeebCentral pages");
  if (!images.length) throw new Error("No pages available");
  const pageUrl = (i: number) => alternate.source === "kakalot"
    ? `/api/kakalot-image/${alternate.kakalotSlug}/${kakalotChapter}/${i}.webp`
    : `/api/chapter-image/${chapter.id}/${i}`;
  const href = (item?: AtsuChapter) => item
    ? `/read/${manga.id}/${item.id}` + (item.number != null ? `?chapter=${item.number}` : "")
    : null;
  const index = alternate.chapters.indexOf(chapter);
  return {
    ...metadata,
    source: alternate.source,
    currentChapterId: chapter.id,
    chapterLabel: chapter.title ?? "Chapter",
    chapterNumber: chapter.number,
    chapters: alternate.chapters.map(({ id, title, number }) => ({ id, label: title ?? "Chapter", number })),
    pages: images.map((_, i) => ({
      id: chapter.id + "-" + i,
      image: pageUrl(i),
    })),
    prevHref: href(alternate.chapters[index - 1]),
    nextHref: href(alternate.chapters[index + 1]),
  };
}

export async function buildReaderProps(mangaId: string, chapterId: string, chapterNumber?: number, alternateOnly = false) {
  try {
    // An enclosing unstable_cache bypasses the individual catalog, chapter
    // and image-list caches on a miss, including for old progress URLs.
    return await loadChapter(mangaId, chapterId, chapterNumber, alternateOnly);
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    throw error;
  }
}
