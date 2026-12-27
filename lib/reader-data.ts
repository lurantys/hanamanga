import { notFound } from "next/navigation";
import { buildAtsuReader, primaryScanlator, type AtsuChapter } from "@/lib/atsu";
import { withDeadline } from "@/lib/deadline";
import { fetchCatalogMangaWithFallback, isNotFoundError } from "@/lib/catalog";
import { getChapterSource, type ChapterSource } from "@/lib/read";
import { fetchWeebPages } from "@/lib/weebcentral";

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
    getChapterSource(mangaId, alternateOnly || /^[A-Z0-9]{26}$/.test(chapterId)),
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

  const alternate = list.source === "weebcentral" ? list : await getChapterSource(mangaId, true);
  const chapter = alternate && selectChapter(alternate, chapterId, target?.number ?? hint);
  if (!alternate || !chapter || !/^[A-Z0-9]{26}$/.test(chapter.id)) {
    throw new Error("Requested chapter is unavailable");
  }
  const images = await withDeadline(
    fetchWeebPages(`https://weebcentral.com/chapters/${chapter.id}`), 15000, "WeebCentral pages",
  );
  if (!images.length) throw new Error("No pages available");
  const href = (item?: AtsuChapter) => item
    ? `/read/${manga.id}/${item.id}` + (item.number != null ? `?chapter=${item.number}` : "")
    : null;
  const index = alternate.chapters.indexOf(chapter);
  return {
    ...metadata,
    source: "weebcentral",
    currentChapterId: chapter.id,
    chapterLabel: chapter.title ?? "Chapter",
    chapterNumber: chapter.number,
    chapters: alternate.chapters.map(({ id, title, number }) => ({ id, label: title ?? "Chapter", number })),
    pages: images.map((_, i) => ({
      id: chapter.id + "-" + i,
      image: `/api/chapter-image/${chapter.id}/${i}`,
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
