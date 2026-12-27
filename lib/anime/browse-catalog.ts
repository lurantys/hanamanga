import type { BrowseFilters } from "./browse";
import { fetchAnimeList } from "./catalog";
import { slimAnime, type Anime } from "./types";

export async function browse(f: BrowseFilters, page: number): Promise<{ data: Anime[]; total: number }> {
  const result = await fetchAnimeList({
    page, perPage: 24, sort: f.sort as "popular", genres: f.genres.length ? f.genres : undefined,
    status: f.status || undefined, format: f.format || undefined, season: f.season || undefined,
    // AniList only filters by season within a year.
    seasonYear: f.year ? Number(f.year) : f.season ? new Date().getUTCFullYear() : undefined,
    minScore: f.minScore ? Number(f.minScore) : undefined,
  });
  return { data: result.data.map(slimAnime), total: result.total };
}
