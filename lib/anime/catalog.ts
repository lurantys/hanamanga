import { aniListWaitMs } from "@/lib/anilist";
import type { Anime, AnimeListResult } from "./types";
import { GENRES } from "./types";
import {
  fetchAnimeList as alList, searchAnime as alSearch, fetchAnimeById as alById,
  getTrending as alTrending, getPopular as alPopular, getTopRated as alTop,
  getMovies as alMovies, getThisSeason as alSeason,
} from "./anilist";
import {
  hasTmdb, TMDB_GENRES, fetchTmdbList, searchTmdb, fetchTmdbById,
  getTmdbTrending, getTmdbPopular, getTmdbTopRated, getTmdbMovies, getTmdbThisSeason,
} from "./tmdb";

/**
 * Catalog facade: TMDB when a key is configured (faster, no 429 walls),
 * AniList otherwise. Both return the same Anime shape; `key` namespaces ids
 * ("tmdb:123" / "al:456") so URLs/library entries never collide.
 */
export const useTmdb = hasTmdb();
export const GENRE_OPTIONS: readonly string[] = useTmdb ? TMDB_GENRES : GENRES;
export const catalogName = useTmdb ? "TMDB" : "AniList";

type ListOpts = Parameters<typeof alList>[0];

export function fetchAnimeList(opts: ListOpts = {}): Promise<AnimeListResult> {
  return useTmdb ? fetchTmdbList(opts) : alList(opts);
}
export function searchAnime(q: string, perPage = 24, page = 1): Promise<AnimeListResult> {
  return useTmdb ? searchTmdb(q, perPage, page) : alSearch(q, perPage, page);
}
export const getTrending = () => (useTmdb ? getTmdbTrending() : alTrending());
export const getPopular = () => (useTmdb ? getTmdbPopular() : alPopular());
export const getTopRated = () => (useTmdb ? getTmdbTopRated() : alTop());
export const getMovies = () => (useTmdb ? getTmdbMovies() : alMovies());
export const getThisSeason = () => (useTmdb ? getTmdbThisSeason() : alSeason());

/** Parse "tmdb:123" / "al:456" / plain "456" (legacy = AniList). */
export function parseAnimeKey(key: string): { provider: "tmdb" | "al"; id: number } | null {
  const m = /^(tmdb|al)[:/](\d+)$/.exec(decodeURIComponent(key));
  if (m) return { provider: m[1] as "tmdb" | "al", id: Number(m[2]) };
  if (/^\d+$/.test(key)) return { provider: "al", id: Number(key) };
  return null;
}

export async function fetchAnimeByKey(key: string): Promise<Anime | null> {
  const parsed = parseAnimeKey(key);
  if (!parsed) return null;
  if (parsed.provider === "tmdb") return hasTmdb() ? fetchTmdbById(parsed.id) : null;
  return alById(parsed.id);
}

/** Tells the browser when a failed catalog request is worth repeating. */
export function catalogBusy(): Response {
  const seconds = Math.min(60, Math.max(3, Math.ceil(aniListWaitMs() / 1000)));
  return Response.json({ error: "Catalog is busy", retryAfter: seconds }, { status: 503, headers: { "Retry-After": String(seconds), "Cache-Control": "no-store" } });
}
