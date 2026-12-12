import { serveAtsuImage } from "@/lib/atsu-image-route";

export const dynamic = "force-dynamic";

// `/api/atsu-image/static/pages/<series>/<chapter>/<n>.webp`: the path ends in
// the image's own extension, so Cloudflare's default cache stores it at the
// edge (the `?u=` form is always a cache MISS and goes through WARP to Atsu).
export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  return serveAtsuImage(request, `/${path.join("/")}`);
}
