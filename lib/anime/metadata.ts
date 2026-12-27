import type { Metadata } from "next";
import { shareMetadata } from "@/lib/share/metadata";
import type { FixedCard } from "@/lib/share/target";

/** Title and description of the anime pages that aren't about one title. */
export const ANIME_PAGES = {
  anime: ["Hana | Anime Series & Movies", "Watch anime series and movies with Hana, and pick up right where you left off."],
  "anime-browse": ["Browse Anime | Hana", "Browse the anime catalog — sort by popularity, trending, or rating and filter by genre, season, and format."],
  "anime-search": ["Search Anime | Hana", "Find an anime series or movie by title."],
  watchlist: ["Anime Library | Hana", "Saved anime and watch history on Hana."],
  unlock: ["Enter Code | Hana", "Anime on Hana is invite-only."],
} satisfies Partial<Record<FixedCard, [string, string]>>;

/** `shareMetadata` for the anime side, which is private: search engines stay out. */
export function animeMetadata(path: string, title: string, description?: string): Metadata {
  return {
    ...shareMetadata(path, title, description),
    robots: { index: false, follow: false },
    alternates: { canonical: null },
  };
}

export const animePageMetadata = (path: string, page: keyof typeof ANIME_PAGES) =>
  animeMetadata(path, ...ANIME_PAGES[page]);

export const ANIME_NOT_FOUND = animeMetadata("/anime", "Page not found | Hana");
