import { after, NextResponse } from "next/server";
import { getChapterSource, recentChapters } from "@/lib/read";

export const dynamic = "force-dynamic";

function latest(id: string, limit: number) {
  return (recentChapters(id) ?? [])
    .slice(0, limit)
    .map(({ id, number, createdAt }) => ({
      id,
      chapter: number == null ? null : String(number),
      publishedAt: new Date(createdAt < 1e12 ? createdAt * 1000 : createdAt).toISOString(),
    }));
}

// Never fan out a library into 100 simultaneous upstream searches. Cold
// entries warm serially, across batches and visitors, after sending the feed.
const pending = new Set<string>();
let warming = false;
async function warmFeed() {
  if (warming) return;
  warming = true;
  try {
    for (const id of pending) {
      pending.delete(id);
      if (recentChapters(id)) continue;
      try {
        await getChapterSource(id);
      } catch (error) {
        if ((error as { status?: number })?.status === 429) {
          pending.clear();
          break;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  } finally {
    warming = false;
  }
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
      const map: Record<string, unknown[]> = Object.create(null);
      for (const id of mangaIds) {
        map[id] = latest(id, limit);
        if (!recentChapters(id) && pending.size < 100) pending.add(id);
      }
      if (pending.size && !warming) after(warmFeed);
      return NextResponse.json(
        { data: map, refreshing: mangaIds.some((id) => !recentChapters(id)) },
        {
          headers: {
            "Cache-Control": "private, no-store",
          },
        },
      );
    }

    const mangaId = searchParams.get("mangaId");
    if (!mangaId) return NextResponse.json({ data: [] });
    await getChapterSource(mangaId);
    const data = latest(mangaId, limit);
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
