import { withSeasons } from "@/lib/anime/anilist";
import { fetchCatalogManga } from "@/lib/catalog";
import { withDeadline } from "@/lib/deadline";

// Only unlocked browsers need the franchise walk. Never run it during manga ISR.
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("manga");
  if (!id || !/^[1-9]\d{0,8}$/.test(id)) return new Response(null, { status: 400 });
  try {
    const manga = await fetchCatalogManga(`al:${id}`);
    const direct = manga.adaptations ?? [];
    const items = await withDeadline(withSeasons(direct), 5000, "anime seasons").catch(() => direct);
    return Response.json(items, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
