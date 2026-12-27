import { fetchCatalogMangaWithFallback } from "@/lib/catalog";
import { mangaKakalotUrl } from "@/lib/mangakakalot";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (!id || id.length > 200) return new Response(null, { status: 400 });
  const manga = await fetchCatalogMangaWithFallback(id).catch(() => null);
  if (!manga) return new Response("Title unavailable", { status: 503 });
  const chapter = params.get("chapter")?.trim();
  return Response.redirect(await mangaKakalotUrl(manga.title, chapter ? Number(chapter) : undefined), 302);
}
