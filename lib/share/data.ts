import { fetchAniListCharacters } from "@/lib/anilist";
import { browse } from "@/lib/anime/browse-catalog";
import { parseFilters } from "@/lib/anime/browse";
import { fetchAnimeByKey, searchAnime, withBackdrop } from "@/lib/anime/catalog";
import { getEpisodes } from "@/lib/anime/stream";
import { formatLabel, isMovie, truncate, watchTitle, type Anime } from "@/lib/anime/types";
import {
  aniListRef, fetchBrowseCatalog, fetchCachedAuthorCatalog, fetchCachedSearchCatalog, fetchCatalogMangaWithFallback,
} from "@/lib/catalog";
import { withDeadline } from "@/lib/deadline";
import type { Manga } from "@/lib/mangadex";
import { getChapterSource } from "@/lib/read";
import { stableCache } from "@/lib/stable-cache";
import type { ShareTarget } from "./target";

export type Art =
  | { kind: "poster"; cover: string; backdrop: string }
  | { kind: "portrait"; face: string; backdrop: string; play?: boolean }
  | { kind: "wide" | "play"; backdrop: string }
  | { kind: "panels" | "stack" | "cast" | "open"; images: string[] };

export type Card = {
  theme: "black" | "white" | "red";
  tag: string;
  title: string;
  sub: string;
  art: Art;
  /** Text for the link's title and description, outside the image. */
  heading: string;
  description: string;
};

const characterImages = stableCache(
  async (ref: string) => (await fetchAniListCharacters(ref)).flatMap((c) =>
    // AniList's "no picture yet" image is a default.jpg.
    c.imageUrl && !/\/default\.\w+$/.test(c.imageUrl) ? c.imageUrl : []).slice(0, 4),
  ["share-characters-v1"],
  { revalidate: 604800 },
);

/** Faces make a better card, but it can be drawn without them. */
async function faces(id: string): Promise<string[]> {
  try {
    const ref = await aniListRef(id);
    return ref ? await characterImages(ref) : [];
  } catch {
    return [];
  }
}

const present = (urls: (string | null | undefined)[]) => urls.filter((url): url is string => Boolean(url));
/** Repeats or adds images until a layout has all it needs. */
const fill = (images: string[], extra: string[], count: number) => {
  const pool = [...new Set([...images, ...extra])];
  return pool.length ? Array.from({ length: count }, (_, i) => pool[i % pool.length]) : [];
};
/** AniList's "large" cover is small for a card; the same file exists in a bigger size. */
const bigCover = (url?: string | null) => url?.replace(/(\/cover\/)(?:medium|small)\//, "$1large/") ?? null;

const byline = (manga: Manga) => {
  const names = [...new Set((manga.authors ?? []).filter((a) => !a.role || /story|art|creator/i.test(a.role)).map((a) => a.name))];
  if (names.length) return `By ${names.slice(0, 2).join(" & ")}`;
  return [manga.type ?? "Manga", manga.year].filter(Boolean).join(" · ");
};

/** "Frieren: Beyond Journey's End" reads best as a short title with a second line. */
function splitTitle(anime: Anime): { title: string; sub: string } {
  const [, title, sub] = /^(.{3,}?)(?:: | - | – )(.+)$/.exec(anime.title) ?? [];
  if (title && sub.length <= 44) return { title, sub };
  return { title: anime.title, sub: [formatLabel(anime.format), anime.seasonYear].filter(Boolean).join(" · ") || "Anime" };
}

async function mangaCard(target: Extract<ShareTarget, { id: string }>, withArt: boolean): Promise<Card | null> {
  const manga = await fetchCatalogMangaWithFallback(target.id);
  const cover = bigCover(manga.coverUrl);
  if (!cover) return null;
  const backdrop = manga.bannerUrl ?? cover;
  const about = truncate(manga.description, 160);
  const title = manga.title;
  const cast = withArt && target.kind !== "manga" ? await faces(target.id) : [];

  if (target.kind === "characters") {
    return {
      theme: "white", tag: title, title: "Characters", sub: "Meet the cast",
      art: { kind: "cast", images: fill(cast, present([cover, manga.bannerUrl]), 4) },
      heading: `${title} characters | Hana`, description: `Meet the characters of ${title}.`,
    };
  }
  if (target.kind === "reader") {
    return {
      theme: "red", tag: "Manga reader", title, sub: "Start reading",
      art: { kind: "open", images: fill(cast, [cover], 2) },
      heading: `Read ${title} | Hana`, description: about,
    };
  }
  if (target.kind === "chapter") {
    let { number } = target;
    let label = "";
    // Chapter names come from the chapter provider: ask only when drawing,
    // or when the link itself doesn't say which chapter it is.
    if (withArt || number === undefined) {
      const list = await withDeadline(getChapterSource(target.id), 6000, "share chapter").catch(() => null);
      const chapter = list?.chapters.find((c) => c.id === target.chapterId)
        ?? list?.chapters.find((c) => number !== undefined && c.number === number);
      number ??= chapter?.number ?? undefined;
      label = chapter?.title?.trim() ?? "";
    }
    const name = number !== undefined ? `Chapter ${number}` : label || "Read now";
    const generic = !label || label === name || /^(?:chapter|ch\.?)\s*[\d.]+$/i.test(label);
    return {
      theme: "black", tag: title, title: name, sub: generic ? byline(manga) : label,
      art: cast[0] ? { kind: "portrait", face: cast[0], backdrop } : { kind: "poster", cover, backdrop },
      heading: `${title}, ${name} | Hana`, description: `Read ${name} of ${title} on Hana. ${about}`.trim(),
    };
  }
  return {
    theme: "black", tag: manga.type ?? "Manga", title, sub: byline(manga),
    art: { kind: "poster", cover, backdrop }, heading: `${title} | Hana`, description: about,
  };
}

async function animeCard(target: Extract<ShareTarget, { id: string }>, withArt: boolean): Promise<Card | null> {
  const found = await fetchAnimeByKey(target.id);
  if (!found) return null;
  const anime = withArt ? await withBackdrop(found) : found;
  const cover = bigCover(anime.coverUrl);
  const backdrop = anime.bannerUrl ?? cover;
  if (!cover || !backdrop) return null;
  const { title, sub } = splitTitle(anime);
  const description = truncate(anime.description, 160);

  if (target.kind === "episode" && !isMovie(anime)) {
    const listed = withArt
      ? await withDeadline(getEpisodes(anime), 5000, "share episodes").catch(() => []) : [];
    const name = (listed.find((e) => e.number === target.number)?.title
      ?? anime.streamingEpisodes?.find((e) => e.episode === target.number)?.title ?? "")
      .replace(/^(?:episode|ep\.?)\s*\d+\s*[-:–.]?\s*/i, "").trim();
    const face = anime.characters?.find((c) => c.imageUrl && !/\/default\.\w+$/.test(c.imageUrl))?.imageUrl;
    return {
      theme: "black", tag: title, title: `Episode ${target.number}`, sub: name || sub,
      art: face ? { kind: "portrait", face, backdrop, play: true } : { kind: "play", backdrop },
      heading: `${watchTitle(anime, target.number)} | Hana`, description,
    };
  }
  if (target.kind === "watch" || target.kind === "episode") {
    return {
      theme: "black", tag: "Watch anime", title, sub, art: { kind: "play", backdrop },
      heading: `Watch ${anime.title} | Hana`, description,
    };
  }
  return {
    theme: "black", tag: anime.format === "MOVIE" ? "Anime film" : "Anime series", title, sub,
    art: { kind: "poster", cover, backdrop }, heading: `${anime.title} | Hana`, description,
  };
}

/**
 * What goes on a link's card, or null when nothing matches it. Throws when the
 * catalog can't be reached. `withArt: false` skips lookups only the image needs.
 */
export async function loadCard(target: ShareTarget, withArt = true): Promise<Card | null> {
  switch (target.kind) {
    case "fixed":
      return null;
    case "manga": case "characters": case "reader": case "chapter":
      return mangaCard(target, withArt);
    case "series": case "watch": case "episode":
      return animeCard(target, withArt);
    case "genre": {
      const { data } = await fetchBrowseCatalog({ sort: "popular", genres: target.genres });
      const images = fill(present(data.map((m) => m.bannerUrl)).slice(0, 3), present(data.map((m) => bigCover(m.coverUrl))).slice(0, 3), 3);
      const title = target.genres.join(" & ");
      return images.length ? {
        theme: "black", tag: "Manga collection", title, sub: "Browse by genre", art: { kind: "panels", images },
        heading: `${title} manga | Hana`, description: `Browse ${title} manga, manhwa and manhua on Hana.`,
      } : null;
    }
    case "results": {
      const top = (await fetchCachedSearchCatalog(target.query)).data.find((m) => m.coverUrl);
      const cover = bigCover(top?.coverUrl);
      return cover ? {
        theme: "black", tag: "Manga search", title: target.query, sub: "Search results",
        art: { kind: "poster", cover, backdrop: top?.bannerUrl ?? cover },
        heading: `${target.query} | Hana`, description: `Manga matching “${target.query}” on Hana.`,
      } : null;
    }
    case "author": {
      const pool = await fetchCachedAuthorCatalog(target.query);
      const covers = present(pool.data.map((m) => bigCover(m.coverUrl))).slice(0, 3);
      if (!covers.length || !pool.authorName) return null;
      // The last image lies on top, so it is the author's best-known title.
      return {
        theme: "red", tag: "Manga artist", title: pool.authorName, sub: "Manga by this author",
        art: { kind: "stack", images: fill(covers, [], 3).reverse() },
        heading: `${pool.authorName} | Hana`, description: `Manga by ${pool.authorName} on Hana.`,
      };
    }
    case "anime-genre": {
      const { data } = await browse(parseFilters({ genres: target.genres.join(",") }), 1);
      const pick = data.find((a) => a.bannerUrl);
      const title = target.genres.join(" & ");
      return pick?.bannerUrl ? {
        theme: "black", tag: "Anime collection", title, sub: "Browse by genre", art: { kind: "wide", backdrop: pick.bannerUrl },
        heading: `${title} Anime | Hana`, description: `Browse ${title} anime series and movies on Hana.`,
      } : null;
    }
    case "anime-results": {
      const top = (await searchAnime(target.query, 24)).data.find((a) => a.coverUrl);
      const cover = bigCover(top?.coverUrl);
      return cover ? {
        theme: "black", tag: "Anime search", title: target.query, sub: "Search results",
        art: top?.bannerUrl ? { kind: "wide", backdrop: top.bannerUrl } : { kind: "poster", cover, backdrop: cover },
        heading: `${target.query} | Hana`, description: `Anime matching “${target.query}” on Hana.`,
      } : null;
    }
  }
}
