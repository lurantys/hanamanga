import { fetchWeebPages } from "@/lib/weebcentral";

type Context = { params: Promise<{ chapterId: string; page: string }> };
const maxBytes = 16 * 1024 * 1024;

// The client supplies an index, never a remote URL. Only fetch an image that
// appears in this chapter's own page list, from a known image origin.
export async function GET(request: Request, { params }: Context) {
  const { chapterId, page } = await params;
  if (!/^[A-Z0-9]{26}$/.test(chapterId) || !/^(0|[1-9]\d{0,3})$/.test(page)) {
    return new Response(null, { status: 400 });
  }
  try {
    const images = await fetchWeebPages(`https://weebcentral.com/chapters/${chapterId}`);
    const image = images[Number(page)];
    if (!image) return new Response(null, { status: 404 });
    const url = new URL(image);
    if (!/^https:\/\/(official|scans|hot)\.(lowee|lastation|leanbox|planeptune)\.us$/.test(url.origin)
      || url.username || url.password) return new Response(null, { status: 502 });

    const response = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
    });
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
