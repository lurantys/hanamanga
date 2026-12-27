import { NextResponse } from "next/server";
import { aniListRef } from "@/lib/catalog";
import { fetchAniListByIds } from "@/lib/anilist";
import { readMangaSnapshot } from "@/lib/manga-snapshot";
import type { Manga } from "@/lib/mangadex";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ids = (searchParams.get("ids") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const withBanners = searchParams.get("banners") === "1";
  if (!ids.length || ids.length > 100) {
    return NextResponse.json(
      { data: [] },
      { headers: { "Cache-Control": "public, max-age=60, s-maxage=60" } },
    );
  }
  const keys = [...new Set(ids)];
  const refs = await Promise.all(keys.map((id) => aniListRef(id).catch(() => null)));
  const unique = [...new Set(refs.filter((ref): ref is string => !!ref))];
  const byId = new Map<string, Manga>();
  for (let i = 0; i < unique.length; i += 50) {
    const batch = await fetchAniListByIds(unique.slice(i, i + 50)).catch(() => []);
    for (const manga of batch) byId.set(manga.id, manga);
  }
  const rows = await Promise.all(keys.map(async (id, index) => {
    const ref = refs[index];
    if (!ref) return null;
    const key = "al:" + ref;
    const manga = byId.get(key) ?? await readMangaSnapshot(key);
    return manga ? { ...manga, id } : null;
  }));
  const data = rows.filter(Boolean);
  const complete = data.length === keys.length && (!withBanners || data.every((m) => m?.bannerUrl));
  return NextResponse.json({ data }, { headers: {
    "Cache-Control": complete ? "public, max-age=300, s-maxage=300" : "no-store",
  } });
}
