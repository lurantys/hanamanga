import type { NextRequest } from "next/server";
import { animeMode } from "@/lib/anime/access";
import { withDeadline } from "@/lib/deadline";
import { loadCard, type Card } from "@/lib/share/data";
import { shareMetadata } from "@/lib/share/metadata";
import { isAnimeTarget, shareTarget } from "@/lib/share/target";

export const dynamic = "force-dynamic";

const FIXED_TEXT: Record<string, [string, string]> = {
  account: ["Account | Hana", "Your Hana profile and settings."],
  anime: ["Hana Anime", "Watch anime with Hana."],
  "anime-browse": ["Browse | Hana Anime", "Browse anime series and films."],
  "anime-search": ["Search | Hana Anime", "Find a series or film."],
  watchlist: ["Watchlist | Hana Anime", "Saved series and films."],
  unlock: ["Hana Anime is invite-only", "Enter your access code."],
};
const HOME = ["Hana | Manga & Webtoon Reader", "Read manga, manhwa, manhua, and webtoons online with Hana."];

const escape = (text: string) => text.replace(/\s+/g, " ").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * What link previews get for pages they can't open: chapters are too costly to
 * render for a crawler, and anime and account pages are behind a sign-in.
 * proxy.ts sends only preview fetchers here. No page content, only its card.
 */
export async function GET(request: NextRequest) {
  const asked = request.nextUrl.searchParams.get("path") ?? "/";
  const path = asked.startsWith("/") && !asked.startsWith("//") ? asked.slice(0, 600) : "/";
  const target = shareTarget(path);
  if (animeMode() === "off" && isAnimeTarget(target)) return new Response(null, { status: 404 });
  let card: Card | null = null;
  let failed = false;
  try {
    card = await withDeadline(loadCard(target, false), 6000, "share page");
  } catch {
    failed = true;
  }
  const [title, description] = card ? [card.heading, card.description] : FIXED_TEXT[target.fallback] ?? HOME;
  const { openGraph: og, twitter } = shareMetadata(path, title, description);
  const image = og.images[0];
  const meta = [
    ["property", "og:type", og.type], ["property", "og:site_name", og.siteName], ["property", "og:url", og.url],
    ["property", "og:title", title], ["property", "og:description", description],
    ["property", "og:image", image.url], ["property", "og:image:type", image.type],
    ["property", "og:image:width", "1200"], ["property", "og:image:height", "630"], ["property", "og:image:alt", image.alt],
    ["name", "twitter:card", twitter.card], ["name", "twitter:title", title],
    ["name", "twitter:description", description], ["name", "twitter:image", image.url],
    ["name", "description", description], ["name", "theme-color", "#e52330"], ["name", "robots", "noindex"],
  ].map(([key, name, value]) => `<meta ${key}="${name}" content="${escape(value)}">`).join("\n");
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title>
${meta}
</head><body><a href="${escape(path)}">${escape(title)}</a></body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": failed ? "no-store" : "public, max-age=3600",
      "X-Robots-Tag": "noindex",
    },
  });
}
