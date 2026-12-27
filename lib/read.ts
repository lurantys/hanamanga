import { withDeadline } from "./deadline";
import { homeRow } from "./home-row";
import { getWeebLookupData } from "./weebcentral";
import { fetchKakalotChapters, findKakalotSlug } from "./mangakakalot";
import { TtlCache } from "./ttl-cache";
import { cache } from "react";
import { stableCache } from "@/lib/stable-cache";
import type { Manga, MangaListResult } from "./mangadex";
import {
  chaptersOfScanlator,
  fetchAtsuChapters,
  fetchAtsuManga,
  findAtsuManga,
  primaryScanlator,
  type AtsuChapter,
  type AtsuMatch,
} from "./atsu";
import { aniListRef, fetchCatalogMangaWithFallback as fetchCatalogManga } from "./catalog";
import { parseMangaId } from "./source";
import { fetchAniListList } from "./anilist";

const HOME_ROWS_REVALIDATE = 300;
const SOURCE_REVALIDATE = 3600;

const cachedTrending = stableCache(
  async (limit = 18): Promise<MangaListResult> =>
    homeRow("trending", () => fetchAniListList({ limit, sort: "trending" })),
  ["home-trending-v2"],
  { revalidate: HOME_ROWS_REVALIDATE, tags: ["home-trending"] },
);

export const getTrending = cache(cachedTrending);

const cachedWebtoonsAl = stableCache(
  async (limit = 18): Promise<MangaListResult> =>
    homeRow("KR", () => fetchAniListList({ limit, sort: "popular", origin: "KR" })),
  ["home-webtoons-al"],
  { revalidate: HOME_ROWS_REVALIDATE, tags: ["home-webtoons"] },
);

const cachedManhuaAl = stableCache(
  async (limit = 18): Promise<MangaListResult> =>
    homeRow("CN", () => fetchAniListList({ limit, sort: "popular", origin: "CN" })),
  ["home-manhua-al"],
  { revalidate: HOME_ROWS_REVALIDATE, tags: ["home-manhua"] },
);

const cachedMangaAl = stableCache(
  async (limit = 18): Promise<MangaListResult> =>
    homeRow("JP", () => fetchAniListList({ limit, sort: "popular", origin: "JP" })),
  ["home-manga-al"],
  { revalidate: HOME_ROWS_REVALIDATE, tags: ["home-manga"] },
);

export const getWebtoons = cache(async (limit = 18) => (await cachedWebtoonsAl(limit)).data);
export const getManhua = cache(async (limit = 18) => (await cachedManhuaAl(limit)).data);
export const getManga = cache(async (limit = 18) => (await cachedMangaAl(limit)).data);

// Deterministic rotation (not Math.random): every server render in the
// same window picks the same hero, so navigations, revalidations and
// Suspense re-streams don't swap the hero identity — the #1 hero-flash
// source. Rotates slowly enough to feel alive, rarely enough to be stable.
const HERO_ROTATION_MS = 6 * 60 * 60 * 1000;

export function pickHero(manga: Manga[]): Manga | null {
  if (!manga.length) return null;
  return manga[Math.floor(Date.now() / HERO_ROTATION_MS) % manga.length] ?? null;
}

type AtsuMatchData = {
  match: AtsuMatch;
  chapters: AtsuChapter[];
};

const cachedAtsuMatch = stableCache(
  async (mangaId: string): Promise<AtsuMatchData | null> => {
    const { source, ref } = parseMangaId(mangaId);
    if (source === "atsu") {
      const manga = await fetchAtsuManga(ref);
      const chapters = await fetchAtsuChapters(ref).catch(() => manga.chapters);
      return { match: { manga, matchedByLink: true }, chapters };
    }
    // Let provider failures escape the persistent cache. Callers handle outages.
    const manga = await fetchCatalogManga(mangaId);
    const match = await findAtsuManga({ title: manga.title, links: manga.links });
    if (!match) return null;
    const chapters = await fetchAtsuChapters(match.manga.id);
    return { match, chapters };
  },
  ["resolve-atsu-match-v3"],
  { revalidate: SOURCE_REVALIDATE },
);

export const getAtsuMatch = cache((mangaId: string) => cachedAtsuMatch(mangaId));

export type ChapterSource = {
  source: "atsu" | "weebcentral" | "kakalot";
  atsuId?: string;
  /** MangaKakalot series slug, for its page images. */
  kakalotSlug?: string;
  scanlators: { id: string; name: string }[];
  chapters: AtsuChapter[];
};

const cachedWeebChapters = stableCache(
  async (id: string): Promise<ChapterSource | null> => {
    const manga = await fetchCatalogManga(id);
    const { chapters } = await getWeebLookupData([manga.title, ...(manga.altTitles ?? [])]);
    if (!chapters.length) return null;
    return {
      source: "weebcentral",
      scanlators: [{ id: "weebcentral", name: "WeebCentral" }],
      chapters: chapters.map((chapter, index) => ({
        id: chapter.id,
        title: chapter.label,
        number: chapter.number,
        createdAt: Date.parse(chapter.publishedAt ?? "") || 0,
        scanlationMangaId: "weebcentral",
        index,
        pageCount: 0, // Unknown until the chapter is opened.
      })),
    };
  },
  ["weebcentral-chapters-v1"],
  { revalidate: 1800 },
);

const cachedKakalotChapters = stableCache(
  async (id: string): Promise<ChapterSource | null> => {
    const manga = await fetchCatalogManga(id);
    const slug = await findKakalotSlug([manga.title, ...(manga.altTitles ?? [])]);
    if (!slug) return null;
    const chapters = await fetchKakalotChapters(slug);
    if (!chapters.length) return null;
    return {
      source: "kakalot",
      kakalotSlug: slug,
      scanlators: [{ id: "kakalot", name: "MangaKakalot" }],
      chapters: chapters.map((chapter, index) => ({
        id: chapter.id,
        title: chapter.label,
        number: chapter.number,
        createdAt: Date.parse(chapter.publishedAt ?? "") || 0,
        scanlationMangaId: "kakalot",
        index,
        pageCount: 0, // Unknown until the chapter is opened.
      })),
    };
  },
  ["kakalot-chapters-v1"],
  { revalidate: 1800 },
);

function latestChapter(list: ChapterSource | null): number {
  let latest = -Infinity;
  for (const chapter of list?.chapters ?? []) {
    if (chapter.number != null && chapter.number > latest) latest = chapter.number;
  }
  return latest;
}

/**
 * WeebCentral and MangaKakalot can each lag the other by dozens of chapters,
 * so read from whichever has the newest one. A tie keeps WeebCentral.
 */
export function moreCaughtUp(weeb: ChapterSource | null, kakalot: ChapterSource | null): ChapterSource | null {
  if (!weeb?.chapters.length) return kakalot?.chapters.length ? kakalot : null;
  if (!kakalot?.chapters.length) return weeb;
  return latestChapter(kakalot) > latestChapter(weeb) ? kakalot : weeb;
}

/** One provider's list, for chapter links saved while the other was in use. */
export async function getProviderChapters(id: string, source: "weebcentral" | "kakalot"): Promise<ChapterSource | null> {
  // A saved Atsu URL and a new AniList URL for the same series must reuse
  // one chapter list. Keep the original ID on the reader's progress entry.
  const ref = await aniListRef(id);
  const key = ref ? `al:${ref}` : id;
  const lookup = source === "kakalot" ? cachedKakalotChapters : cachedWeebChapters;
  return withDeadline(lookup(key), 12000, `${source} lookup`).catch(() => null);
}

async function lookupChapters(id: string, alternate: boolean): Promise<ChapterSource | null> {
  if (!alternate) {
    const atsu = await withDeadline(getAtsuMatch(id), 6000, "Atsu lookup").catch(() => null);
    if (atsu?.chapters.some((chapter) => chapter.pageCount > 0)) {
      return {
        source: "atsu",
        atsuId: atsu.match.manga.id,
        scanlators: atsu.match.manga.scanlators,
        chapters: atsu.chapters,
      };
    }
  }
  const [weeb, kakalot] = await Promise.all([
    getProviderChapters(id, "weebcentral"),
    getProviderChapters(id, "kakalot"),
  ]);
  return moreCaughtUp(weeb, kakalot);
}

// The home feed needs only recent chapter numbers and dates. Share those
// public results with the reader without retaining anyone's library.
const recent = new TtlCache<{ expires: number; chapters: AtsuChapter[] }>(3000);
export function recentChapters(id: string) {
  return recent.get(id)?.chapters;
}

export const getChapterSource = cache(async (id: string, alternate = false) => {
  const list = await lookupChapters(id, alternate);
  const chapters = (list?.chapters ?? [])
    .filter((chapter) => chapter.createdAt > 0 && Number.isFinite(chapter.createdAt))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5);
  recent.set(id, { chapters, expires: Date.now() + 30 * 60_000 });
  return list;
});

export async function resolveFirstChapter(mangaId: string): Promise<string | null> {
  const list = await getChapterSource(mangaId);
  if (!list) return null;
  const group = primaryScanlator(list.scanlators, list.chapters);
  return chaptersOfScanlator(list.chapters, group?.id ?? "")[0]?.id ?? list.chapters[0]?.id ?? null;
}
