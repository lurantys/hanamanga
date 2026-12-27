/**
 * Miruro v1 API client — local test build only.
 *
 * Miruro (miruro.tv / .to / .cx / .bz) serves the anime catalog and per-episode
 * playback sources through one API behind Cloudflare. The web app speaks HTTP/2
 * with browser fetch metadata and XORs the gzipped JSON body with the key
 * "miruro/catalog" when the response is application/octet-stream.
 *
 * Flow used here:
 *   /api/v1/anime?anilist_id_in={id}&limit=100  (or mal_id_in / q) → Miruro id
 *   /api/v1/anime/{id}/episodes/{n}/play        → tracks → providers → servers → streams
 *
 * Stream URLs are short-lived and often require provider-specific Referer/Origin
 * headers, so they are resolved server-side at page load and played through
 * Hana's same-origin /api/hls proxy (see app/api/hls/route.ts).
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import zlib from "node:zlib";
import type { EpisodeInfo, SkipSegment } from "./types";
import { plausibleSkip } from "./skips";
import { http2Get, readStream, browserHeaders } from "./http2-request";

const DEFAULT_MIRRORS = [
  "https://www.miruro.tv",
  "https://www.miruro.to",
  "https://www.miruro.cx",
  "https://www.miruro.bz",
];

const MIRRORS = (process.env.MIRURO_MIRRORS || DEFAULT_MIRRORS.join(","))
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const PAYLOAD_KEY = Buffer.from("miruro/catalog");

export type SubtitleInfo = { url: string; lang: string; label?: string };
export type MiruroStream = {
  url: string;
  isM3U8: boolean;
  provider: string;
  server: string;
  headers?: Record<string, string>;
  subtitles: SubtitleInfo[];
  thumbnailsUrl?: string;
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
};
export type MiruroTrack = { track: "ssub" | "sub" | "dub"; streams: MiruroStream[] };

type CacheEntry = { value: unknown; expires: number };
const cache = new Map<string, CacheEntry>();

function normalize(text: string | null | undefined): string {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function extIds(row: any, kind: "anilist" | "mal" | "tmdb_tv"): string[] {
  const list = row?.external_ids?.[kind];
  return Array.isArray(list) ? list.map(String) : list ? [String(list)] : [];
}

function titleMatches(row: any, titles: string[]): boolean {
  const t = row?.title || {};
  const candidates = [t.romaji, t.english, t.native, typeof row?.title === "string" ? row.title : ""]
    .map(normalize)
    .filter(Boolean);
  const wanted = titles.map(normalize).filter(Boolean);
  return wanted.some((w) => candidates.some((c) => c === w || (w.length > 8 && (c.startsWith(w) || w.startsWith(c)))));
}

function captions(nodes: any[] | undefined): SubtitleInfo[] {
  const out: SubtitleInfo[] = [];
  for (const s of nodes ?? []) {
    const url = s?.file || s?.url;
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) continue;
    const lang = String(s?.language || s?.lang || "en");
    out.push({ url, lang, label: typeof s?.label === "string" ? s.label : undefined });
  }
  return out;
}

function playbackHeaders(raw: any): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  if (typeof raw?.Referer === "string") out.Referer = raw.Referer;
  if (typeof raw?.referer === "string") out.Referer = raw.referer;
  if (typeof raw?.Origin === "string") out.Origin = raw.Origin;
  if (typeof raw?.origin === "string") out.Origin = raw.origin;
  return Object.keys(out).length ? out : undefined;
}

async function apiGet(path: string, ttlMs: number): Promise<any> {
  const hit = cache.get(path);
  if (hit && hit.expires > Date.now()) return hit.value;
  let lastError: Error | undefined;
  for (const mirror of MIRRORS) {
    try {
      // Browser-like fetch metadata; some Cloudflare rules reject cross-site sec-fetch headers.
      const res = await http2Get(`${mirror}${path}`, { headers: { ...browserHeaders(mirror) } });
      if (res.status === 403 || res.headers["cf-mitigated"] === "challenge") {
        throw new Error(`Miruro blocked on ${mirror}`);
      }
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Miruro API ${res.status} on ${path.split("?")[0]}`);
      }
      const body = await readStream(res.body);
      let data: unknown = body;
      if (String(res.headers["content-type"] || "").includes("octet-stream") && body.length) {
        const xored = Buffer.allocUnsafe(body.length);
        for (let i = 0; i < body.length; i++) xored[i] = body[i] ^ PAYLOAD_KEY[i % PAYLOAD_KEY.length];
        data = JSON.parse(zlib.gunzipSync(xored, { maxOutputLength: 8 * 1024 * 1024 }).toString("utf8"));
      } else {
        data = JSON.parse(body.toString("utf8"));
      }
      if (cache.size > 400) cache.clear();
      cache.set(path, { value: data, expires: Date.now() + ttlMs });
      return data;
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
    }
  }
  throw lastError ?? new Error("No Miruro mirrors configured");
}

/**
 * Resolve a Hana catalog entry to its Miruro id. AniList / MAL ids are exact;
 * TMDB entries (and anything else) fall back to title search + external id check.
 */
export async function resolveMiruroId(opts: {
  anilistId?: number | null;
  malId?: number | null;
  tmdbId?: number | null;
  titles?: string[];
}): Promise<string | null> {
  if (opts.anilistId) {
    const data = await apiGet(`/api/v1/anime?anilist_id_in=${opts.anilistId}&limit=100`, 30 * 60_000).catch(() => null);
    if (data?.data?.[0]?.id) return String(data.data[0].id);
  }
  if (opts.malId) {
    const data = await apiGet(`/api/v1/anime?mal_id_in=${opts.malId}&limit=100`, 30 * 60_000).catch(() => null);
    if (data?.data?.[0]?.id) return String(data.data[0].id);
  }

  const titles = opts.titles?.filter(Boolean) ?? [];
  if (!titles.length) return null;
  const data = await apiGet(`/api/v1/anime?q=${encodeURIComponent(titles[0])}&limit=15`, 30 * 60_000).catch(() => null);
  const rows: any[] = data?.data ?? [];
  if (!rows.length) return null;
  if (opts.tmdbId) {
    const byTmdb = rows.find((r) => extIds(r, "tmdb_tv").includes(String(opts.tmdbId)));
    if (byTmdb?.id) return String(byTmdb.id);
  }
  const exact = rows.find((r) => titleMatches(r, titles));
  return exact?.id ? String(exact.id) : rows[0]?.id ? String(rows[0].id) : null;
}

function segment(raw: any): { start: number; end: number } | undefined {
  const start = Number(raw?.start ?? raw?.start_seconds);
  const end = Number(raw?.end ?? raw?.end_seconds);
  return Number.isFinite(start) && Number.isFinite(end) && end - start > 5 ? { start, end } : undefined;
}

/** Turn Miruro's /play tree into playable streams grouped by audio track. */
export function parsePlayback(play: any): MiruroTrack[] {
  const data = play?.sourcesData ?? play ?? {};
  const providerOrder: string[] = Array.isArray(data.providerOrder) ? data.providerOrder.map(String) : [];
  const rank = (name: unknown) => {
    const i = providerOrder.indexOf(String(name));
    return i < 0 ? 99 : i;
  };
  const tracks: MiruroTrack[] = [];

  for (const track of Array.isArray(data.tracks) ? data.tracks : []) {
    if (!["ssub", "sub", "dub"].includes(track?.track)) continue;
    const streams: MiruroStream[] = [];
    const seen = new Set<string>();
    for (const provider of [...(track.providers ?? [])].sort((a, b) => rank(a?.provider) - rank(b?.provider))) {
      for (const server of provider?.servers ?? []) {
        for (const stream of server?.streams ?? []) {
          const url = stream?.url || stream?.file;
          if (typeof url !== "string" || !/^https?:\/\//.test(url) || seen.has(url) || stream?.drm === true) continue;
          const format = String(stream?.format || stream?.type || "").toLowerCase();
          const ext = new URL(url).pathname.split(".").pop()?.toLowerCase() || "";
          const isM3U8 = format === "hls" || format.includes("m3u8") || format.includes("mpegurl") || url.includes(".m3u8");
          if (!isM3U8 && !format.includes("mp4") && ext !== "mp4") continue;
          seen.add(url);
          const thumbs = provider?.thumbnails?.vtt;
          streams.push({
            url,
            isM3U8,
            provider: String(provider?.provider || "miruro"),
            server: String(server?.server || "default"),
            headers: playbackHeaders(server?.headers || provider?.headers),
            subtitles: [...captions(track?.subtitles), ...captions(provider?.subtitles), ...captions(server?.subtitles)],
            thumbnailsUrl: typeof thumbs === "string" && /^https?:\/\//.test(thumbs) ? thumbs : undefined,
            intro: segment(provider?.intro),
            outro: segment(provider?.outro),
          });
        }
      }
    }
    if (streams.length) tracks.push({ track: track.track, streams });
  }
  return tracks;
}

/** Fetch real playback sources for one Miruro anime id + episode number. */
export async function getMiruroPlayback(miruroId: string, episode: number, fresh = false): Promise<MiruroTrack[]> {
  // /play URLs expire (~90s on some providers): cache for 45s only.
  const path = `/api/v1/anime/${encodeURIComponent(miruroId)}/episodes/${episode}/play`;
  if (fresh) cache.delete(path);
  return parsePlayback(await apiGet(path, 45_000));
}

const SKIP_KINDS: Record<string, SkipSegment["kind"]> = {
  op: "opening", mixed_op: "opening", ed: "ending", mixed_ed: "ending", recap: "recap", preview: "preview",
};

/** Episode titles, stills, air dates and opening/ending times. */
export async function getMiruroEpisodes(miruroId: string): Promise<EpisodeInfo[]> {
  const data = await apiGet(`/api/v1/anime/${encodeURIComponent(miruroId)}/episodes?limit=10000`, 30 * 60_000);
  const rows: any[] = Array.isArray(data?.data) ? data.data : [];
  const today = new Date().toISOString().slice(0, 10);
  return rows
    // Numbers above 10,000 are extras such as "Making of" clips, which have no stream.
    .filter((r) => Number.isInteger(r?.episode_number) && r.episode_number > 0 && r.episode_number < 10_000)
    .filter((r) => !(typeof r.aired_on === "string" && r.aired_on.slice(0, 10) > today))
    .map((r) => {
      // The same opening is often listed twice (plain and "mixed"): keep the plain one.
      const skips = new Map<SkipSegment["kind"], SkipSegment>();
      const times: any[] = Array.isArray(r.skip_times) ? r.skip_times : [];
      for (const t of times.sort((a, b) => Number(/^mixed/.test(a?.kind)) - Number(/^mixed/.test(b?.kind)))) {
        const kind = SKIP_KINDS[String(t?.kind)];
        const range = segment(t);
        if (!kind || !range || skips.has(kind)) continue;
        const skip: SkipSegment = { kind, ...range };
        if (plausibleSkip(skip, Number(r.duration_seconds) || 0)) skips.set(kind, skip);
      }
      return {
        number: r.episode_number,
        title: typeof r.title === "string" ? r.title : null,
        synopsis: typeof r.synopsis === "string" ? r.synopsis : null,
        thumbnailUrl: typeof r.thumbnail_url === "string"
          ? r.thumbnail_url.replace("image.tmdb.org/t/p/original/", "image.tmdb.org/t/p/w500/")
          : null,
        airedOn: typeof r.aired_on === "string" ? r.aired_on : null,
        durationSeconds: Number(r.duration_seconds) || null,
        filler: /filler/.test(String(r.canon_type ?? "")) && !/mixed/.test(String(r.canon_type)),
        skips: [...skips.values()].sort((a, b) => a.start - b.start),
      };
    })
    .sort((a, b) => a.number - b.number);
}
