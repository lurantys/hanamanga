/**
 * Media proxy for the anime player. Providers need Referer/User-Agent headers
 * a browser can't set, so playlists, segments and subtitles pass through here.
 * Only links signed by our own server are fetched (see lib/anime/access.ts).
 */
export const dynamic = "force-dynamic";


import { mediaUrl, readMediaUrl } from "@/lib/anime/access";
import { assertPublicHost, http2Get } from "@/lib/anime/http2-request";

const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** Segments, sprites and subtitles never change: seeking back reuses them. */
const MEDIA_CACHE = "private, max-age=3600";

type ForwardHeaders = { referer?: string | null; origin?: string | null; ua?: string | null; range?: string | null };

/** fetch() that checks every redirect before following it. */
async function safeFetch(target: URL, headers: Record<string, string>, signal: AbortSignal, redirects = 3): Promise<Response> {
  await assertPublicHost(target);
  const res = await fetch(target, { headers, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
  const location = res.headers.get("location");
  if (res.status < 300 || res.status >= 400 || !location || !redirects) return res;
  await res.body?.cancel();
  return safeFetch(new URL(location, target), headers, signal, redirects - 1);
}

async function fetchUpstream(target: URL, h: ForwardHeaders, signal: AbortSignal): Promise<Response> {
  // Minimal browser-like metadata only: some CDN hosts reject sec-fetch-* /
  // self-referer headers that the Miruro API path needs.
  const headers: Record<string, string> = { "User-Agent": h.ua || BROWSER_UA };
  if (h.referer) {
    headers.Referer = h.referer;
    if (!h.origin) {
      try { headers.Origin = new URL(h.referer).origin; } catch { /* noop */ }
    }
  }
  if (h.origin) headers.Origin = h.origin;
  if (h.range) headers.Range = h.range;
  if (target.protocol === "https:") {
    try {
      const res = await http2Get(target, { headers, signal, reuse: process.env.HANA_HLS_REUSE !== "0" });
      if (res.status < 200 || res.status >= 300) {
        await res.body.cancel();
        return new Response(`upstream ${res.status}`, { status: 502 });
      }
      const r = new Response(res.body, { status: res.status });
      for (const name of ["content-type", "content-range", "accept-ranges"]) {
        if (res.headers[name]) r.headers.set(name, res.headers[name]);
      }
      return r;
    } catch {
      signal.throwIfAborted();
      // Hosts without HTTP/2 fall back to Node's fetch.
      return safeFetch(target, headers, signal);
    }
  }
  return safeFetch(target, headers, signal);
}

function proxyUrl(abs: URL, referer?: string | null, origin?: string | null, ua?: string | null): string {
  let out = origin;
  if (!out && referer) {
    try { out = new URL(referer).origin; } catch { /* noop */ }
  }
  return mediaUrl({ url: abs.toString(), referer, origin: out, ua });
}


function rewritePlaylist(text: string, base: URL, h: ForwardHeaders): string {
  return text.split("\n").map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
      // Rewrite URI="..." attributes (key, media renditions, maps, parts).
      return line.replace(/URI="([^"]+)"/g, (_m, uri: string) => {
        try { return `URI="${proxyUrl(new URL(uri, base), h.referer, h.origin, h.ua)}"`; } catch { return _m; }
      });
    }
    try { return proxyUrl(new URL(trimmed, base), h.referer, h.origin, h.ua); } catch { return line; }
  }).join("\n");
}

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const media = readMediaUrl(sp);
  if (!media) return new Response("invalid link", { status: 403 });
  let target: URL;
  try { target = new URL(media.url); } catch { return new Response("bad url", { status: 400 }); }
  if (target.protocol !== "https:" && target.protocol !== "http:") return new Response("bad protocol", { status: 400 });

  const h: ForwardHeaders = { referer: media.referer, origin: media.origin, ua: media.ua, range: req.headers.get("range") };
  const { as } = media;
  let upstream: Response;
  try {
    upstream = await fetchUpstream(target, h, req.signal);
  } catch (e) {
    return new Response(`upstream fetch failed: ${e instanceof Error ? e.message : "unknown"}`, { status: 502 });
  }
  if (!upstream.ok) {
    await upstream.body?.cancel();
    return new Response(`upstream ${upstream.status}`, { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") || "";

  // Seek-preview tracks point at sprite images: send those through here too.
  if (as === "thumbs") {
    const text = (await upstream.text()).split("\n").map((line) => {
      const cue = line.trim();
      if (!cue || cue.includes("-->") || !cue.includes("#xywh=")) return line;
      const [image, region] = cue.split("#");
      try { return `${proxyUrl(new URL(image, target), h.referer, h.origin, h.ua)}#${region}`; } catch { return line; }
    }).join("\n");
    return new Response(text, { headers: { "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": MEDIA_CACHE } });
  }

  const isVtt = as === "vtt" || target.pathname.toLowerCase().endsWith(".vtt") || contentType.includes("vtt");
  const looksLikePlaylist = contentType.includes("mpegurl") || target.pathname.toLowerCase().endsWith(".m3u8");

  if (looksLikePlaylist) {
    const text = await upstream.text();
    // Some providers serve playlists without an mpegurl Content-Type.
    if (text.trimStart().startsWith("#EXTM3U")) {
      return new Response(rewritePlaylist(text, target, h), {
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl",
          "Cache-Control": "no-cache",
        },
      });
    }
    return new Response(text, {
      headers: {
        "Content-Type": "application/vnd.apple.mpegurl",
        "Cache-Control": "no-cache",
      },
    });
  }

  if (isVtt) {
    return new Response(upstream.body, {
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        "Cache-Control": MEDIA_CACHE,
      },
    });
  }

  // Some CDNs disguise MPEG-TS segments as .png/.jpg/.txt with odd MIME types.
  // Peek at the first two TS sync bytes (0x47, 188 bytes apart) and stream the
  // rest without buffering, so hls.js gets a proper video/mp2t content type.
  if (upstream.body) {
    const reader = upstream.body.getReader();
    const first = await reader.read();
    const head = first.value ?? new Uint8Array(0);
    const disguisedTs = head.length > 188 && head[0] === 0x47 && head[188] === 0x47 &&
      !contentType.includes("mp4") && !contentType.includes("mpegurl");
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        if (head.length) controller.enqueue(head);
        if (first.done) controller.close();
      },
      async pull(controller) {
        const next = await reader.read();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel(reason) { return reader.cancel(reason); },
    });
    const headers = new Headers({
      "Content-Type": disguisedTs ? "video/mp2t" : contentType || "application/octet-stream",
      "Cache-Control": MEDIA_CACHE,
    });
    for (const name of ["content-range", "accept-ranges"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(body, { status: upstream.status === 206 ? 206 : 200, headers });
  }
  return new Response(null, {
    headers: {
      "Content-Type": contentType || "application/octet-stream",
      "Cache-Control": "no-cache",
    },
  });
}
