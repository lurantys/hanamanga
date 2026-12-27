import type { Anime, AnimeListResult } from "./types";

/**
 * TMDB (The Movie Database) catalog — primary source when configured.
 * Free key: https://www.themoviedb.org/settings/api
 * Set ONE of in .env.local (server-side only, never NEXT_PUBLIC):
 *   TMDB_ACCESS_TOKEN=...   (v4 Read Access Token, sent as Bearer)
 *   TMDB_API_KEY=...        (v3 API key, sent as ?api_key=)
 * Without a key, lib/catalog.ts falls back to AniList automatically.
 * Anime on TMDB = genre 16 (Animation) + original language ja.
 */

const BASE = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";

export function hasTmdb(): boolean {
  return Boolean(process.env.TMDB_ACCESS_TOKEN?.trim() || process.env.TMDB_API_KEY?.trim());
}

export const TMDB_GENRES = [
  "Action & Adventure", "Animation", "Comedy", "Crime", "Drama", "Family",
  "Horror", "Kids", "Mystery", "Romance", "Sci-Fi & Fantasy", "Thriller",
] as const;

const GENRE_ID: Record<string, number> = {
  "Action & Adventure": 10759, "Animation": 16, "Comedy": 35, "Crime": 80,
  "Drama": 18, "Family": 10751, "Horror": 27, "Kids": 10762, "Mystery": 9648,
  "Romance": 10749, "Sci-Fi & Fantasy": 10765, "Thriller": 53,
  "Action": 28, "Adventure": 12, "Fantasy": 14, "Music": 10402,
  "Science Fiction": 878, "War & Politics": 10768, "History": 36,
};
const ID_GENRE: Record<number, string> = Object.fromEntries(
  Object.entries(GENRE_ID).map(([name, id]) => [id, name]),
);

const cache = new Map<string, { exp: number; data: unknown }>();

async function tmdbFetch(path: string, params: Record<string, string | number | undefined> = {}, attempt = 0): Promise<unknown> {
  const key = `${path}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))}`;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.data;
  const token = process.env.TMDB_ACCESS_TOKEN?.trim();
  const apiKey = process.env.TMDB_API_KEY?.trim();
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
  if (!token && apiKey) qs.set("api_key", apiKey);
  const res = await fetch(`${BASE}${path}?${qs}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 429 && attempt < 2) {
    await new Promise((r) => setTimeout(r, 1500));
    return tmdbFetch(path, params, attempt + 1);
  }
  if (!res.ok) throw new Error(`TMDB ${res.status} on ${path}`);
  const data = (await res.json()) as unknown;
  cache.set(key, { exp: Date.now() + 300_000, data });
  return data;
}

type TmdbItem = {
  id: number; media_type?: string;
  name?: string; title?: string; original_name?: string; original_title?: string;
  overview?: string; poster_path?: string | null; backdrop_path?: string | null;
  genre_ids?: number[]; genres?: { id: number; name: string }[];
  vote_average?: number; popularity?: number; original_language?: string;
  first_air_date?: string; release_date?: string;
  number_of_episodes?: number; episode_run_time?: number[];
  status?: string; production_companies?: { name: string }[];
  // detail extras
  credits?: { cast?: { id: number; name: string; character?: string; profile_path?: string | null }[] };
  similar?: { results?: TmdbItem[] }; recommendations?: { results?: TmdbItem[] };
  seasons?: { season_number: number; episode_count: number }[];
};

function img(path: string | null | undefined, size: string): string | null {
  return path ? `${IMG}/${size}${path}` : null;
}

function seasonFromDate(d?: string): string | null {
  if (!d) return null;
  const m = new Date(d).getUTCMonth();
  return m <= 2 ? "WINTER" : m <= 5 ? "SPRING" : m <= 8 ? "SUMMER" : "FALL";
}

function toAnime(m: TmdbItem, type: "tv" | "movie"): Anime {
  const isMovie = type === "movie";
  const date = isMovie ? m.release_date : m.first_air_date;
  const genres = m.genres?.length
    ? m.genres.map((g) => g.name)
    : (m.genre_ids ?? []).map((id) => ID_GENRE[id]).filter(Boolean);
  const statusMap: Record<string, string> = {
    "Returning Series": "RELEASING", "In Production": "RELEASING",
    "Ended": "FINISHED", "Canceled": "CANCELLED", "Planned": "NOT_YET_RELEASED",
    "Released": "FINISHED",
  };
  return {
    key: `tmdb:${m.id}`,
    id: m.id,
    title: (isMovie ? m.title : m.name) ?? m.original_title ?? m.original_name ?? "Untitled",
    romaji: (isMovie ? m.original_title : m.original_name) ?? null,
    english: (isMovie ? m.title : m.name) ?? null,
    native: null,
    description: m.overview || null,
    coverUrl: img(m.poster_path, "w500"),
    bannerUrl: img(m.backdrop_path, "w1280"),
    genres,
    averageScore: m.vote_average != null ? Math.round(m.vote_average * 10) : null,
    popularity: m.popularity != null ? Math.round(m.popularity) : null,
    status: statusMap[m.status ?? ""] ?? (isMovie ? "FINISHED" : "RELEASING"),
    episodes: isMovie ? 1 : (m.number_of_episodes ?? null),
    duration: isMovie ? null : (m.episode_run_time?.[0] ?? null),
    season: seasonFromDate(date),
    seasonYear: date ? Number(date.slice(0, 4)) : null,
    format: isMovie ? "MOVIE" : "TV",
    source: null,
    studio: m.production_companies?.[0]?.name ?? null,
    startYear: date ? Number(date.slice(0, 4)) : null,
    characters: (m.credits?.cast ?? []).slice(0, 24).map((c) => ({
      id: c.id, name: c.character || c.name, imageUrl: img(c.profile_path, "w185"),
      role: c.character, voiceActor: c.name,
    })),
    relations: [...(m.similar?.results ?? []), ...(m.recommendations?.results ?? [])]
      .filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i)
      .slice(0, 12)
      .map((r) => toAnime(r, r.media_type === "movie" || (!r.media_type && isMovie) ? "movie" : "tv")),
  };
}

type TmdbList = { results?: TmdbItem[]; total_results?: number; page?: number };

async function discover(type: "tv" | "movie", params: Record<string, string | number | undefined>): Promise<TmdbList> {
  return (await tmdbFetch(`/discover/${type}`, {
    include_adult: "false", watch_region: undefined, ...params,
  })) as TmdbList;
}

function isAnimeItem(m: TmdbItem): boolean {
  return m.original_language === "ja" && (m.genre_ids?.includes(16) ?? m.genres?.some((g) => g.id === 16) ?? true);
}

export async function fetchTmdbList(opts: {
  page?: number; perPage?: number; sort?: string; genres?: string[];
  status?: string; season?: string; seasonYear?: number; format?: string; search?: string;
  minScore?: number;
} = {}): Promise<AnimeListResult> {
  const page = opts.page ?? 1;
  const isMovie = opts.format === "MOVIE";
  const type = isMovie ? "movie" : "tv";
  const sortMap: Record<string, string> = {
    popular: "popularity.desc", trending: "popularity.desc",
    top: "vote_average.desc", newest: isMovie ? "primary_release_date.desc" : "first_air_date.desc",
  };
  const params: Record<string, string | number | undefined> = {
    page, sort_by: sortMap[opts.sort ?? "popular"] ?? "popularity.desc",
    with_genres: [16, ...(opts.genres ?? []).map((g) => GENRE_ID[g]).filter(Boolean)].join(","),
    with_original_language: "ja",
  };
  if (opts.sort === "top") params["vote_count.gte"] = 100;
  if (opts.minScore) params["vote_average.gte"] = opts.minScore;
  if (opts.seasonYear) {
    const ranges: Record<string, [string, string]> = {
      WINTER: [`${opts.seasonYear}-01-01`, `${opts.seasonYear}-03-31`],
      SPRING: [`${opts.seasonYear}-04-01`, `${opts.seasonYear}-06-30`],
      SUMMER: [`${opts.seasonYear}-07-01`, `${opts.seasonYear}-09-30`],
      FALL: [`${opts.seasonYear}-10-01`, `${opts.seasonYear}-12-31`],
    };
    const [gte, lte] = ranges[opts.season ?? ""] ?? [`${opts.seasonYear}-01-01`, `${opts.seasonYear}-12-31`];
    params[isMovie ? "primary_release_date.gte" : "first_air_date.gte"] = gte;
    params[isMovie ? "primary_release_date.lte" : "first_air_date.lte"] = lte;
  }
  if (!isMovie && opts.status === "RELEASING") params.with_status = 0;
  if (!isMovie && opts.status === "FINISHED") params.with_status = 1;

  if (opts.search) {
    const [tv, mv] = await Promise.all([
      tmdbFetch(`/search/tv`, { query: opts.search, page, include_adult: "false" }) as Promise<TmdbList>,
      tmdbFetch(`/search/movie`, { query: opts.search, page, include_adult: "false" }) as Promise<TmdbList>,
    ]);
    const merged = [...(tv.results ?? []), ...(mv.results ?? [])]
      .filter(isAnimeItem)
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    return {
      data: merged.slice(0, opts.perPage ?? 20).map((m) => toAnime(m, (m as TmdbItem).media_type === "movie" || isMovie ? "movie" : "tv")),
      total: (tv.total_results ?? 0) + (mv.total_results ?? 0), page, perPage: opts.perPage ?? 20,
    };
  }
  const raw = await discover(type, params);
  return {
    data: (raw.results ?? []).map((m) => toAnime(m, type)),
    total: raw.total_results ?? 0, page, perPage: 20,
  };
}

export const getTmdbTrending = async () => {
  try {
    const raw = (await tmdbFetch(`/trending/tv/day`, { page: 1 })) as TmdbList;
    const filtered = (raw.results ?? []).filter(isAnimeItem);
    if (filtered.length >= 5) return { data: filtered.slice(0, 18).map((m) => toAnime(m, "tv")), total: filtered.length, page: 1, perPage: 18 };
  } catch { /* fall through */ }
  return fetchTmdbList({ sort: "popular", perPage: 18 });
};
export const getTmdbPopular = () => fetchTmdbList({ sort: "popular", perPage: 18 });
export const getTmdbTopRated = () => fetchTmdbList({ sort: "top", perPage: 18 });
export const getTmdbMovies = () => fetchTmdbList({ sort: "popular", format: "MOVIE", perPage: 18 });
export const getTmdbThisSeason = () => fetchTmdbList({ sort: "popular", seasonYear: new Date().getUTCFullYear(), perPage: 18 });
export const searchTmdb = (q: string, perPage = 24, page = 1) => fetchTmdbList({ search: q, perPage, page });

export async function fetchTmdbById(id: number): Promise<Anime | null> {
  for (const type of ["tv", "movie"] as const) {
    try {
      const detail = (await tmdbFetch(`/${type}/${id}`, { append_to_response: "credits,similar,recommendations" })) as TmdbItem;
      const anime = toAnime(detail, type);
      if (type === "tv") {
        try {
          const s1 = (await tmdbFetch(`/tv/${id}/season/1`, {})) as { episodes?: { episode_number: number; name: string }[] };
          anime.streamingEpisodes = (s1.episodes ?? []).map((e) => ({ episode: e.episode_number, title: e.name, url: null }));
        } catch { /* season titles optional */ }
      }
      return anime;
    } catch { /* try next type */ }
  }
  return null;
}
