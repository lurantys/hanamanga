import { catalogBusy, fetchStudioAnime, parseStudioId, searchAnime } from "@/lib/anime/catalog";
import { slimAnime } from "@/lib/anime/types";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim();
  const studio = parseStudioId(sp.get("studio"));
  const page = Math.max(1, Number(sp.get("page")) || 1);
  if (!studio && q.length < 2) return Response.json({ data: [], total: 0 });
  try {
    const result = await (studio ? fetchStudioAnime(studio, page) : searchAnime(q, 24, page));
    return Response.json({ data: result.data.map(slimAnime), total: result.total });
  } catch {
    return catalogBusy();
  }
}
