import { aniListWaitMs } from "@/lib/anilist";
import { fetchAnimeById, fetchAnimeList as fetchAniListList, fetchStudioAnime, searchAnime as searchAniList } from "./anilist";
import { fetchTmdbAnime, searchTmdbAnime, fetchTmdbList, tmdbCanList, withBackdrop, type ListOptions } from "./tmdb";
import type { Anime, AnimeListResult } from "./types";

export { fetchStudioAnime, withBackdrop };

export async function searchAnime(q: string, perPage = 24, page = 1): Promise<AnimeListResult> {
  try {
    return await searchAniList(q, perPage, page);
  } catch (error) {
    if (!process.env.TMDB_ACCESS_TOKEN?.trim()) throw error;
    const result = await searchTmdbAnime(q, page, perPage);
    if (!result.data.length) throw error;
    return result;
  }
}

/** TMDB fills the big lists and AniList the rest. Each covers for the other. */
export async function fetchAnimeList(opts: ListOptions = {}): Promise<AnimeListResult> {
  const fromAniList = () => fetchAniListList(opts as Parameters<typeof fetchAniListList>[0]);
  if (!tmdbCanList(opts)) return fromAniList();
  const fromTmdb = () => fetchTmdbList(opts);
  // TMDB only knows whole shows, so it can't tell that a new season is trending.
  const [first, second] = opts.sort === "trending" ? [fromAniList, fromTmdb] : [fromTmdb, fromAniList];
  try {
    return await first();
  } catch (error) {
    console.error("[anime catalog]", error instanceof Error ? error.message : error);
    return second();
  }
}

const ROW = 18;
export const getTrending = () => fetchAnimeList({ sort: "trending", perPage: ROW });
export const getPopular = () => fetchAnimeList({ sort: "popular", perPage: ROW });
export const getTopRated = () => fetchAnimeList({ sort: "top", perPage: ROW });
export const getMovies = () => fetchAnimeList({ sort: "popular", perPage: ROW, format: "MOVIE" });
export { getThisSeason } from "./anilist";

/** AniList id from "al:456" or plain "456". */
export function parseAnimeKey(key: string): number | null {
  const m = /^(?:al[:/])?(\d+)$/.exec(decodeURIComponent(key));
  return m ? Number(m[1]) : null;
}

/** Studio id from a link's `studio` parameter. */
export function parseStudioId(value: string | null | undefined): number | null {
  return /^[1-9]\d{0,8}$/.test(value ?? "") ? Number(value) : null;
}

export async function fetchAnimeByKey(key: string): Promise<Anime | null> {
  const id = parseAnimeKey(key);
  if (id === null) return null;
  return (await fetchAnimeById(id)) ?? fetchTmdbAnime(id).catch(() => null);
}

/** Tells the browser when a failed catalog request is worth repeating. */
export function catalogBusy(): Response {
  const seconds = Math.min(60, Math.max(3, Math.ceil(aniListWaitMs() / 1000)));
  return Response.json({ error: "Catalog is busy", retryAfter: seconds }, { status: 503, headers: { "Retry-After": String(seconds), "Cache-Control": "no-store" } });
}
