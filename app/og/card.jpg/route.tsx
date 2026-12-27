import type { NextRequest } from "next/server";
import { animeMode } from "@/lib/anime/access";
import { withDeadline } from "@/lib/deadline";
import { fixedCardUrl } from "@/lib/share/metadata";
import { renderShareCard } from "@/lib/share/render";
import { isAnimeTarget, shareTarget } from "@/lib/share/target";

export const dynamic = "force-dynamic";

/** Draws the preview image of one Hana link: /og/card.jpg?path=/manga/al:132288 */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") ?? "/";
  const target = shareTarget(path);
  const fallback = (seconds: number) => new Response(null, {
    status: 302,
    headers: { Location: fixedCardUrl(target.fallback), "Cache-Control": `public, max-age=${seconds}` },
  });
  if (animeMode() === "off" && isAnimeTarget(target)) return new Response(null, { status: 404 });
  if (target.kind === "fixed") return fallback(86400);
  try {
    // Preview apps give up after about ten seconds.
    const image = await withDeadline(renderShareCard(target), 9000, "share card");
    if (!image) return fallback(3600);
    return new Response(new Uint8Array(image), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400, s-maxage=604800" },
    });
  } catch (error) {
    console.error("[share card]", error instanceof Error ? error.message : error);
    return fallback(60);
  }
}
