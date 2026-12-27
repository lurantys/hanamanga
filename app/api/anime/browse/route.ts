import { parseFilters } from "@/lib/anime/browse";
import { browse } from "@/lib/anime/browse-catalog";
import { catalogBusy } from "@/lib/anime/catalog";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  try {
    return Response.json(await browse(parseFilters(Object.fromEntries(sp)), Math.max(1, Number(sp.get("page")) || 1)));
  } catch {
    return catalogBusy();
  }
}
