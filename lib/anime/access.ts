import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Who may open the anime side.
 *
 * - ANIME_ACCESS_CODE set (12+ characters): anyone who entered the code.
 * - No code, development: open.
 * - No code, production: off, unless ANIME_OPEN=1 (for running a build locally).
 */
export type AnimeMode = "off" | "code" | "open";

const MIN_CODE = 12;
export const ACCESS_COOKIE = "hana-anime-pass";
/** Readable by the page, only so the Manga | Anime switch knows to appear. */
export const MARKER_COOKIE = "hana-anime";
export const COOKIE_AGE = 60 * 60 * 24 * 365;

const code = () => process.env.ANIME_ACCESS_CODE?.trim() ?? "";

export function animeMode(): AnimeMode {
  // A set but too short code is a mistake: stay closed instead of guessable.
  if (code()) return code().length >= MIN_CODE ? "code" : "off";
  return process.env.NODE_ENV !== "production" || process.env.ANIME_OPEN === "1" ? "open" : "off";
}

const equal = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const digest = (key: string, value: string) => createHmac("sha256", key).update(value).digest("base64url");

/** Changing the code signs everyone out, except devices whose pass is in ANIME_KEPT_PASSES (comma-separated). */
export const accessPass = () => digest(code(), "hana-anime-pass");
const keptPasses = () => (process.env.ANIME_KEPT_PASSES ?? "").split(",").map((pass) => pass.trim()).filter(Boolean);
export const isPassValid = (pass: string | undefined) => Boolean(pass) && [accessPass(), ...keptPasses()].some((valid) => equal(pass!, valid));
export const isCodeValid = (value: string) => equal(digest("compare", value.trim()), digest("compare", code()));

/* ---------- signed media links ---------- */

const store = globalThis as typeof globalThis & { __hanaMediaKey?: string };
const mediaKey = () => (code() ? `media:${code()}` : (store.__hanaMediaKey ??= crypto.randomUUID()));

export type MediaRequest = { url: string; referer?: string | null; origin?: string | null; ua?: string | null; as?: string | null };
const FIELDS = ["url", "referer", "origin", "ua", "as"] as const;
const sign = (m: MediaRequest) => digest(mediaKey(), JSON.stringify(FIELDS.map((f) => m[f] || "")));

/** Video can use its own hostname, because Cloudflare's CDN terms restrict it on the main one. */
const mediaOrigin = () => process.env.ANIME_MEDIA_ORIGIN?.trim().replace(/\/$/, "") ?? "";

/** The media proxy only fetches links made here, so it can't be used to reach anything else. */
export function mediaUrl(media: MediaRequest): string {
  const qs = new URLSearchParams();
  for (const field of FIELDS) if (media[field]) qs.set(field, media[field]!);
  qs.set("sig", sign(media));
  return `${mediaOrigin()}/api/anime/hls?${qs}`;
}

export function readMediaUrl(params: URLSearchParams): MediaRequest | null {
  const media: MediaRequest = {
    url: params.get("url") ?? "", referer: params.get("referer"), origin: params.get("origin"),
    ua: params.get("ua"), as: params.get("as"),
  };
  return media.url && equal(params.get("sig") ?? "", sign(media)) ? media : null;
}
