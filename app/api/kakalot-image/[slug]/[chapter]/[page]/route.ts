import { fetchKakalotImage, fetchKakalotPages } from "@/lib/mangakakalot";

type Context = { params: Promise<{ slug: string; chapter: string; page: string }> };
const maxBytes = 16 * 1024 * 1024;

// The client supplies a series, chapter and index, never a remote URL. Only
// fetch an image that appears in that chapter's own page list on the CDN.
export async function GET(request: Request, { params }: Context) {
  const { slug, chapter, page } = await params;
  if (!/^[a-z0-9-]{1,200}$/i.test(slug) || !/^chapter-[a-z0-9-]{1,40}$/i.test(chapter)
    || !/^(0|[1-9]\d{0,3})$/.test(page)) {
    return new Response(null, { status: 400 });
  }
  try {
    const images = await fetchKakalotPages(slug, chapter);
    const image = images[Number(page)];
    if (!image) return new Response(null, { status: 404 });

    const response = await fetchKakalotImage(image, AbortSignal.any([request.signal, AbortSignal.timeout(15000)]));
    const type = response.headers.get("content-type")?.split(";")[0];
    if (!response.ok || !response.body || !type || !/^image\/(jpeg|png|webp|avif|gif)$/.test(type)
      || Number(response.headers.get("content-length")) > maxBytes) {
      await response.body?.cancel();
      return new Response(null, { status: 502 });
    }
    let size = 0;
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > maxBytes) throw new Error("Oversized chapter page");
        controller.enqueue(chunk);
      },
    }));
    return new Response(body, { headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
    } });
  } catch {
    return new Response(null, { status: 502 });
  }
}
