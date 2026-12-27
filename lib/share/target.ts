import { parseFilters } from "@/lib/anime/browse";
import { GENRES as ANIME_GENRES } from "@/lib/anime/types";
import { GENRES as MANGA_GENRES } from "@/lib/genres";

/** Cards that look the same for everyone, stored in public/social. */
export type FixedCard =
  | "home" | "browse" | "search" | "library" | "about" | "account" | "login"
  | "anime" | "anime-browse" | "anime-search" | "watchlist" | "unlock";

/** `fallback` is the fixed card shown when the link's own card can't be made. */
export type ShareTarget =
  | { kind: "fixed"; fallback: FixedCard }
  | { kind: "manga" | "characters" | "reader"; id: string; fallback: FixedCard }
  | { kind: "chapter"; id: string; chapterId: string; number?: number; fallback: FixedCard }
  | { kind: "genre" | "anime-genre"; genres: string[]; fallback: FixedCard }
  | { kind: "results" | "author" | "anime-results"; query: string; fallback: FixedCard }
  | { kind: "series" | "watch"; id: string; fallback: FixedCard }
  | { kind: "episode"; id: string; number: number; fallback: FixedCard };

const fixed = (fallback: FixedCard): ShareTarget => ({ kind: "fixed", fallback });

const FIXED: Record<string, FixedCard> = {
  "/": "home", "/library": "library", "/about": "about", "/account": "account", "/login": "login",
  "/anime": "anime", "/anime/library": "watchlist", "/anime/unlock": "unlock",
};

const positive = (value: string | null) => {
  const n = value?.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 && n < 100_000 ? n : undefined;
};

/** Only real genres, so a link can't put arbitrary words on a genre card. */
function knownGenres(params: URLSearchParams, names: readonly string[]) {
  return parseFilters(Object.fromEntries(params)).genres
    .flatMap((genre) => names.find((name) => name.toLowerCase() === genre.toLowerCase()) ?? [])
    .slice(0, 2);
}

/** Links on the anime side, which can be switched off (lib/anime/access.ts). */
export const isAnimeTarget = (target: ShareTarget) =>
  ["anime", "anime-browse", "anime-search", "watchlist", "unlock"].includes(target.fallback);

/** Which preview card belongs to a Hana link, given as a path with its query. */
export function shareTarget(path: string): ShareTarget {
  let url: URL;
  let parts: string[];
  try {
    url = new URL(path.slice(0, 600), "https://hana.local");
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return fixed("home");
  }
  const params = url.searchParams;
  const query = (name: string) => (params.get(name) ?? "").trim().replace(/\s+/g, " ").slice(0, 100);
  const [section, id, page] = parts;
  const known = FIXED[`/${parts.join("/")}`];
  if (known) return fixed(known);

  if (section === "browse") {
    const genres = knownGenres(params, MANGA_GENRES.map((g) => g.name));
    return genres.length ? { kind: "genre", genres, fallback: "browse" } : fixed("browse");
  }
  if (section === "search") {
    if (query("author").length > 1) return { kind: "author", query: query("author"), fallback: "search" };
    if (query("q").length > 1) return { kind: "results", query: query("q"), fallback: "search" };
    return fixed("search");
  }
  if (section === "anime" && id === "browse") {
    const genres = knownGenres(params, ANIME_GENRES);
    return genres.length ? { kind: "anime-genre", genres, fallback: "anime-browse" } : fixed("anime-browse");
  }
  if (section === "anime" && id === "search") {
    return query("q").length > 1
      ? { kind: "anime-results", query: query("q"), fallback: "anime-search" } : fixed("anime-search");
  }
  const anime = section === "anime" || section === "watch";
  const fallback = anime ? "anime" : "home";
  if (!id || !/^[\w:.-]{1,80}$/.test(id)) return fixed(fallback);
  if (section === "anime") return { kind: "series", id, fallback };
  if (section === "watch") {
    const number = positive(params.get("episode"));
    return number ? { kind: "episode", id, number, fallback } : { kind: "watch", id, fallback };
  }
  if (section === "manga") return { kind: page === "characters" ? "characters" : "manga", id, fallback };
  if (section === "read") {
    if (!page || !/^[\w:.-]{1,80}$/.test(page)) return { kind: "reader", id, fallback };
    const number = positive(params.get("chapter")) ?? positive(/^c(\d+(?:\.\d+)?)$/.exec(page)?.[1] ?? null);
    return { kind: "chapter", id, chapterId: page, number, fallback };
  }
  return fixed(fallback);
}
