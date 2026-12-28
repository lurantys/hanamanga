import { catalogBusy, fetchAnimeByKey, withBackdrop } from "@/lib/anime/catalog";
import { slimAnime } from "@/lib/anime/types";

/** One title by key, for a browser that knows what you watched but not what it looks like. */
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? "";
  try {
    const anime = await fetchAnimeByKey(key);
    if (!anime) return new Response(null, { status: 404 });
    return Response.json(slimAnime(await withBackdrop(anime)));
  } catch {
    return catalogBusy();
  }
}
