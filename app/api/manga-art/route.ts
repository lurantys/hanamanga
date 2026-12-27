import { mangaArtPath } from "@/lib/manga-art";

export async function GET(request: Request) {
  const path = new URL(request.url).searchParams.get("path");
  const src = "https://s4.anilist.co" + path;
  if (!path || mangaArtPath(src) !== path) return new Response(null, { status: 400 });

  try {
    const res = await fetch(src, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    });
    const type = res.headers.get("content-type")?.split(";")[0];
    if (!res.ok || !res.body || !type || !/^image\/(jpeg|png|webp)$/.test(type)) {
      await res.body?.cancel();
      return new Response(null, { status: res.status === 404 ? 404 : 502 });
    }
    return new Response(res.body, {
      headers: {
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
