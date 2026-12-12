import { NextResponse } from "next/server";
import { ATSU_CDN, ATSU_ENABLED, atsuUpstreamFetch } from "@/lib/atsu";

// cdn.atsu.moe 403s real-browser image loads (Cloudflare flags the
// cross-site Sec-Fetch metadata), while plain server-side fetches return
// 200. So page/poster bytes must flow through this same-origin route: the
// browser's request is same-origin (nothing to flag) and the upstream fetch
// carries no browser fetch-metadata (nothing to trigger the rule).
//
// Page/poster URLs are immutable content addresses, so edge-cache them hard:
// after the first MISS the bytes serve from the edge, not the origin.
const ALLOWED_PATH = /^\/static\/(pages|posters)\/[A-Za-z0-9._\-/]+$/;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const IMAGE_CACHE_CONTROL =
  "public, max-age=31536000, s-maxage=31536000, immutable";

/** Stream one cdn.atsu.moe page or poster (a `/static/...` path) to the browser. */
export async function serveAtsuImage(request: Request, raw: string): Promise<Response> {
  if (!ATSU_ENABLED) {
    // Atsu blocks this host; answer instantly instead of a doomed upstream fetch.
    return NextResponse.json({ error: "atsu disabled" }, {
      status: 404,
      headers: { "Cache-Control": "public, max-age=300" },
    });
  }
  if (!raw || raw.includes("..") || !ALLOWED_PATH.test(raw)) {
    return NextResponse.json({ error: "bad image path" }, { status: 400 });
  }

  try {
    const upstream = await atsuUpstreamFetch(`${ATSU_CDN}${raw}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Hana/1.0",
      },
      // Cancel the upstream download when the visitor abandons the image
      // (fast page flips), so it does not hold a WARP proxy connection open.
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    });
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: "upstream unavailable" },
        { status: upstream.status === 404 ? 404 : 502 },
      );
    }
    const contentLength = Number(upstream.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "image too large" }, { status: 413 });
    }
    const contentType =
      upstream.headers.get("content-type") ?? "application/octet-stream";
    if (!contentType.startsWith("image/")) {
      return NextResponse.json({ error: "not an image" }, { status: 502 });
    }
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Cache-Control": IMAGE_CACHE_CONTROL,
      "CDN-Cache-Control": IMAGE_CACHE_CONTROL,
    };
    if (Number.isFinite(contentLength) && contentLength > 0) {
      headers["Content-Length"] = String(contentLength);
    }
    return new Response(upstream.body, { headers });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
