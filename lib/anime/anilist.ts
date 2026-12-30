import { adaptations, type Adaptation } from "@/lib/adaptations";
import { aniListWaitMs, assertNotRateLimited, noteRateLimit } from "@/lib/anilist";
import { stableCache } from "@/lib/stable-cache";
import type { Anime, AnimeListResult } from "./types";

const API = "https://graphql.anilist.co";

type Sort = "popular" | "trending" | "top" | "newest";
const SORT_MAP: Record<Sort, string> = {
  popular: "POPULARITY_DESC",
  trending: "TRENDING_DESC",
  top: "SCORE_DESC",
  newest: "START_DATE_DESC",
};

export const ANIME_FIELDS = /* GraphQL */ `
  id idMal
  title { romaji english native }
  synonyms
  description(asHtml: false)
  coverImage { large extraLarge }
  bannerImage
  genres
  averageScore
  popularity
  status
  episodes
  duration
  season
  seasonYear
  format
  source
  isAdult
  startDate { year month day }
  trailer { id site thumbnail }
  studios(isMain: true) { nodes { name } }
  externalLinks { site url type color icon }
  streamingEpisodes { title thumbnail url site }
`;

/** What a saved title needs. */
export const SLIM_FIELDS = /* GraphQL */ `
  id idMal
  title { romaji english native }
  description(asHtml: false)
  coverImage { large extraLarge }
  bannerImage
  genres
  averageScore
  status
  episodes
  seasonYear
  format
  studios(isMain: true) { nodes { name } }
`;

const LIST_QUERY = /* GraphQL */ `
  query AnimeList(
    $page: Int, $perPage: Int, $sort: [MediaSort], $search: String,
    $genre_in: [String], $status: MediaStatus, $season: MediaSeason,
    $seasonYear: Int, $format_in: [MediaFormat], $isAdult: Boolean,
    $startDate_greater: FuzzyDateInt, $startDate_lesser: FuzzyDateInt,
    $averageScore_greater: Int
  ) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { total currentPage lastPage perPage }
      media(
        type: ANIME, search: $search, sort: $sort, genre_in: $genre_in,
        status: $status, season: $season, seasonYear: $seasonYear,
        format_in: $format_in, isAdult: $isAdult,
        startDate_greater: $startDate_greater, startDate_lesser: $startDate_lesser,
        averageScore_greater: $averageScore_greater
      ) { ${ANIME_FIELDS} }
    }
  }
`;

const MEDIA_QUERY = /* GraphQL */ `
  query AnimeMedia($id: Int) {
    Media(id: $id, type: ANIME) {
      ${ANIME_FIELDS}
      studios(isMain: true) { nodes { id } }
      characters(sort: ROLE, perPage: 24) {
        edges {
          role
          node { id name { full } image { large } }
          voiceActors(language: JAPANESE) { name { full } }
        }
      }
      relations {
        edges { relationType(version: 2) node { type ${ANIME_FIELDS} } }
      }
      recommendations(sort: RATING_DESC, perPage: 18) {
        nodes { mediaRecommendation { type ${ANIME_FIELDS} } }
      }
    }
  }
`;

// AniList allows 30 requests a minute for the whole server, shared with the
// manga side. Results are kept in memory for five minutes and on disk after
// that: an old copy is shown at once and refreshed behind it, across deploys.
const MEMORY_MS = 300_000;
const gqlCache = new Map<string, { exp: number; data: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();
/** What AniList said was left of this minute's requests, and until when that holds. */
let quota = { left: Infinity, until: 0 };

/** Sections of one page often need the same query: share the request. */
function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const key = `${query}\n${JSON.stringify(variables)}`;
  const hit = gqlCache.get(key);
  if (hit && hit.exp > Date.now()) return Promise.resolve(hit.data as T);
  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T>;
  const request = storedRequest(query, variables)
    .then((data) => {
      if (gqlCache.size > 500) gqlCache.clear();
      gqlCache.set(key, { exp: Date.now() + MEMORY_MS, data });
      return data as T;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

const storedRequest = stableCache(gqlRequest, ["anime-anilist-v1"], { revalidate: 6 * 60 * 60 });

async function gqlRequest(query: string, variables: Record<string, unknown>): Promise<unknown> {
  // Waiting here only stalls the page: fail at once, and let it retry.
  assertNotRateLimited();
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Hana/1.0" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 429) {
    noteRateLimit(res);
    throw new Error("AniList rate limited");
  }
  const left = res.headers.get("x-ratelimit-remaining");
  if (left !== null) quota = { left: Number(left), until: Date.now() + 60_000 };
  const json = (await res.json().catch(() => null)) as { data?: unknown; errors?: { message?: string }[] } | null;
  if (json?.errors?.[0]) throw new Error(json.errors[0].message ?? "AniList error");
  if (!json?.data) throw new Error("AniList returned no data");
  return json.data;
}

/** Leaves the last requests of a minute to pages that can't do without them. */
const hasSpareRequests = () => !aniListWaitMs() && (quota.until < Date.now() || quota.left >= 12);

export type RawAnime = Raw;
type Raw = {
  isAdult?: boolean | null;
  type?: string | null;
  id: number; idMal?: number | null;
  title?: { romaji?: string | null; english?: string | null; native?: string | null } | null;
  synonyms?: string[] | null; description?: string | null;
  coverImage?: { large?: string | null; extraLarge?: string | null } | null;
  bannerImage?: string | null; genres?: string[] | null;
  averageScore?: number | null; popularity?: number | null;
  status?: string | null; episodes?: number | null; duration?: number | null;
  season?: string | null; seasonYear?: number | null; format?: string | null; source?: string | null;
  startDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  trailer?: { id?: string | null; site?: string | null } | null;
  studios?: { nodes?: { id?: number | null; name?: string | null }[] | null } | null;
  externalLinks?: { site?: string | null; url?: string | null; type?: string | null; color?: string | null; icon?: string | null }[] | null;
  streamingEpisodes?: { title?: string | null; thumbnail?: string | null; url?: string | null; site?: string | null }[] | null;
  characters?: { edges?: { role?: string | null; node?: { id?: number | null; name?: { full?: string | null } | null; image?: { large?: string | null } | null } | null; voiceActors?: { name?: { full?: string | null } | null }[] | null }[] | null } | null;
  relations?: { edges?: { relationType?: string | null; node?: Raw | null }[] | null } | null;
  recommendations?: { nodes?: { mediaRecommendation?: Raw | null }[] | null } | null;
};

/** "Episode 12 - Title" -> 12. AniList lists some shows newest-first. */
function episodeNumberOf(title?: string | null): number | null {
  const m = /^episode\s+(\d+)\b/i.exec(title ?? "");
  return m ? Number(m[1]) : null;
}

export function toAnime(m: Raw): Anime {
  return {
    key: `al:${m.id}`,
    id: m.id,
    idMal: m.idMal,
    title: m.title?.english ?? m.title?.romaji ?? m.title?.native ?? "Untitled",
    romaji: m.title?.romaji,
    english: m.title?.english,
    native: m.title?.native,
    synonyms: m.synonyms ?? undefined,
    description: m.description,
    coverUrl: m.coverImage?.extraLarge ?? m.coverImage?.large ?? null,
    bannerUrl: m.bannerImage ?? null,
    genres: m.genres ?? [],
    averageScore: m.averageScore,
    popularity: m.popularity,
    status: m.status,
    episodes: m.episodes,
    duration: m.duration,
    season: m.season,
    seasonYear: m.seasonYear,
    format: m.format,
    source: m.source,
    studio: m.studios?.nodes?.[0]?.name ?? null,
    studioId: m.studios?.nodes?.[0]?.id ?? null,
    trailerId: m.trailer?.id,
    trailerSite: m.trailer?.site,
    externalLinks: (m.externalLinks ?? []).filter((l) => l.site && l.url)
      .map((l) => ({ site: l.site!, url: l.url!, type: l.type, color: l.color, icon: l.icon })),
    // AniList streamingEpisodes carry the number only inside the title.
    streamingEpisodes: m.streamingEpisodes?.map((e, i) => ({
      title: e.title?.replace(/^episode\s+\d+\s*[-–:]\s*/i, "") ?? null,
      episode: episodeNumberOf(e.title) ?? i + 1,
      url: e.url,
      thumbnailUrl: e.thumbnail,
    })),
    startDate: m.startDate,
    startYear: m.startDate?.year,
    characters: (m.characters?.edges ?? [])
      .filter((e) => e.node?.name?.full)
      .map((e) => ({
        id: e.node!.id ?? 0,
        name: e.node!.name!.full!,
        imageUrl: e.node?.image?.large,
        role: e.role,
        voiceActor: e.voiceActors?.[0]?.name?.full,
      })),
    adaptations: m.relations ? adaptations(m.relations, "MANGA") : undefined,
    hasSeasons: (m.relations?.edges ?? []).some((e) => isStep(e.relationType) && e.node?.type !== "MANGA"),
    relations: (m.relations?.edges ?? [])
      // Relations also list the source manga and novels.
      .filter((e) => e.node && e.node.type !== "MANGA").slice(0, 12).map((e) => toAnime(e.node!)),
    recommendations: (m.recommendations?.nodes ?? [])
      .map((n) => n.mediaRecommendation)
      .filter((n): n is Raw => !!n && n.type !== "MANGA").map(toAnime),
  };
}

export async function fetchAnimeList(opts: {
  page?: number; perPage?: number; sort?: Sort; search?: string;
  genres?: string[]; status?: string; season?: string; seasonYear?: number;
  format?: string; minScore?: number;
} = {}): Promise<AnimeListResult> {
  const perPage = opts.perPage ?? 18;
  const page = opts.page ?? 1;
  const variables: Record<string, unknown> = {
    page, perPage,
    sort: [SORT_MAP[opts.sort ?? "popular"]],
    isAdult: false,
  };
  if (opts.search?.trim()) variables.search = opts.search.trim();
  if (opts.genres?.length) variables.genre_in = opts.genres;
  if (opts.status) variables.status = opts.status;
  if (opts.season) variables.season = opts.season;
  if (opts.seasonYear) variables.seasonYear = opts.seasonYear;
  if (opts.format) variables.format_in = [opts.format];
  if (opts.minScore) variables.averageScore_greater = opts.minScore * 10 - 1;
  const data = await gql<{ Page?: { pageInfo?: { total?: number | null }; media?: Raw[] | null } }>(LIST_QUERY, variables);
  return {
    data: (data.Page?.media ?? []).map(toAnime),
    total: data.Page?.pageInfo?.total ?? 0,
    page, perPage,
  };
}

export const getThisSeason = () => {
  const now = new Date();
  const season = ["WINTER", "SPRING", "SUMMER", "FALL"][Math.floor(now.getUTCMonth() / 3)];
  return fetchAnimeList({ sort: "popular", perPage: 18, season, seasonYear: now.getUTCFullYear() });
};

export async function searchAnime(q: string, perPage = 24, page = 1): Promise<AnimeListResult> {
  if (!q.trim()) return { data: [], total: 0, page, perPage };
  const data = await gql<{ Page?: { pageInfo?: { total?: number | null }; media?: Raw[] | null } }>(LIST_QUERY, {
    page, perPage, search: q.trim(), sort: ["SEARCH_MATCH", "POPULARITY_DESC"], isAdult: false,
  });
  return { data: (data.Page?.media ?? []).map(toAnime), total: data.Page?.pageInfo?.total ?? 0, page, perPage };
}

const STUDIO_QUERY = /* GraphQL */ `
  query StudioAnime($id: Int, $page: Int, $perPage: Int) {
    Studio(id: $id) {
      name
      media(isMain: true, sort: [POPULARITY_DESC], page: $page, perPage: $perPage) {
        pageInfo { hasNextPage }
        nodes { isAdult ${SLIM_FIELDS} }
      }
    }
  }
`;

/**
 * Everything a studio made as the main studio, most popular first. AniList's
 * own total is wrong here, so `total` only says whether another page follows.
 * An unknown studio has no name.
 */
export async function fetchStudioAnime(id: number, page = 1): Promise<AnimeListResult & { name: string | null }> {
  // The most AniList returns per page of a studio.
  const perPage = 25;
  type Studio = { name?: string | null; media?: { pageInfo?: { hasNextPage?: boolean | null } | null; nodes?: Raw[] | null } | null };
  const studio = await gql<{ Studio?: Studio | null }>(STUDIO_QUERY, { id, page, perPage })
    .then((data) => data.Studio)
    .catch((error) => {
      if (error instanceof Error && /not found/i.test(error.message)) return null;
      throw error;
    });
  const data = (studio?.media?.nodes ?? []).filter((media) => !media.isAdult).map(toAnime);
  const total = studio?.media?.pageInfo?.hasNextPage ? page * perPage + 1 : 0;
  return { name: studio?.name ?? null, data, total, page, perPage };
}

export async function fetchAnimeById(id: number): Promise<Anime | null> {
  try {
    const data = await gql<{ Media?: Raw | null }>(MEDIA_QUERY, { id });
    return data.Media ? toAnime(data.Media) : null;
  } catch {
    return null;
  }
}

/* Franchises: AniList links each title only to its neighbours, so season 1
   doesn't know about season 3. Follow the prequels and sequels to the end. */

const CHAIN_QUERY = /* GraphQL */ `
  query AnimeChain($ids: [Int]) {
    Page(perPage: 25) {
      media(id_in: $ids, type: ANIME) {
        id
        relations { edges { relationType(version: 2) node {
          id type
          relations { edges { relationType(version: 2) node { id type } } }
        } } }
      }
    }
  }
`;
const BY_IDS_QUERY = /* GraphQL */ `
  query AnimeByIds($ids: [Int]) {
    Page(perPage: 25) { media(id_in: $ids, type: ANIME) { ${ANIME_FIELDS} } }
  }
`;
const CHAIN_LIMIT = 24;
const CHAIN_TTL = 24 * 60 * 60_000;
/** Every member of a franchise points at the same list. */
const chains = new Map<number, { until: number; titles: Promise<Anime[]> }>();

const isStep = (type?: string | null) => type === "PREQUEL" || type === "SEQUEL";
type PageOf = { Page?: { media?: Raw[] | null } };

async function loadChain(start: number): Promise<Anime[]> {
  const members = new Set([start]);
  const expanded = new Set<number>();
  const walk = (media: Raw) => {
    // Past AniList's nesting limit lists come back empty: those get their own request.
    if (!media.relations?.edges?.length) return;
    expanded.add(media.id);
    for (const { relationType, node } of media.relations.edges) {
      if (!node || node.type === "MANGA" || !isStep(relationType)) continue;
      members.add(node.id);
      walk(node);
    }
  };
  for (let next = [start]; next.length && members.size < CHAIN_LIMIT; next = [...members].filter((id) => !expanded.has(id))) {
    const { Page } = await gql<PageOf>(CHAIN_QUERY, { ids: next.slice(0, 25) });
    Page?.media?.forEach(walk);
    next.forEach((id) => expanded.add(id));
  }
  const { Page } = await gql<PageOf>(BY_IDS_QUERY, { ids: [...members].slice(0, 25) });
  // In the order they came out; unannounced dates last.
  const date = ({ startDate: d }: Raw) => (d?.year ? d.year * 10_000 + (d.month ?? 12) * 100 + (d.day ?? 31) : Infinity);
  const titles = (Page?.media ?? []).filter((media) => !media.isAdult).map((media) => ({ media, at: date(media) }));
  return titles.sort((a, b) => (a.at === b.at ? 0 : a.at - b.at)).map(({ media }) => toAnime(media));
}

async function seasonChain(id: number): Promise<Anime[]> {
  let chain = chains.get(id);
  if (!chain || chain.until < Date.now()) {
    if (!hasSpareRequests()) return [];
    const titles = loadChain(id);
    chain = { until: Date.now() + CHAIN_TTL, titles };
    chains.set(id, chain);
    titles.then(
      (list) => list.forEach((title) => chains.set(title.id, chain!)),
      () => chains.delete(id),
    );
  }
  return chain.titles.catch(() => []);
}

export async function withSeasons(items: Adaptation[]): Promise<Adaptation[]> {
  const series = items.filter(item => ["TV", "TV_SHORT", "ONA"].includes(item.format));
  const known = new Map(items.map(item => [item.id, item]));
  const visited = new Set<number>();
  for (const seed of series) {
    if (visited.has(seed.id)) continue;
    const chain = await seasonChain(seed.id);
    if (!chain.length) break;
    for (const title of chain) {
      visited.add(title.id);
      if (known.has(title.id) || !title.format || !["TV", "TV_SHORT", "ONA"].includes(title.format)) continue;
      known.set(title.id, {
        id: title.id, title: title.title, format: title.format, year: title.startYear,
        cover: title.coverUrl, label: "Anime series",
      });
    }
  }
  return [...known.values()].sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity));
}

/** The whole story in release order, then side stories, specials and the rest. */
export async function fetchFranchise(anime: Anime): Promise<Anime[]> {
  const direct = anime.relations ?? [];
  if (!anime.key.startsWith("al:") || !anime.hasSeasons) return direct;
  const seasons = (await seasonChain(anime.id)).filter((title) => title.key !== anime.key);
  const known = new Set(seasons.map((title) => title.key));
  return [...seasons, ...direct.filter((title) => !known.has(title.key))];
}
