import { searchAnime } from "@/lib/anime/catalog";
import { slimAnime } from "@/lib/anime/types";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim();
  if (q.length < 2) return Response.json({ data: [], total: 0 });
  try {
    const result = await searchAnime(q, 24, Math.max(1, Number(sp.get("page")) || 1));
    return Response.json({ data: result.data.map(slimAnime), total: result.total });
  } catch {
    return Response.json({ error: "Search is unavailable" }, { status: 502 });
  }
}
