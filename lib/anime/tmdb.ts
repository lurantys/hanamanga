import { stableCache } from "@/lib/stable-cache";
import { loadIdMap } from "./id-map";
import type { Anime, AnimeListResult } from "./types";

/**
 * Popular, top-rated and movie lists from TMDB (The Movie Database), which
 * has no tight request limit like AniList's. Every title is matched to its
 * AniList entry, so cards open the same pages, seasons and saved progress.
 * Set TMDB_ACCESS_TOKEN (server only). Without it AniList fills these lists.
 */
const BASE = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";
const DAY = 24 * 60 * 60;

export type ListOptions = {
  page?: number; perPage?: number; sort?: string; search?: string; genres?: string[];
  status?: string; season?: string; seasonYear?: number; format?: string; minScore?: number;
};

/** TMDB rates whole shows and knows few genres: anything finer is AniList's. */
export function tmdbCanList(o: ListOptions): boolean {
  return Boolean(process.env.TMDB_ACCESS_TOKEN?.trim())
    && ["popular", "trending", "top"].includes(o.sort ?? "popular")
    && ["", "TV", "MOVIE"].includes(o.format ?? "")
    && !o.status && !o.search && !o.genres?.length && !o.season && !o.seasonYear;
}

type Genre = { id: number; name: string };
type Item = { id: number; vote_average?: number };
type Details = Item & {
  images?: { logos?: { iso_639_1: string | null; file_path: string }[] };
  logoPath?: string;
  name?: string; title?: string; original_name?: string; original_title?: string;
  overview?: string; poster_path?: string | null; backdrop_path?: string | null;
  genres?: Genre[]; first_air_date?: string; release_date?: string; status?: string; runtime?: number | null;
  production_companies?: { name: string }[];
  number_of_episodes?: number | null;
};
type List = { results?: Item[]; total_results?: number; total_pages?: number };

async function request(path: string, params: Record<string, string>): Promise<unknown> {
  const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${process.env.TMDB_ACCESS_TOKEN?.trim()}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`TMDB ${res.status} on ${path}`);
  return res.json();
}

const fetchList = stableCache(
  async (path: string, params: Record<string, string>): Promise<List> => {
    const { results, total_results, total_pages } = (await request(path, params)) as List;
    return { results: results?.map(({ id }) => ({ id })), total_results, total_pages };
  },
  ["anime-tmdb-list-v1"], { revalidate: DAY / 4 },
);

const fetchDetails = stableCache(
  async (type: "tv" | "movie", id: number, artwork = false): Promise<Details> => {
    const d = (await request(`/${type}/${id}`, artwork ? {
      append_to_response: "images", include_image_language: "en,ja,null",
    } : {})) as Details;
    const logos = d.images?.logos ?? [];
    const logo = ["en", "ja", null].map(lang => logos.find(
      image => image.iso_639_1 === lang && /^\/[\w-]+\.png$/i.test(image.file_path),
    )).find(Boolean);
    return {
      logoPath: logo?.file_path,
      id: d.id, name: d.name ?? d.title, original_name: d.original_name ?? d.original_title, overview: d.overview,
      poster_path: d.poster_path, backdrop_path: d.backdrop_path, genres: d.genres, vote_average: d.vote_average,
      first_air_date: d.first_air_date ?? d.release_date, status: d.status, runtime: d.runtime,
      production_companies: d.production_companies?.slice(0, 1), number_of_episodes: d.number_of_episodes,
    };
  },
  ["anime-tmdb-details-v2"], { revalidate: DAY },
);

const STATUS: Record<string, string> = {
  "Returning Series": "RELEASING", "In Production": "RELEASING", Ended: "FINISHED", Released: "FINISHED",
  Canceled: "CANCELLED", Planned: "NOT_YET_RELEASED",
};

/** `parts` is how many AniList entries the show is split into; the card opens the first. */
function toAnime(d: Details, anilistId: number, parts: number, movie: boolean): Anime {
  const year = Number(d.first_air_date?.slice(0, 4)) || null;
  return {
    key: `al:${anilistId}`,
    id: anilistId,
    title: d.name ?? d.original_name ?? "Untitled",
    description: d.overview || null,
    coverUrl: d.poster_path ? `${IMG}/w500${d.poster_path}` : null,
    bannerUrl: d.backdrop_path ? `${IMG}/w1280${d.backdrop_path}` : null,
    genres: (d.genres ?? []).filter((g) => g.name !== "Animation").flatMap((g) => (g.name === "Action & Adventure" ? ["Action", "Adventure"] : [g.name])),
    averageScore: d.vote_average ? Math.round(d.vote_average * 10) : null,
    status: parts > 1 ? "FINISHED" : STATUS[d.status ?? ""] ?? null,
    // TMDB counts the whole show, whatever AniList's first season has.
    episodes: movie ? 1 : parts > 1 ? null : d.number_of_episodes ?? null,
    duration: movie ? d.runtime : null,
    seasonYear: year,
    startYear: year,
    format: movie ? "MOVIE" : "TV",
    studio: d.production_companies?.[0]?.name ?? null,
  };
}

/**
 * Swaps the banner for the show's TMDB artwork: a sharp 16:9 picture, where
 * AniList has a thin strip or nothing at all for many new titles. Seasons share
 * their show's picture. Decoration only, so a slow TMDB keeps the old banner.
 */
export async function withBackdrop(anime: Anime): Promise<Anime> {
  if (!process.env.TMDB_ACCESS_TOKEN?.trim()) return anime;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const find = async () => {
    const match = (await loadIdMap()).tmdb[anime.id];
    return match ? fetchDetails(...match, true) : null;
  };
  const artwork = await Promise.race([
    find().catch(() => null),
    new Promise<null>((resolve) => { timer = setTimeout(resolve, 1_500, null); }),
  ]);
  clearTimeout(timer);
  if (!artwork) return anime;
  return {
    ...anime,
    bannerUrl: artwork.backdrop_path ? IMG + "/w1280" + artwork.backdrop_path : anime.bannerUrl,
    logoUrl: artwork.logoPath ? IMG + "/w500" + artwork.logoPath : anime.logoUrl,
  };
}

const daysAgo = (days: number) => new Date(Date.now() - days * DAY * 1000).toISOString().slice(0, 10);

export async function fetchTmdbList(o: ListOptions): Promise<AnimeListResult> {
  const movie = o.format === "MOVIE";
  const type = movie ? "movie" : "tv";
  const sort = o.sort ?? "popular";
  const page = o.page ?? 1;
  const params: Record<string, string> = {
    page: String(page), with_genres: "16", with_original_language: "ja", include_adult: "false",
    without_keywords: "198385",
    // Most voted is all-time popularity; TMDB's own "popularity" is this week's.
    sort_by: sort === "top" ? "vote_average.desc" : sort === "trending" ? "popularity.desc" : "vote_count.desc",
    "vote_count.gte": sort === "top" ? "500" : "10",
  };
  if (sort === "trending") {
    // Without these, decades-old children's series are always on top.
    params.without_genres = "10762,10751";
    params[movie ? "primary_release_date.gte" : "air_date.gte"] = daysAgo(movie ? 730 : 90);
    params[movie ? "primary_release_date.lte" : "air_date.lte"] = daysAgo(0);
  }
  if (o.minScore) params["vote_average.gte"] = String(o.minScore);

  const [list, ids] = await Promise.all([fetchList(`/discover/${type}`, params), loadIdMap()]);
  const seen = new Set<number>();
  const matched = (list.results ?? []).flatMap(({ id }) => {
    const entry = ids[type][id];
    if (!entry || seen.has(entry[0])) return [];
    seen.add(entry[0]);
    return [{ id, entry }];
  });
  // One title that fails to load must not take the others with it.
  const cards = await Promise.allSettled(matched.map(async ({ id, entry }) => toAnime(await fetchDetails(type, id), entry[0], entry[1], movie)));
  const data = cards.flatMap((card) => (card.status === "fulfilled" && card.value.coverUrl ? [card.value] : []));
  if (!data.length && list.results?.length && page === 1) throw new Error("TMDB titles could not be loaded");
  return { data: data.slice(0, Math.max(o.perPage ?? 20, 1)), total: list.total_results ?? data.length, page, perPage: 20 };
}


// Keep the AniList key used by the player and library even during an upstream outage.
export async function fetchTmdbAnime(id: number): Promise<Anime | null> {
  if (!process.env.TMDB_ACCESS_TOKEN?.trim()) return null;
  const ids = await loadIdMap();
  const match = ids.tmdb[id];
  if (!match) return null;
  const [type, tmdbId] = match;
  const entry = ids[type][tmdbId];
  // A whole-show record cannot stand in for a later season or a special.
  if (!entry || entry[0] !== id) return null;
  const detail = await fetchDetails(type, tmdbId, true);
  return toAnime(detail, id, entry[1], type === "movie");
}

type SearchHit = Details & { media_type: string; adult?: boolean };
export async function searchTmdbAnime(query: string, page: number, perPage: number): Promise<AnimeListResult> {
  const [ids, response] = await Promise.all([
    loadIdMap(),
    request("/search/multi", { query, page: String(page), include_adult: "false" }),
  ]);
  const hits = response as { results?: SearchHit[]; total_pages?: number };
  const seen = new Set<number>();
  const data: Anime[] = [];
  for (const hit of hits.results ?? []) {
    const type = hit.media_type;
    if (hit.adult || (type !== "tv" && type !== "movie")) continue;
    const entry = ids[type][hit.id];
    if (!entry || seen.has(entry[0])) continue;
    seen.add(entry[0]);
    data.push(toAnime({
      ...hit, name: hit.name ?? hit.title, original_name: hit.original_name ?? hit.original_title,
      first_air_date: hit.first_air_date ?? hit.release_date,
    }, entry[0], entry[1], type === "movie"));
  }
  const total = (hits.total_pages ?? 0) > page ? page * perPage + 1 : (page - 1) * perPage + data.length;
  return { data: data.slice(0, perPage), total, page, perPage };
}
