import { sameTitle } from "./title";
import { TtlCache } from "./ttl-cache";

const ATSU_API = "https://atsu.moe";
export const ATSU_CDN = "https://cdn.atsu.moe";

export type AtsuCandidate = {
  id: string;
  title: string | null;
  englishTitle: string | null;
  chapterCount: number | null;
  anilistId?: number | null;
  malId?: number | null;
  type?: string;
  medium?: string;
  status?: string;
  year?: number | null;
  poster?: string | null;
  otherNames?: string[];
  genres?: string[];
  rating?: number;
};

export type AtsuChapter = {
  id: string;
  scanlationMangaId: string;
  title: string | null;
  number: number | null;
  createdAt: number;
  index: number;
  pageCount: number;
};

export type AtsuScanlator = { id: string; name: string };

export type AtsuManga = {
  id: string;
  title: string;
  englishTitle: string | null;
  anilistId?: number | null;
  malId?: number | null;
  kitsuId?: number | null;
  apId?: string | null;
  mangaUpdatesId?: string | null;
  status?: string | null;
  medium?: string;
  type?: string;
  poster?: string | null;
  scanlators: AtsuScanlator[];
  chapters: AtsuChapter[];
  totalChapterCount?: number | null;
  genres: string[];
  tags: string[];
  rating?: number;
  isAdult?: boolean;
};

export type AtsuPage = {
  id: string;
  image: string;
  number: number;
  width: number;
  height: number;
};

export type AtsuChapterRead = {
  id: string;
  title: string | null;
  scanlationMangaId: string;
  pages: AtsuPage[];
};

export type AtsuMatch = {
  manga: AtsuManga;
  matchedByLink: boolean;
};

type LinkMap = Record<string, string> | undefined;

const ATSU_CACHE_TTL = 60_000;
const atsuCacheStore = new TtlCache<{ expires: number; promise: Promise<unknown> }>(500);

const ATSU_USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Hana/1.0";

// Atsu shuffles a chapter's page order unless the API request carries the
// fetch metadata its own site sends (found 2026-12-01: without
// Sec-Fetch-Site: same-origin, page 0 came back as file 14, page 1 as 7, ...).
const ATSU_API_HEADERS = {
  "User-Agent": ATSU_USER_AGENT,
  Accept: "application/json, text/plain, */*",
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Dest": "empty",
};

type AtsuFetchInit = { method?: string; headers?: Record<string, string>; signal?: AbortSignal };

declare global {
  // Set by instrumentation.ts when HANA_ATSU_PROXY is configured.
  var __hanaAtsuFetch: ((url: string, init?: AtsuFetchInit) => Promise<Response>) | undefined;
}

/** Fetch from Atsu, through the WARP proxy when the server configured one. */
export function atsuUpstreamFetch(url: string, init: AtsuFetchInit = {}): Promise<Response> {
  const proxied = globalThis.__hanaAtsuFetch;
  return proxied ? proxied(url, init) : fetch(url, { ...init, cache: "no-store" });
}

type AtsuParams = Record<string, string | number | boolean | undefined>;

function atsuUrl(path: string, params: AtsuParams): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    usp.set(key, String(value));
  }
  return `${ATSU_API}${path}?${usp.toString()}`;
}

/**
 * Atsu 403s datacenter networks (Cloudflare Workers, Oracle, AWS; 2026-11-29)
 * but allows Cloudflare WARP, so production sets HANA_ATSU=1 together with
 * HANA_ATSU_PROXY (WARP proxy mode). Off by default elsewhere; callers already
 * treat Atsu errors as "use the next provider".
 */
export const ATSU_ENABLED = process.env.HANA_ATSU === "1";

export class AtsuDisabledError extends Error {
  constructor() {
    super("Atsumaru is disabled on this deployment");
  }
}

async function atsuFetch<T>(path: string, params: AtsuParams = {}): Promise<T> {
  if (!ATSU_ENABLED) throw new AtsuDisabledError();
  const url = atsuUrl(path, params);
  const cached = atsuCacheStore.get(url);
  if (cached && cached.expires > Date.now()) {
    return cached.promise as Promise<T>;
  }
  const promise = (async () => {
    const res = await atsuUpstreamFetch(url, {
      headers: ATSU_API_HEADERS,
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      throw new Error(`Atsumaru request failed: ${res.status} ${res.statusText}`);
    }
    return (await res.json()) as T;
  })();
  atsuCacheStore.set(url, { expires: Date.now() + ATSU_CACHE_TTL, promise });
  try {
    return (await promise) as T;
  } catch (error) {
    atsuCacheStore.delete(url);
    throw error;
  }
}

function atsuCandidateFromDocument(
  doc: Record<string, unknown>,
): AtsuCandidate {
  return {
    id: String(doc.id),
    title: (doc.title as string) ?? null,
    englishTitle: (doc.englishTitle as string) ?? null,
    chapterCount: (doc.chapterCount as number) ?? null,
    anilistId: typeof doc.anilistId === "number" ? doc.anilistId : null,
    malId: typeof doc.malId === "number" ? doc.malId : null,
    type: (doc.type as string) ?? undefined,
    medium: (doc.medium as string) ?? undefined,
    status: (doc.status as string) ?? undefined,
    year: (doc.year as number) ?? null,
    poster:
      (typeof doc.posterMedium === "string" ? doc.posterMedium : null) ??
      (typeof doc.poster === "string" ? doc.poster : null),
    otherNames: Array.isArray(doc.otherNames)
      ? (doc.otherNames as string[])
      : undefined,
    genres: Array.isArray(doc.tags)
      ? (doc.tags as string[]).filter(
          (tag): tag is string => typeof tag === "string" && tag.trim() !== "",
        )
      : undefined,
    rating: typeof doc.mbRating === "number" ? (doc.mbRating as number) : undefined,
  };
}

export async function searchAtsu(
  title: string,
  limit = 8,
): Promise<AtsuCandidate[]> {
  const json = await atsuFetch<{ hits?: { document: Record<string, unknown> }[] }>(
    "/collections/manga/documents/search",
    {
      q: title,
      query_by: "title,englishTitle,otherNames,authors,acronyms",
      prefix: "true",
      num_typos: 1,
      per_page: limit,
      page: 1,
      // Hana has no text-novel reader: never surface novels anywhere.
      filter_by: "hidden:!=true && medium:!=Novel",
    },
  );

  return (json.hits ?? []).map((hit) =>
    atsuCandidateFromDocument(hit.document),
  );
}

/**
 * Look up an Atsumaru record by its AniList ID directly. Used to resolve
 * `al:<id>` URLs when AniList itself is unreachable, so guests keep access
 * to metadata and chapters from other providers.
 */
export async function findAtsuCandidateByAniListId(
  anilistId: string,
): Promise<AtsuCandidate | null> {
  const json = await atsuFetch<{ hits?: { document: Record<string, unknown> }[] }>(
    "/collections/manga/documents/search",
    {
      q: "*",
      query_by: "title",
      filter_by: `hidden:!=true && anilistId:=${anilistId} && medium:!=Novel`,
      per_page: 1,
      page: 1,
    },
  );
  const doc = json.hits?.[0]?.document;
  return doc ? atsuCandidateFromDocument(doc) : null;
}

export async function listAtsuManga(opts: {
  type?: string;
  limit?: number;
  sort?: string;
} = {}): Promise<AtsuCandidate[]> {
  const filters = [
    "hidden:!=true",
    "medium:!=Novel",
    ...(opts.type ? [`type:${opts.type}`] : []),
  ];
  const json = await atsuFetch<{ hits?: { document: Record<string, unknown> }[] }>(
    "/collections/manga/documents/search",
    {
      q: "*",
      query_by: "title",
      per_page: opts.limit ?? 18,
      page: 1,
      filter_by: filters.join(" && "),
      sort_by: opts.sort ?? "chapterCount:desc",
    },
  );
  return (json.hits ?? []).map((hit) =>
    atsuCandidateFromDocument(hit.document),
  );
}

type MangaPageJson = {
  mangaPage: {
    id: string;
    title: string;
    englishTitle?: string | null;
    anilistId?: number | null;
    malId?: number | null;
    kitsuId?: number | null;
    apId?: string | null;
    mangaUpdatesId?: string | null;
    status?: string | null;
    medium?: string;
    type?: string;
    poster?: { image?: string; largeImage?: string } | null;
    scanlators?: { id: string; name: string }[];
    chapters?: {
      id: string;
      scanlationMangaId: string;
      title: string | null;
      number: number | null;
      createdAt: number;
      index: number;
      pageCount: number;
    }[];
    totalChapterCount?: number | null;
    genres?: { id: string; name: string; weight?: string }[];
    tags?: { id: string; name: string; namePath?: string; weight?: string }[];
    avgRating?: number | null;
    isAdult?: boolean;
  } | null;
};

function normalizeAtsuManga(m: MangaPageJson["mangaPage"]): AtsuManga {
  if (!m) throw new Error("Manga not found on Atsumaru");
  return {
    id: m.id,
    title: m.title ?? "",
    englishTitle: m.englishTitle ?? null,
    anilistId: m.anilistId ?? null,
    malId: m.malId ?? null,
    kitsuId: m.kitsuId ?? null,
    apId: m.apId ?? null,
    mangaUpdatesId: m.mangaUpdatesId ?? null,
    status: m.status ?? null,
    medium: m.medium,
    type: m.type,
    poster: m.poster?.largeImage ?? m.poster?.image ?? null,
    scanlators: m.scanlators ?? [],
    chapters: m.chapters ?? [],
    totalChapterCount: m.totalChapterCount ?? null,
    genres: (m.genres ?? [])
      .map((genre) => genre.name)
      .filter((name): name is string => Boolean(name?.trim())),
    tags: (m.tags ?? [])
      .map((tag) => tag.name)
      .filter((name): name is string => Boolean(name?.trim())),
    rating: typeof m.avgRating === "number" ? m.avgRating : undefined,
    isAdult: m.isAdult ?? false,
  };
}

export function atsuPosterUrl(poster: string | null): string | null {
  if (!poster) return null;
  if (poster.startsWith("http")) {
    // Absolute upstream URL — proxy only cdn.atsu.moe paths (browsers get
    // 403'd loading those directly); anything else passes through.
    try {
      const parsed = new URL(poster);
      if (
        parsed.hostname === "cdn.atsu.moe" &&
        /^\/(static\/)?(pages|posters)\//.test(parsed.pathname)
      ) {
        const cdnPath = parsed.pathname.startsWith("/static/")
          ? parsed.pathname
          : `/static/${parsed.pathname.replace(/^\//, "")}`;
        return atsuProxiedUrl(cdnPath);
      }
    } catch {
      return poster;
    }
    return poster;
  }
  const cdnPath = poster.startsWith("/") ? poster : `/static/${poster}`;
  return atsuProxiedUrl(cdnPath);
}

export async function fetchAtsuManga(id: string): Promise<AtsuManga> {
  const json = await atsuFetch<MangaPageJson>("/api/manga/page", { id });
  return normalizeAtsuManga(json.mangaPage);
}

export async function fetchAtsuChapters(mangaId: string): Promise<AtsuChapter[]> {
  const json = await atsuFetch<{ chapters?: AtsuChapter[] }>(
    "/api/manga/allChapters",
    { mangaId },
  );
  return (json.chapters ?? []).map((chapter) => ({
    id: chapter.id,
    scanlationMangaId: chapter.scanlationMangaId,
    title: chapter.title ?? null,
    number: chapter.number ?? null,
    createdAt: chapter.createdAt,
    index: chapter.index,
    pageCount: chapter.pageCount,
  }));
}

type ReadChapterJson = {
  readChapter: {
    id: string;
    title: string | null;
    scanlationMangaId: string;
    pages?: { id: string; image: string; number: number; width: number; height: number }[];
  } | null;
};

/** Atsu swaps a chapter for one promo page when an IP hits its chapter limit. */
function isPromoChapter(json: ReadChapterJson): boolean {
  const pages = json.readChapter?.pages ?? [];
  return pages.length === 1 && pages[0].image.startsWith("/static/promo/");
}

export async function fetchAtsuChapter(
  mangaId: string,
  chapterId: string,
): Promise<AtsuChapterRead> {
  let json = await atsuFetch<ReadChapterJson>("/api/read/chapter", { mangaId, chapterId });
  if (isPromoChapter(json)) {
    // Same reset the Mihon (Keiyoushi) extension uses, then one fresh fetch.
    await atsuUpstreamFetch(`${ATSU_API}/api/android/download`, {
      method: "HEAD",
      headers: ATSU_API_HEADERS,
      signal: AbortSignal.timeout(5_000),
    }).catch(() => {});
    atsuCacheStore.delete(atsuUrl("/api/read/chapter", { mangaId, chapterId }));
    json = await atsuFetch<ReadChapterJson>("/api/read/chapter", { mangaId, chapterId });
    if (isPromoChapter(json)) {
      atsuCacheStore.delete(atsuUrl("/api/read/chapter", { mangaId, chapterId }));
      // Throwing lets the reader fall back to another provider.
      throw new Error("Atsumaru chapter limit reached");
    }
  }
  return normalizeReadChapter(json);
}

function normalizeReadChapter(json: ReadChapterJson): AtsuChapterRead {
  const readChapter = json.readChapter;
  if (!readChapter) throw new Error("Chapter not found on Atsumaru");

  return {
    id: readChapter.id,
    title: readChapter.title ?? null,
    scanlationMangaId: readChapter.scanlationMangaId ?? "",
    pages: (readChapter.pages ?? []).map((page) => ({
      id: page.id,
      image: page.image,
      number: page.number,
      width: page.width,
      height: page.height,
    })),
  };
}

// cdn.atsu.moe sends `Cross-Origin-Resource-Policy: same-site`, so browsers
// refuse to embed its images on other sites (ERR_BLOCKED_BY_ORB), and it 403s
// Cloudflare Worker egress. The same-origin route fetches it server-side like a
// native client (as the Mihon/Keiyoushi extension does). To add an edge cache,
// set NEXT_PUBLIC_ATSU_IMAGE_PROXY_URL to the Worker, whose IMAGE_ORIGIN must
// point back at this host's /api/atsu-image.
const ATSU_IMAGE_PROXY =
  process.env.NEXT_PUBLIC_ATSU_IMAGE_PROXY_URL?.replace(/\/+$/, "") ||
  "/api/atsu-image";

/** Same-origin proxy path for an immutable cdn.atsu.moe file. */
function atsuProxiedUrl(cdnPath: string): string {
  if (ATSU_IMAGE_PROXY.startsWith("/") && cdnPath.startsWith("/static/")) {
    // Path form (`/api/atsu-image/static/.../0.webp`): ending in the file's
    // extension lets Cloudflare cache it at the edge; `?u=` never caches.
    const encoded = cdnPath.split("/").map(encodeURIComponent).join("/");
    return `${ATSU_IMAGE_PROXY}${encoded}`;
  }
  const separator = ATSU_IMAGE_PROXY.startsWith("/") ? "" : "/";
  return `${ATSU_IMAGE_PROXY}${separator}?u=${encodeURIComponent(cdnPath)}`;
}

export function atsuPageUrl(page: { image: string }): string {
  return atsuProxiedUrl(page.image);
}

export function atsuChapterLabel(chapter: Pick<AtsuChapter, "title" | "number">): string {
  if (chapter.title?.trim()) return chapter.title.trim();
  if (chapter.number !== null && chapter.number !== undefined) {
    return `Chapter ${chapter.number}`;
  }
  return "Chapter";
}

function expectedLinks(links: LinkMap): Record<string, string> {
  const expected: Record<string, string> = {};
  if (links?.al) expected.anilistId = links.al;
  if (links?.mal) expected.malId = links.mal;
  if (links?.kt) expected.kitsuId = links.kt;
  if (links?.ap) expected.apId = links.ap;
  if (links?.mu) expected.mangaUpdatesId = links.mu;
  return expected;
}

/**
 * Find the Atsumaru (atsu.moe) record for a MangaDex title.
 *
 * atsu.moe links its catalog to the same external sources MangaDex exposes in
 * `links` (AniList, MyAnimeList, Kitsu, Anime-Planet, MangaUpdates), so we
 * search by title, then confirm candidates by comparing those external IDs.
 * When MangaDex carries no external links, we require a strong title match to
 * avoid surfacing an unrelated Atsumaru title.
 */
export async function findAtsuManga(opts: {
  title: string;
  links?: LinkMap;
}): Promise<AtsuMatch | null> {
  const candidates = await searchAtsu(opts.title, 5);
  if (!candidates.length) return null;

  const expected = expectedLinks(opts.links);
  const hasLinks = Object.keys(expected).length > 0;
  const checkOrder = candidates.slice(0, 3);

  const resolved = await Promise.all(
    checkOrder.map(async (candidate) => {
      try {
        return { candidate, manga: await fetchAtsuManga(candidate.id) };
      } catch {
        return null;
      }
    }),
  );

  for (const entry of resolved) {
    if (!entry) continue;
    const { candidate, manga } = entry;
    // Text novels have no image chapters — never match them.
    if ((manga.medium ?? "").toLowerCase() === "novel") continue;
    if (hasLinks) {
      const matched = Object.entries(expected).some(([field, value]) => {
        const actual = (manga as unknown as Record<string, unknown>)[field];
        return (
          actual !== null &&
          actual !== undefined &&
          String(actual) === String(value)
        );
      });
      if (matched) return { manga, matchedByLink: true };
    } else if (sameTitle([opts.title], [candidate.title, candidate.englishTitle])) {
      return { manga, matchedByLink: false };
    }
  }

  // Conflicting catalog IDs must not be overridden by a similar title.
  if (hasLinks || !sameTitle([opts.title], [candidates[0].title, candidates[0].englishTitle])) return null;
  try {
    const manga = await fetchAtsuManga(candidates[0].id);
    if ((manga.medium ?? "").toLowerCase() === "novel") return null;
    return { manga, matchedByLink: false };
  } catch {
    return null;
  }
}

/** Choose the scanlation group with the most translated chapters. */
export function primaryScanlator(
  scanlators: AtsuScanlator[],
  chapters: AtsuChapter[],
): { id: string; name: string } | null {
  const counts = new Map<string, number>();
  for (const chapter of chapters) {
    counts.set(
      chapter.scanlationMangaId,
      (counts.get(chapter.scanlationMangaId) ?? 0) + 1,
    );
  }
  let best: { id: string; name: string } | null = null;
  let bestCount = -1;
  for (const scanlator of scanlators) {
    const count = counts.get(scanlator.id) ?? 0;
    if (count > bestCount) {
      best = scanlator;
      bestCount = count;
    }
  }
  return best;
}

export function chaptersOfScanlator(
  chapters: AtsuChapter[],
  scanlationMangaId: string,
): AtsuChapter[] {
  return chapters
    .filter((chapter) => chapter.scanlationMangaId === scanlationMangaId)
    .sort((a, b) => a.index - b.index);
}

export type AtsuReader = {
  chapterLabel: string;
  chapterNumber: number | null;
  chapters: { id: string; label: string; number?: number | null }[];
  pages: { id: string; image: string; width?: number; height?: number }[];
  prevHref: string | null;
  nextHref: string | null;
};

/**
 * Assemble reader data for an Atsumaru chapter, including prev/next navigation
 * within the chapter's scanlation group.
 */
export async function buildAtsuReader(opts: {
  mangaId: string;
  atsuMangaId: string;
  atsuChapters: AtsuChapter[];
  chapterId: string;
}): Promise<AtsuReader | null> {
  const { atsuChapters, chapterId } = opts;
  const current = atsuChapters.find((item) => item.id === chapterId);
  if (!current) return null;
  const chapter = await fetchAtsuChapter(opts.atsuMangaId, chapterId);
  const sorted = [...atsuChapters].sort((a, b) => a.index - b.index);
  const groupChapters = sorted.filter(
    (item) => item.scanlationMangaId === current.scanlationMangaId,
  );
  const currentIndex = groupChapters.findIndex((item) => item.id === chapterId);
  const prev = currentIndex > 0 ? groupChapters[currentIndex - 1] : null;
  const next =
    currentIndex >= 0 && currentIndex < groupChapters.length - 1
      ? groupChapters[currentIndex + 1]
      : null;

  return {
    chapterLabel: chapter.title
      ? chapter.title
      : atsuChapterLabel({ title: chapter.title, number: null }),
    chapterNumber: current.number ?? null,
    chapters: groupChapters.map((item) => ({
      id: item.id,
      label: atsuChapterLabel(item),
      number: item.number,
    })),
    pages: chapter.pages.map((page) => ({
      id: page.id,
      image: atsuPageUrl(page),
      width: page.width,
      height: page.height,
    })),
    prevHref: prev ? `/read/${opts.mangaId}/${prev.id}${prev.number != null ? `?chapter=${prev.number}` : ""}` : null,
    nextHref: next ? `/read/${opts.mangaId}/${next.id}${next.number != null ? `?chapter=${next.number}` : ""}` : null,
  };
}
