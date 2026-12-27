import { decodeEntities, sameTitle } from "./title";

// The current Keiyoushi MangaKakalot source uses MangaGoku's MangaBox catalog.
// Open the source's reader directly because its CDN rejects remote embeds.
const origin = "https://www.mangagoku.com";

async function request(path: string) {
  const response = await fetch(origin + path, {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
    next: { revalidate: 900 },
  });
  if (!response.ok) throw new Error("MangaKakalot unavailable");
  return response;
}

export async function mangaKakalotUrl(title: string, chapter?: number): Promise<string> {
  const search = "/search?q=" + encodeURIComponent(title) + "&page=1";
  let result = origin + search;
  try {
    const html = await (await request(search)).text();
    const slugs = new Set<string>();
    for (const [, slug, label] of html.matchAll(/<a href="\/manga\/([a-z0-9-]+)" title="([^"]+)"/gi)) {
      if (sameTitle([title], [decodeEntities(label)])) slugs.add(slug);
    }
    if (slugs.size !== 1) return result;
    const [slug] = slugs;
    result = origin + "/manga/" + slug;
    if (chapter == null || !Number.isFinite(chapter)) return result;
    for (let offset = 0; offset < 3000;) {
      const response = await request(`/api/manga/${slug}/chapters?limit=100&offset=${offset}`);
      const { data } = await response.json();
      const rows: { chapter_num: number; chapter_slug: string }[] = data.chapters;
      const hit = rows.find((row) => row.chapter_num === chapter);
      if (hit && /^chapter-[a-z0-9.-]+$/i.test(hit.chapter_slug)) return result + "/" + hit.chapter_slug;
      if (!data.pagination.has_more || !rows.length || data.pagination.offset !== offset) break;
      offset += rows.length;
    }
  } catch {
    // Keep the closest verified destination, never guess a chapter URL.
  }
  return result;
}
