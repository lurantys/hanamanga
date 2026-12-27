import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import { shareTarget, type FixedCard } from "./target";

/** Raise when a card's design changes: apps keep an image as long as its URL is the same. */
const DESIGN = 1;

export const fixedCardUrl = (card: FixedCard) => `${SITE_URL}/social/${card}.jpg?v=${DESIGN}`;

export function shareImageUrl(path: string): string {
  const target = shareTarget(path);
  return target.kind === "fixed"
    ? fixedCardUrl(target.fallback)
    : `${SITE_URL}/og/card.jpg?${new URLSearchParams({ v: String(DESIGN), path })}`;
}

/** Title, description and preview card of one page, for search and shared links. */
export function shareMetadata(path: string, title: string, description?: string) {
  const image = { url: shareImageUrl(path), width: 1200, height: 630, type: "image/jpeg", alt: title };
  return {
    title,
    ...(description ? { description } : {}),
    openGraph: { type: "website", siteName: "Hana", url: new URL(path, SITE_URL).href, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  } satisfies Metadata;
}

/** The path and query of a page, for `shareMetadata`. */
export function pathWith(path: string, params: Record<string, string | string[] | undefined>, names: string[]) {
  const qs = new URLSearchParams();
  for (const name of names) {
    const value = params[name];
    const first = Array.isArray(value) ? value[0] : value;
    if (first?.trim()) qs.set(name, first.trim().slice(0, 100));
  }
  return qs.size ? `${path}?${qs}` : path;
}
