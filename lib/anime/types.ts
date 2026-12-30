import type { Adaptation } from "../adaptations";
export type AnimeStatus = "RELEASING" | "FINISHED" | "NOT_YET_RELEASED" | "CANCELLED" | "HIATUS";

export type Anime = {
  adaptations?: Adaptation[];
  /** Provider-namespaced key used in URLs, e.g. "al:154587". */
  key: string;
  id: number;
  idMal?: number | null;
  title: string;
  romaji?: string | null;
  english?: string | null;
  native?: string | null;
  synonyms?: string[];
  description?: string | null;
  coverUrl?: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  genres: string[];
  averageScore?: number | null; // 0-100 from AniList
  popularity?: number | null;
  status?: AnimeStatus | string | null;
  episodes?: number | null;
  duration?: number | null; // minutes
  season?: string | null;
  seasonYear?: number | null;
  format?: string | null; // TV, TV_SHORT, MOVIE, SPECIAL, OVA, ONA, MUSIC
  source?: string | null;
  studio?: string | null;
  /** AniList studio id. Only set on a title's own page. */
  studioId?: number | null;
  trailerId?: string | null;
  trailerSite?: string | null;
  externalLinks?: ExternalLink[];
  streamingEpisodes?: { title?: string | null; episode?: number | null; url?: string | null; thumbnailUrl?: string | null }[];
  startDate?: { year?: number | null; month?: number | null; day?: number | null } | null;
  startYear?: number | null;
  characters?: { id: number; name: string; imageUrl?: string | null; role?: string | null; voiceActor?: string | null }[];
  relations?: Anime[];
  /** Has a prequel or sequel, so there may be more seasons than `relations` lists. */
  hasSeasons?: boolean;
  recommendations?: Anime[];
};

/** One entry of an episode list, merged from every metadata source we have. */
export type EpisodeInfo = {
  number: number;
  title?: string | null;
  synopsis?: string | null;
  thumbnailUrl?: string | null;
  airedOn?: string | null;
  durationSeconds?: number | null;
  filler?: boolean;
  skips?: SkipSegment[];
};

export type SkipSegment = { kind: "recap" | "opening" | "ending" | "preview"; start: number; end: number };

/** Just what cards and local storage need: keeps page payloads small. */
/** AniList supplies each site's logo (white, for its brand color). */
export type ExternalLink = { site: string; url: string; type?: string | null; color?: string | null; icon?: string | null };

export function slimAnime(a: Anime): Anime {
  return {
    key: a.key, id: a.id, idMal: a.idMal, title: a.title, description: a.description,
    coverUrl: a.coverUrl, bannerUrl: a.bannerUrl, logoUrl: a.logoUrl, genres: a.genres,
    averageScore: a.averageScore, status: a.status, episodes: a.episodes,
    seasonYear: a.seasonYear, format: a.format, studio: a.studio,
  };
}

export function formatLabel(format?: string | null): string | null {
  if (!format) return null;
  const labels: Record<string, string> = { TV: "TV", TV_SHORT: "TV Short", MOVIE: "Movie", SPECIAL: "Special", OVA: "OVA", ONA: "ONA", MUSIC: "Music" };
  return labels[format] ?? format;
}

type Formatted = Pick<Anime, "format" | "episodes">;

/** One full-length film. The few movies released in several parts still list them as episodes. */
export const isMovie = (anime: Formatted) => anime.format === "MOVIE" && (anime.episodes ?? 1) <= 1;

/** "Episode 5", or "Movie" for a film. */
export const episodeLabel = (anime: Formatted, episode: number) => isMovie(anime) ? "Movie" : `Episode ${episode}`;

/** "Frieren, Episode 5". A movie is just its title. */
export const watchTitle = (anime: Pick<Anime, "title"> & Formatted, episode: number) =>
  isMovie(anime) ? anime.title : `${anime.title}, Episode ${episode}`;

export type AnimeListResult = { data: Anime[]; total: number; page: number; perPage: number };

export function rating10(a: Pick<Anime, "averageScore">): number {
  return a.averageScore ? a.averageScore / 10 : 0;
}

export function statusLabel(status?: string | null): string {
  switch (status) {
    case "RELEASING": return "Ongoing";
    case "FINISHED": return "Completed";
    case "NOT_YET_RELEASED": return "Upcoming";
    case "HIATUS": return "Hiatus";
    case "CANCELLED": return "Cancelled";
    default: return "Series";
  }
}

/** Clean AniList HTML description to plain text. */
export function cleanDescription(html?: string | null): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, "—")
    .replace(/&hellip;/g, "…")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function truncate(text: string | null | undefined, max = 160): string {
  const t = cleanDescription(text);
  if (t.length <= max) return t;
  return t.slice(0, max - 1).trimEnd() + "…";
}

export const GENRES = [
  "Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Horror",
  "Mahou Shoujo", "Mecha", "Music", "Mystery", "Psychological", "Romance",
  "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller",
] as const;
