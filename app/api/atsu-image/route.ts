import { serveAtsuImage } from "@/lib/atsu-image-route";

export const dynamic = "force-dynamic";

// Legacy `?u=/static/...` form, kept for links cached before the path form.
// Cloudflare does not cache it: its default cache keys on a file extension in
// the path, and this path has none. New URLs use ./[...path]/route.ts.
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("u")?.trim() ?? "";
  return serveAtsuImage(request, raw);
}
