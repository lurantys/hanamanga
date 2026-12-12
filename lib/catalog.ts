import { withDeadline } from "./deadline";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import {
  fetchMangaById,
  fetchMangaList,
  fetchSearch,
  MangaDexError,
  type Manga,
  type MangaListResult,
} from "./mangadex";
import {
  AniListError,
  fetchAniListById,
  fetchAniListByIds,
  fetchAniListList,
  searchAniList,
  searchAniListByAuthor,
} from "./anilist";
import {
  atsuPosterUrl,
  fetchAtsuManga,
  findAtsuCandidateByAniListId,
  findAtsuManga,
  listAtsuManga,
  searchAtsu,
  type AtsuCandidate,
} from "./atsu";
import { createClient } from "@/lib/supabase/server";
import { coverDisplayUrl } from "./cover-proxy";
import { RATING_VALUES, SORT_ORDER, tagIdFor } from "./genres";
import { parseMangaId, toMangaId } from "./source";
import { normalizeTitleKey, titleHits } from "./title";
import { type SortKey } from "./genres";

type AtsuLike = {
  id: string;
  title: string | null;
  englishTitle?: string | null;
  status?: string | null;
  year?: number | null;
  type?: string;
  medium?: string;
  poster?: string | null;
  otherNames?: string[];
  anilistId?: number | null;
  malId?: number | null;
  kitsuId?: number | null;
  apId?: string | null;
  mangaUpdatesId?: string | null;
  genres?: string[];
  rating?: number;
};

const ADULT_GENRES = new Set([
  "adult",
  "smut",
  "erotica",
  "ecchi",
  "hentai",
  "pornographic",
  "porn",
  "sexual",
  "nsfw",
  "mature",
  "lolicon",
  "shotacon",
  "guro",
]);

export function curatedAtsuGenres(genres: string[] | undefined): string[] {
  if (!genres?.length) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const genre of genres) {
    const normalized = genre.trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (ADULT_GENRES.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

function atsuTypeToMangaType(
  type: string | undefined,
  medium: string | undefined,
): Manga["type"] | undefined {
  const value = (type ?? medium ?? "").toLowerCase();
  if (value.includes("manhwa")) return "Manhwa";
  if (value.includes("manhua")) return "Manhua";
  if (value.includes("one-shot") || value.includes("oneshot")) return "One-shot";
  if (value.includes("novel")) return "Novel";
  if (value.includes("manga")) return "Manga";
  return undefined;
}

export function atsuToManga(atsu: AtsuLike): Manga {
  const links: Record<string, string> = {};
  if (atsu.anilistId) links.al = String(atsu.anilistId);
  if (atsu.malId) links.mal = String(atsu.malId);
  if (atsu.kitsuId) links.kt = String(atsu.kitsuId);
  if (atsu.apId) links.ap = atsu.apId;
  if (atsu.mangaUpdatesId) links.mu = atsu.mangaUpdatesId;

  const title = atsu.title ?? atsu.englishTitle ?? "Untitled";
  const altTitles = [atsu.englishTitle, ...(atsu.otherNames ?? [])].filter(
    (value): value is string =>
      typeof value === "string" && normalizeTitleKey(value) !== normalizeTitleKey(title),
  );

  return {
    id: toMangaId("atsu", atsu.id),
    title,
    altTitles: altTitles.length ? altTitles : undefined,
    coverUrl: atsuPosterUrl(atsu.poster ?? null),
    genres: curatedAtsuGenres(atsu.genres),
    rating: atsu.rating,
    status: atsu.status ?? undefined,
    year: atsu.year ?? undefined,
    availableLanguages: ["en"],
    links: Object.keys(links).length ? links : undefined,
    type: atsuTypeToMangaType(atsu.type, atsu.medium),
  };
}

const EMPTY_SEARCH: MangaListResult = { data: [], total: 0, offset: 0, limit: 24 };

export const CATALOG_PAGE_SIZE = 24;
export const SEARCH_POOL_SIZE = 60;

export type BrowseOptions = {
  sort: SortKey;
  genres: string[];
  status?: string;
  rating?: string;
  origin?: string;
  yearFrom?: number;
  yearTo?: number;
  minScore?: number;
  page?: number;
};

async function fetchIsekaiBrowse(options: BrowseOptions): Promise<MangaListResult> {
  const page = Math.max(1, options.page ?? 1);
  const includedTags = (options.genres ?? [])
    .map((name) => tagIdFor(name))
    .filter((id): id is string => Boolean(id));
  return fetchMangaList({
    limit: CATALOG_PAGE_SIZE,
    offset: (page - 1) * CATALOG_PAGE_SIZE,
    order: SORT_ORDER[options.sort] ?? SORT_ORDER.popular,
    includedTags,
    status: options.status ? [options.status] : undefined,
    contentRating: options.rating
      ? (RATING_VALUES[options.rating] ?? undefined)
      : undefined,
    year:
      options.yearFrom && options.yearFrom === options.yearTo
        ? options.yearFrom
        : undefined,
    withStats: true,
  });
}

const cachedBrowseCatalog = unstable_cache(
  async (options: BrowseOptions): Promise<MangaListResult> => {
    // AniList's Isekai tags include clear false positives (for example,
    // The Promised Neverland). MangaDex's dedicated Isekai tag is more
    // accurate, so keep every page for this filter on that catalog.
    if (options.genres.includes("Isekai")) return fetchIsekaiBrowse(options);
    const page = Math.max(1, options.page ?? 1);
    const offset = (page - 1) * CATALOG_PAGE_SIZE;
    // Browse is AniList-only. The previous MangaDex fallback poisoned the
    // Data Cache in prod (transient AniList 429 -> watermarked
    // uploads.mangadex.org covers cached for 300s, mixed al:/mangadex ids
    // across pages). Let callers handle AniList errors as "unavailable"
    // instead of caching a degraded dataset.
    return fetchAniListList({
      limit: CATALOG_PAGE_SIZE,
      offset,
      sort: options.sort,
      genres: options.genres,
      status: options.status,
      rating: options.rating,
      origin: options.origin,
      yearFrom: options.yearFrom,
      yearTo: options.yearTo,
      minScore: options.minScore,
    });
  },
  ["catalog-browse-v3"],
  { revalidate: 300, tags: ["catalog-browse"] },
);

/**
 * Uncached fallback when AniList is unreachable. MangaDex first (it honors
 * sort/genre/status/content-rating and pagination, so filtered browse keeps
 * working), Atsu second (chapter-carrying titles with clean posters, no
 * filter support). Covers are already proxied at normalize time, so the old
 * watermark-poisoning problem is gone — but results are still deliberately
 * NOT written to the Data Cache, so a transient AniList 429 never sticks a
 * degraded `mangadex:` page next to `al:` pages for 300s.
 *
 * Best-effort mapping: MangaDex has no origin (JP/KR/CN), score floor, or
 * year-range filter, so those are ignored on the fallback path rather than
 * failing the whole page.
 */
async function fetchBrowseFallback(options: BrowseOptions): Promise<MangaListResult> {
  const page = Math.max(1, options.page ?? 1);
  const offset = (page - 1) * CATALOG_PAGE_SIZE;
  try {
    const includedTags = (options.genres ?? [])
      .map((name) => tagIdFor(name))
      .filter((id): id is string => Boolean(id));
    return await fetchMangaList({
      limit: CATALOG_PAGE_SIZE,
      offset,
      order: SORT_ORDER[options.sort] ?? SORT_ORDER.popular,
      includedTags: includedTags.length ? includedTags : undefined,
      status: options.status ? [options.status] : undefined,
      contentRating: options.rating
        ? (RATING_VALUES[options.rating] ?? undefined)
        : undefined,
      year:
        options.yearFrom && options.yearFrom === options.yearTo
          ? options.yearFrom
          : undefined,
      withStats: true,
    });
  } catch {
    // MangaDex down too — Atsu has no pagination/filter support, so it only
    // serves page 1; deeper pages end the infinite scroll gracefully.
    if (page > 1) return { data: [], total: 0, offset, limit: CATALOG_PAGE_SIZE };
    const candidates = await listAtsuManga({ limit: CATALOG_PAGE_SIZE });
    const data = candidates.map(atsuToManga);
    return { data, total: data.length, offset: 0, limit: CATALOG_PAGE_SIZE };
  }
}

async function fetchBrowseUncached(options: BrowseOptions): Promise<MangaListResult> {
  if (options.genres.includes("Isekai")) return fetchIsekaiBrowse(options);
  const page = Math.max(1, options.page ?? 1);
  const offset = (page - 1) * CATALOG_PAGE_SIZE;
  try {
    return await fetchAniListList({
      limit: CATALOG_PAGE_SIZE,
      offset,
      sort: options.sort,
      genres: options.genres,
      status: options.status,
      rating: options.rating,
      origin: options.origin,
      yearFrom: options.yearFrom,
      yearTo: options.yearTo,
      minScore: options.minScore,
    });
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    return fetchBrowseFallback({ ...options, page });
  }
}

// Deep browse pages are crawler territory (page=1..N enumerations) and
// almost never re-hit. Persisting each one to the Data Cache burns
// ISR-write quota for zero benefit, so pages past this cut fetch fresh.
const BROWSE_CACHED_PAGES = 25;

export async function fetchBrowseCatalog(options: BrowseOptions): Promise<MangaListResult> {
  // Sort genres so equivalent filter sets share one cache key regardless
  // of the order query params arrived in.
  const normalized: BrowseOptions = {
    ...options,
    genres: [...options.genres].sort(),
    page: Math.max(1, options.page ?? 1),
  };
  try {
    if ((normalized.page ?? 1) > BROWSE_CACHED_PAGES) {
      return await fetchBrowseUncached(normalized);
    }
    return await cachedBrowseCatalog(normalized);
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    return fetchBrowseFallback(normalized);
  }
}

const cachedSearchCatalog = unstable_cache(
  (query: string) => searchCatalog(query, SEARCH_POOL_SIZE),
  ["catalog-search-v3"],
  { revalidate: 300 },
);

const cachedAuthorCatalog = unstable_cache(
  (author: string) => searchCatalogByAuthor(author, SEARCH_POOL_SIZE),
  ["catalog-author-search-v3"],
  { revalidate: 300 },
);

// Search keys are raw user input with unbounded cardinality ("fire force",
// "Fire Force ", "FIRE  FORCE", ...). Normalize so cosmetic variants share
// one Data Cache entry, and skip the cache entirely for <2-char stubs —
// live-as-you-type keystrokes would otherwise write an entry per prefix.
function normalizeSearchKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 100);
}

export function fetchCachedSearchCatalog(query: string): Promise<MangaListResult> {
  const key = normalizeSearchKey(query);
  if (key.length < 2) return searchCatalog(query, SEARCH_POOL_SIZE);
  return cachedSearchCatalog(key);
}

export function fetchCachedAuthorCatalog(author: string): Promise<AuthorSearchResult> {
  const key = normalizeSearchKey(author);
  if (key.length < 2) return searchCatalogByAuthor(author, SEARCH_POOL_SIZE);
  return cachedAuthorCatalog(key);
}

export function isNotFoundError(error: unknown): boolean {
  return (
    (error instanceof MangaDexError || error instanceof AniListError) &&
    error.status === 404
  );
}

export async function searchCatalog(
  query: string,
  limit = 24,
): Promise<MangaListResult> {
  const [al, atsu] = await Promise.all([
    searchAniList(query, limit)
      .catch(() => fetchSearch(query, limit).catch(() => EMPTY_SEARCH)),
    searchAtsu(query, 12).catch(() => [] as AtsuCandidate[]),
  ]);

  const data = mergeSearchResults(al.data, atsu, query);

  await enrichAtsuBatch(data);

  return { data, total: data.length, offset: 0, limit };
}

/** Keep one card per work, preferring the source with the most chapters. */
export function mergeSearchResults(
  anilist: Manga[],
  candidates: AtsuCandidate[],
  query?: string,
  matchedOnly = false,
): Manga[] {
  const rows: { manga: Manga; chapterCount: number; keys: Set<string>; fromAniList: boolean }[] = [];
  const keyFor = (title: string | null | undefined) =>
    title ? normalizeTitleKey(title) : "";
  const queryKey = keyFor(query);
  const matchScore = (manga: Manga) => {
    if (!queryKey) return 0;
    const title = keyFor(manga.title);
    if (title === queryKey) return 4;
    if (title.startsWith(`${queryKey} `)) return 3;
    if ((manga.altTitles ?? []).some((alt) => keyFor(alt) === queryKey)) return 2;
    return title.includes(queryKey) ? 1 : 0;
  };

  for (const manga of anilist) {
    const key = keyFor(manga.title);
    if (rows.some((row) =>
      (manga.links?.al && row.manga.links?.al === manga.links.al) ||
      (key && row.keys.has(key))
    )) continue;
    rows.push({ manga, chapterCount: 0, keys: new Set(key ? [key] : []), fromAniList: true });
  }

  for (const candidate of candidates) {
    if (query && !titleHits(query, [
      candidate.title,
      candidate.englishTitle,
      ...(candidate.otherNames ?? []),
    ])) continue;

    // A primary/English title or a provider ID can establish identity.
    // Other names are useful for search, but can name a different edition
    // (the colored HxH record lists the base work among its aliases).
    const keys = new Set([keyFor(candidate.title), keyFor(candidate.englishTitle)].filter(Boolean));
    const aliases = new Set((candidate.otherNames ?? []).map(keyFor).filter(Boolean));
    const candidateTitle = keyFor(candidate.title);
    const index = rows.findIndex((row) =>
      (candidate.anilistId && row.manga.links?.al === String(candidate.anilistId)) ||
      (candidate.malId && row.manga.links?.mal === String(candidate.malId)) ||
      [...keys].some((key) => row.keys.has(key) ||
        (row.fromAniList && (row.manga.altTitles ?? []).some((alt) => keyFor(alt) === key))) ||
      (row.fromAniList &&
        !candidateTitle.startsWith(`${keyFor(row.manga.title)} `) &&
        [row.manga.title, ...(row.manga.altTitles ?? [])].some((title) => aliases.has(keyFor(title))))
    );
    if (matchedOnly && index < 0) continue;

    const count = Math.max(0, candidate.chapterCount ?? 0);
    const manga = atsuToManga(candidate);
    if (index < 0) {
      rows.push({ manga, chapterCount: count, keys, fromAniList: false });
    } else {
      const row = rows[index];
      if (count > row.chapterCount) {
        // Keep AniList's display metadata while routing to the richer reader.
        row.manga = {
          ...manga,
          ...row.manga,
          id: manga.id,
          links: { ...manga.links, ...row.manga.links },
          altTitles: [...new Set([...(row.manga.altTitles ?? []), ...(manga.altTitles ?? [])])],
        };
        row.chapterCount = count;
      }
      for (const key of keys) row.keys.add(key);
    }
  }

  if (queryKey) {
    rows.sort((a, b) =>
      matchScore(b.manga) - matchScore(a.manga) ||
      b.chapterCount - a.chapterCount
    );
  }
  return rows.map((row) => row.manga);
}

/**
 * Batch-enrich Atsu-only entries that have an AniList link but lack
 * AniList metadata (rating, banner, description). Silently skips entries
 * that already have a rating, and entries without an AniList link.
 */
async function enrichAtsuBatch(data: Manga[]): Promise<void> {
  const alIds = data
    .filter((m) => m.rating == null && m.links?.al)
    .map((m) => m.links!.al!);
  if (!alIds.length) return;
  const alMetas = await fetchAniListByIds(alIds).catch(() => []);
  const metaByAl = Object.fromEntries(
    alMetas.map((m) => [m.links?.al, m]),
  );
  for (let i = 0; i < data.length; i++) {
    const alId = data[i].links?.al;
    if (!alId) continue;
    const meta = metaByAl[alId];
    if (!meta) continue;
    data[i] = {
      ...data[i],
      rating: data[i].rating ?? meta.rating,
      bannerUrl: data[i].bannerUrl ?? meta.bannerUrl,
      description: data[i].description ?? meta.description,
    };
  }
}

export type AuthorSearchResult = MangaListResult & {
  /** Canonical staff name AniList matched, when it found one. */
  authorName?: string;
  /** Profile image from AniList, when available. */
  authorImageUrl?: string | null;
};

/**
 * Author search. Backed entirely by AniList (staff lookup + staffMedia), so
 * errors propagate — callers treat them as "AniList is down" and fall back
 * to plain title search. Atsumaru hits are appended when their linked
 * AniList id or title matches an AniList result, so readers land on
 * chapter-carrying records where possible.
 */
export async function searchCatalogByAuthor(
  author: string,
  limit = 60,
): Promise<AuthorSearchResult> {
  const al = await searchAniListByAuthor(author, limit);
  const atsu = await searchAtsu(author, 24).catch(() => [] as AtsuCandidate[]);

  const data = mergeSearchResults(al.data, atsu, undefined, true);

  await enrichAtsuBatch(data);

  return { data, total: data.length, offset: 0, limit, authorName: al.authorName, authorImageUrl: al.authorImageUrl };
}

/**
 * MangaDex records carry no banner and serve watermarked covers. When the
 * record links to an AniList entry we fetch it and overlay its banner, cover
 * and description. This runs at the catalog data layer so every consumer —
 * detail pages, the home hero, library and continue-reading — gets the clean
 * media, not just the detail page. Skips manga that already have a banner and
 * falls back silently when AniList is unreachable.
 */
export async function enhanceWithAniList(manga: Manga): Promise<Manga> {
  if (manga.bannerUrl || !manga.links?.al) return manga;
  try {
    const al = await fetchAniListById(manga.links.al);
    return {
      ...manga,
      bannerUrl: al.bannerUrl ?? manga.bannerUrl,
      coverUrl: al.coverUrl ?? manga.coverUrl,
      description: al.description ?? manga.description,
      rating: al.rating ?? manga.rating,
      authors: al.authors ?? manga.authors,
    };
  } catch {
    return manga;
  }
}

async function fetchCatalogMangaUncached(id: string, withStats: boolean): Promise<Manga> {
  const { source, ref } = parseMangaId(id);
  let manga: Manga;
  if (source === "atsu") {
    manga = atsuToManga(await fetchAtsuManga(ref));
  } else if (source === "al") {
    manga = await fetchAniListById(ref);
  } else {
    manga = await fetchMangaById(ref, { withStats });
    const cleanCover = await resolveCleanCover(manga);
    if (cleanCover) manga.coverUrl = cleanCover;
  }
  return enhanceWithAniList(manga);
}

const cachedCatalogManga = unstable_cache(
  fetchCatalogMangaUncached,
  ["catalog-manga-v2"],
  { revalidate: 1800 },
);

// A preview should not inherit the live catalog's 30-minute revalidation.
// Cache only its small public metadata; reading-list cookies never enter it.
export const fetchCatalogMangaForPreview = unstable_cache(
  async (id: string) => {
    const manga = await fetchCatalogMangaUncached(id, false);
    return {
      title: manga.title,
      description: manga.description,
      genres: manga.genres,
      status: manga.status,
      coverUrl: manga.coverUrl,
    };
  },
  ["catalog-preview-v1"],
  { revalidate: 604800 },
);

/**
 * Last-known-good copies of catalog manga. When an upstream provider goes
 * down past the revalidate window (unstable_cache throws on failed
 * regeneration), these keep pages working for everyone — guests included.
 */
const STALE_MANGA_LIMIT = 1000;
const staleMangaStore = new Map<string, { value: Manga; storedAt: number }>();

function rememberManga(id: string, manga: Manga): void {
  if (staleMangaStore.size >= STALE_MANGA_LIMIT && !staleMangaStore.has(id)) {
    const oldest = staleMangaStore.keys().next().value;
    if (oldest !== undefined) staleMangaStore.delete(oldest);
  }
  staleMangaStore.delete(id);
  staleMangaStore.set(id, { value: manga, storedAt: Date.now() });
}

/**
 * Heal legacy upstream MangaDex covers to the same-origin proxy (idempotent).
 * Fresh MangaDex rows are already proxied at normalize time; stored library
 * snapshots and older Data Cache entries still carry raw
 * uploads.mangadex.org URLs, which hotlink-protect in the browser.
 */
function withHealedCover(manga: Manga): Manga {
  const healed = coverDisplayUrl(manga.coverUrl);
  if (healed === manga.coverUrl || healed === null) return manga;
  return { ...manga, coverUrl: healed };
}

async function catalogMangaResilient(
  id: string,
  withStats: boolean,
): Promise<Manga> {
  try {
    const manga = withHealedCover(await cachedCatalogManga(id, withStats));
    rememberManga(id, manga);
    return manga;
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    const stale = staleMangaStore.get(id)?.value;
    if (stale) return withHealedCover(stale);
    throw error;
  }
}

/**
 * Direct uploads.mangadex.org hotlinks with our origin as Referer render
 * MangaDex's anti-hotlink placeholder, so covers are loaded with
 * `referrerPolicy="no-referrer"` (no Referer bypasses the check — see
 * `lib/cover-proxy.ts`). When an Atsumaru record matches the same title
 * we additionally swap in its poster, which is higher-resolution than the
 * 256px MangaDex thumbnail.
 */
async function resolveCleanCover(manga: Manga): Promise<string | null> {
  try {
    const match = await findAtsuManga({ title: manga.title, links: manga.links });
    return match ? atsuPosterUrl(match.manga.poster ?? null) : null;
  } catch {
    return null;
  }
}

// React compares cache arguments by identity. Normalize options to primitives
// so metadata, chapter lookup and page rendering share the same request.
const getCatalogManga = cache((id: string, withStats: boolean) =>
  catalogMangaResilient(id, withStats),
);
export function fetchCatalogManga(
  id: string,
  options: { withStats?: boolean } = {},
): Promise<Manga> {
  return getCatalogManga(id, options.withStats ?? false);
}

/**
 * Stored copy of a manga from the user's library. Serves as the fallback
 * metadata source when the upstream provider (e.g. AniList) is unreachable,
 * so library entries keep working without re-resolving anything.
 */
export async function fetchStoredManga(id: string): Promise<Manga | null> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return null;
    const { data: rows } = await supabase
      .from("hana_library")
      .select("manga_id, manga")
      .eq("user_id", data.user.id)
      .eq("manga_id", id)
      .limit(1);
    const row = (
      rows as { manga_id: string; manga: Manga | null }[] | null
    )?.[0];
    const manga = row?.manga;
    if (!manga || typeof manga !== "object" || !manga.title) return null;
    const normalized =
      manga.id === row.manga_id ? manga : { ...manga, id: row.manga_id };
    return withHealedCover(normalized);
  } catch {
    return null;
  }
}

const PRIMARY_CATALOG_DEADLINE_MS = 8_000;

export async function fetchCatalogMangaWithFallback(
  id: string,
  options: { withStats?: boolean } = {},
): Promise<Manga> {
  try {
    // Bounded so a slow or rate-limited AniList falls through to the stored
    // and Atsumaru copies below instead of eating the whole page deadline.
    return await withDeadline(
      fetchCatalogManga(id, options),
      PRIMARY_CATALOG_DEADLINE_MS,
      "catalog primary",
    );
  } catch (error) {
    if (isNotFoundError(error)) throw error;
    const stored = await fetchStoredManga(id);
    if (stored) {
      const healed = withHealedCover(stored);
      rememberManga(id, healed);
      return healed;
    }
    // No library copy: resolve `al:<id>` via Atsumaru's link index so
    // guests aren't stranded when AniList is down.
    const { source, ref } = parseMangaId(id);
    if (source === "al") {
      try {
        const candidate = await findAtsuCandidateByAniListId(ref);
        if (candidate) {
          // Keep the original `al:` id — the atsu id would break reader
          // and library URLs.
          const manga = { ...atsuToManga(candidate), id };
          rememberManga(id, manga);
          return manga;
        }
      } catch {
        // Atsumaru unreachable too — rethrow the original error below.
      }
    }
    throw error;
  }
}

const cachedAtsuRow = unstable_cache(
  async (type: string, limit: number): Promise<Manga[]> => {
    const candidates = await listAtsuManga({ type, limit });
    return candidates.map(atsuToManga);
  },
  ["catalog-atsu-row"],
  { revalidate: 300 },
);

export function getAtsuRow(type: string, limit = 18): Promise<Manga[]> {
  return cachedAtsuRow(type, limit);
}
