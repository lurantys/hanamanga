import { NextResponse } from "next/server";
import { getChapterSource } from "@/lib/read";

export const dynamic = "force-dynamic";

async function latest(id: string, limit: number) {
  const match = await getChapterSource(id);
  return (match?.chapters ?? [])
    .filter((chapter) => chapter.createdAt > 0 && Number.isFinite(chapter.createdAt))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit)
    .map(({ id, number, createdAt }) => ({
      id,
      chapter: number == null ? null : String(number),
      publishedAt: new Date(createdAt < 1e12 ? createdAt * 1000 : createdAt).toISOString(),
    }));
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mangaIds = (searchParams.get("ids") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const limit = Math.max(1, Math.min(Number(searchParams.get("limit")) || 3, 5));

  if (mangaIds.length > 30 || mangaIds.some((id) => id.length > 200)) {
    return NextResponse.json({ data: [], error: "too many ids" }, { status: 400 });
  }

  try {
    if (mangaIds.length) {
      const map: Record<string, unknown[]> = {};
      await Promise.all(
        mangaIds.map(async (mangaId) => {
          map[mangaId] = await latest(mangaId, limit).catch(() => []);
        }),
      );
      return NextResponse.json(
        { data: map },
        {
          headers: {
            "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
          },
        },
      );
    }

    const mangaId = searchParams.get("mangaId");
    if (!mangaId) return NextResponse.json({ data: [] });
    const data = await latest(mangaId, limit);
    return NextResponse.json(
      { data },
      {
        headers: {
          "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
        },
      },
    );
  } catch {
    return NextResponse.json({ data: [] });
  }
}
