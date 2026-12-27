import { decodeEntities, sameTitle } from "./title";
import { TtlCache } from "./ttl-cache";

// The current Keiyoushi MangaKakalot source uses MangaGoku's MangaBox catalog.
// Its CDN rejects requests without the site as Referer, so the reader loads
// pages through /api/kakalot-image, and "Open on MangaKakalot" stays as a link.
const origin = "https://www.mangagoku.com";
const referer = origin + "/";

/** Chapter IDs carry the source's chapter slug, e.g. `kk-chapter-884-5`. */
export const KAKALOT_ID = /^kk-(chapter-[a-z0-9-]+)$/i;
const SLUG = /^[a-z0-9-]+$/i;
const IMAGE_ORIGIN = /^https:\/\/[a-z0-9-]+\.2xstorage\.com$/;

export type KakalotChapter = {
  id: string;
  slug: string;
  number: number | null;
  label: string;
  publishedAt: string | null;
};

async function request(path: string, revalidate = 900) {
  const response = await fetch(origin + path, {
    headers: { Referer: referer },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
    next: { revalidate },
  });
  if (!response.ok) throw new Error("MangaKakalot unavailable");
  return response;
}

/** The series slug, only when exactly one search result names this title. */
export async function findKakalotSlug(titles: string[]): Promise<string | null> {
  const names = titles.filter(Boolean);
  for (const query of names.slice(0, 3)) {
    const html = await (await request("/search?q=" + encodeURIComponent(query) + "&page=1")).text();
    const slugs = new Set<string>();
    for (const [, slug, label] of html.matchAll(/<a href="\/manga\/([a-z0-9-]+)" title="([^"]+)"/gi)) {
      if (sameTitle(names, [decodeEntities(label)])) slugs.add(slug);
    }
    if (slugs.size === 1) return [...slugs][0];
    if (slugs.size > 1) return null;
  }
  return null;
}

/** Every chapter, oldest first. */
export async function fetchKakalotChapters(slug: string): Promise<KakalotChapter[]> {
  if (!SLUG.test(slug)) return [];
  const chapters: KakalotChapter[] = [];
  const seen = new Set<string>();
  for (let offset = 0; offset < 10_000;) {
    const response = await request(`/api/manga/${slug}/chapters?limit=500&offset=${offset}`, 1800);
    const { data } = await response.json() as {
      data: {
        chapters: { chapter_name?: string; chapter_slug?: string; chapter_num?: number | string | null; updated_at?: string | null }[];
        pagination: { has_more?: boolean; offset?: number };
      };
    };
    for (const row of data.chapters) {
      const chapterSlug = row.chapter_slug ?? "";
      if (!KAKALOT_ID.test("kk-" + chapterSlug) || seen.has(chapterSlug)) continue;
      seen.add(chapterSlug);
      const number = row.chapter_num == null ? NaN : Number(row.chapter_num);
      chapters.push({
        id: "kk-" + chapterSlug,
        slug: chapterSlug,
        number: Number.isFinite(number) ? number : null,
        label: decodeEntities(row.chapter_name ?? chapterSlug).replace(/\s+/g, " ").trim(),
        // "2026-12-26 22:34:48" is UTC on this API.
        publishedAt: row.updated_at ? row.updated_at.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(row.updated_at) ? "" : "Z") : null,
      });
    }
    if (!data.pagination.has_more || !data.chapters.length || data.pagination.offset !== offset) break;
    offset += data.chapters.length;
  }
  return chapters.sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity));
}

// Every page image request needs its chapter's page list. Keep recent lists in
// memory, so 49 image requests read one parse instead of 49 copies of a 200 KB
// page, and so a chapter's first burst of requests shares one upstream fetch.
const pageLists = new TtlCache<{ expires: number; promise: Promise<string[]> }>(300);

/** Upstream image URLs of one chapter, in reading order. */
export function fetchKakalotPages(slug: string, chapterSlug: string): Promise<string[]> {
  if (!SLUG.test(slug) || !KAKALOT_ID.test("kk-" + chapterSlug)) return Promise.resolve([]);
  const key = `${slug}/${chapterSlug}`;
  const cached = pageLists.get(key);
  if (cached && cached.expires > Date.now()) return cached.promise;
  const promise = loadKakalotPages(slug, chapterSlug);
  pageLists.set(key, { expires: Date.now() + 30 * 60_000, promise });
  promise.then((pages) => { if (!pages.length) pageLists.delete(key); }, () => pageLists.delete(key));
  return promise;
}

async function loadKakalotPages(slug: string, chapterSlug: string): Promise<string[]> {
  const html = await (await request(`/manga/${slug}/${chapterSlug}`, 86400)).text();
  const prefix = `/${slug}/`.toLowerCase();
  const pages: string[] = [];
  for (const [, src] of html.matchAll(/<img src="(https:\/\/[^"]+)"/g)) {
    let url: URL;
    try {
      url = new URL(src);
    } catch {
      continue;
    }
    // Only this series' pages on the image CDN, not covers or ads.
    if (!IMAGE_ORIGIN.test(url.origin) || !url.pathname.toLowerCase().startsWith(prefix)) continue;
    if (!pages.includes(url.href)) pages.push(url.href);
  }
  return pages;
}

/** Fetch one page image the way the site's own reader does. */
export function fetchKakalotImage(url: string, signal: AbortSignal) {
  const parsed = new URL(url);
  if (!IMAGE_ORIGIN.test(parsed.origin) || parsed.username || parsed.password) {
    throw new Error("Unexpected MangaKakalot image origin");
  }
  return fetch(parsed, { headers: { Referer: referer }, redirect: "error", cache: "no-store", signal });
}

export async function mangaKakalotUrl(title: string, chapter?: number): Promise<string> {
  let result = origin + "/search?q=" + encodeURIComponent(title) + "&page=1";
  try {
    const slug = await findKakalotSlug([title]);
    if (!slug) return result;
    result = origin + "/manga/" + slug;
    if (chapter == null || !Number.isFinite(chapter)) return result;
    const hit = (await fetchKakalotChapters(slug)).find((row) => row.number === chapter);
    if (hit) return result + "/" + hit.slug;
  } catch {
    // Keep the closest verified destination, never guess a chapter URL.
  }
  return result;
}
