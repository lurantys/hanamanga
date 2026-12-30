/**
 * Stream provider abstraction — local test build.
 *
 * Default: Miruro's live v1 API (see lib/miruro.ts). The catalog entry is
 * matched by external id (AniList / MAL) or title, then /episodes/{n}/play
 * resolves real HLS sources, grouped by audio track. Playback goes through the
 * same-origin /api/hls proxy so Referer/Origin rules and CORS never reach the
 * player.
 *
 * HANA_ANIME_TEST_STREAMS=1 plays public sample streams instead, and
 * CONSUMET_BASE_URL switches to a local Consumet instance. Nothing is hosted
 * or stored by this app.
 */

import { mediaUrl } from "./access";
import { fetchAniSkips } from "./aniskip";
import { fetchAnimeByKey, parseAnimeKey } from "./catalog";
import { getMiruroEpisodes, getMiruroPlayback, resolveMiruroId, type MiruroStream } from "./miruro";
import { flowerFor } from "./servers";
import { isMovie, type Anime, type EpisodeInfo, type SkipSegment } from "./types";

export type SubtitleTrack = { id: string; url: string; label: string; lang: string };
export type StreamSource = {
  /** Stable across episodes and refreshes ("provider/server"), so choices stick. */
  id: string;
  url: string;
  isM3U8: boolean;
  /** Flower name, e.g. "Sakura" or "Fuji 2". */
  name: string;
  kanji: string;
  /** Original provider name, shown as fine print. */
  provider: string;
  subtitles: SubtitleTrack[];
  thumbnailsUrl?: string;
  skips: SkipSegment[];
};
export type TrackId = "ssub" | "sub" | "dub";
export type Playback = {
  tracks: { id: TrackId; sources: StreamSource[] }[];
  /** Opening and ending times for servers that don't send their own. */
  skips?: SkipSegment[];
  test?: boolean;
};

const TEST_STREAMS = [
  "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
  "https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8",
];

export const usesTestStreams = () => process.env.HANA_ANIME_TEST_STREAMS === "1";
const consumetBase = () => (process.env.NEXT_PUBLIC_CONSUMET_BASE_URL || process.env.CONSUMET_BASE_URL)?.trim();

/** Same-origin proxy URL so playback works despite CORS/extensions/Referer requirements. */
function proxied(url: string, headers?: Record<string, string>, as?: "vtt" | "thumbs"): string {
  const referer = headers?.Referer || headers?.referer;
  let origin = headers?.Origin || headers?.origin;
  if (!origin && referer) {
    try { origin = new URL(referer).origin; } catch { /* noop */ }
  }
  return mediaUrl({ url, referer, origin, ua: headers?.["User-Agent"] || headers?.["user-agent"], as });
}

/** "Indonesian (Indonesia, Bahasa Indonesia - Indonesian)" -> "Indonesian". */
function cleanLabel(label: string | undefined, lang: string): string {
  const base = (label || lang).replace(/\s*\((?!\d+\))[^)]*\)?/g, "").trim();
  return base || lang.toUpperCase();
}

function subtitleTracks(list: MiruroStream["subtitles"], headers?: Record<string, string>): SubtitleTrack[] {
  const seen = new Map<string, number>();
  const tracks = list.map((s) => {
    const base = cleanLabel(s.label, s.lang).replace(/\s*\(\d+\)$/, "");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const label = n > 1 ? `${base} ${n}` : base;
    return { id: label.toLowerCase(), url: proxied(s.url, headers, "vtt"), label, lang: s.lang };
  });
  const isEnglish = (t: SubtitleTrack) => Number(!/^english/i.test(t.label));
  return tracks.sort((a, b) => isEnglish(a) - isEnglish(b) || a.label.localeCompare(b.label));
}

function toSources(streams: MiruroStream[]): StreamSource[] {
  const perProvider = new Map<string, number>();
  for (const s of streams) perProvider.set(s.provider, (perProvider.get(s.provider) ?? 0) + 1);
  const count = new Map<string, number>();
  return streams.map((s) => {
    const n = (count.get(s.provider) ?? 0) + 1;
    count.set(s.provider, n);
    const flower = flowerFor(s.provider);
    const skips: SkipSegment[] = [];
    if (s.intro) skips.push({ kind: "opening", ...s.intro });
    if (s.outro) skips.push({ kind: "ending", ...s.outro });
    return {
      id: `${s.provider}/${n}`,
      url: proxied(s.url, s.headers),
      isM3U8: s.isM3U8,
      name: (perProvider.get(s.provider) ?? 1) > 1 ? `${flower.name} ${n}` : flower.name,
      kanji: flower.kanji,
      provider: s.provider,
      subtitles: subtitleTracks(s.subtitles, s.headers),
      thumbnailsUrl: s.thumbnailsUrl ? proxied(s.thumbnailsUrl, s.headers, "thumbs") : undefined,
      skips,
    };
  });
}

function miruroLookup(anime: Anime) {
  const titles = [anime.romaji, anime.english, anime.title, ...(anime.synonyms ?? [])].filter((t): t is string => !!t);
  return resolveMiruroId({
    anilistId: parseAnimeKey(anime.key),
    malId: anime.idMal,
    titles,
  });
}

async function consumetFetch<T>(base: string, path: string): Promise<T> {
  const res = await fetch(`${base.replace(/\/$/, "")}${path}`, {
    headers: { "User-Agent": "HanaAnime/0.1-test" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Consumet ${res.status}`);
  return res.json() as Promise<T>;
}

async function consumetPlayback(base: string, anime: Anime, episode: number): Promise<Playback> {
  const provider = (process.env.NEXT_PUBLIC_CONSUMET_PROVIDER || process.env.CONSUMET_PROVIDER)?.trim() || "hianime";
  const slug = (anime.romaji || anime.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  const search = await consumetFetch<{ results?: { id: string }[] }>(base, `/anime/${provider}/search/${encodeURIComponent(slug)}`);
  const id = search.results?.[0]?.id;
  if (!id) throw new Error("No provider match for this title");
  const info = await consumetFetch<{ episodes?: { id: string; number?: number }[] }>(base, `/anime/${provider}/info/${encodeURIComponent(id)}`);
  const ep = info.episodes?.find((e) => e.number === episode) ?? info.episodes?.[episode - 1];
  if (!ep) throw new Error(`Episode ${episode} not found on provider`);
  type Watch = {
    sources?: { url: string; isM3U8?: boolean }[];
    subtitles?: { url: string; lang?: string }[];
    headers?: Record<string, string>;
  };
  const load = async (track: TrackId): Promise<Playback["tracks"][number]> => {
    const watch = await consumetFetch<Watch>(base, `/anime/${provider}/watch/${encodeURIComponent(ep.id)}?category=${track === "dub" ? "dub" : "sub"}`);
    return {
      id: track,
      sources: toSources((watch.sources ?? []).map((s) => ({
        url: s.url,
        isM3U8: s.isM3U8 ?? s.url.includes(".m3u8"),
        provider,
        server: "default",
        headers: watch.headers,
        subtitles: (watch.subtitles ?? []).map((t) => ({ url: t.url, lang: t.lang ?? "en", label: t.lang })),
      }))),
    };
  };
  const [sub, dub] = await Promise.allSettled([load("ssub"), load("dub")]);
  if (sub.status === "rejected" && dub.status === "rejected") throw sub.reason;
  return { tracks: [sub, dub].flatMap((r) => (r.status === "fulfilled" && r.value.sources.length ? [r.value] : [])) };
}

export async function getPlayback(key: string, episode: number, fresh = false, report?: (progress: number) => void): Promise<Playback> {
  const anime = await fetchAnimeByKey(key);
  if (!anime) throw new Error("This title could not be loaded");

  report?.(12);
  if (usesTestStreams()) {
    const streams = TEST_STREAMS.map((url) => ({ url, isM3U8: true, provider: "test", server: "sample", subtitles: [] }));
    return { test: true, tracks: [{ id: "ssub", sources: toSources(streams) }] };
  }

  const base = consumetBase();
  let playback: Playback;
  if (base) {
    playback = await consumetPlayback(base, anime, episode);
  } else {
    const id = await miruroLookup(anime);
    if (!id) throw new Error("No stream source has this title yet");
    report?.(24);
    const tracks = await getMiruroPlayback(id, episode, fresh);
    playback = { tracks: tracks.map((t) => ({ id: t.track, sources: toSources(t.streams) })) };
  }
  if (!playback.tracks.length) throw new Error(`No server has episode ${episode} yet`);
  report?.(35);
  const complete = playback.tracks.every((t) => t.sources.every((s) => s.skips.some((k) => k.kind === "ending")));
  if (!complete && anime.idMal) playback.skips = await fetchAniSkips(anime.idMal, episode);
  const order: TrackId[] = ["ssub", "sub", "dub"];
  playback.tracks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return playback;
}

/** Episode list with titles and stills, falling back to what the catalog knows. */
export async function getEpisodes(anime: Anime): Promise<EpisodeInfo[]> {
  const catalog = new Map((anime.streamingEpisodes ?? []).map((e) => [e.episode, e]));
  let episodes: EpisodeInfo[] = [];
  if (!usesTestStreams() && !consumetBase()) {
    try {
      const id = await miruroLookup(anime);
      if (id) episodes = await getMiruroEpisodes(id);
    } catch { /* the catalog's own list below still works */ }
  }
  if (!episodes.length) {
    const count = anime.episodes ?? catalog.size;
    episodes = Array.from({ length: count }, (_, i) => ({ number: i + 1 }));
  }
  // Sources list a film as "Episode 1": call it by its own name.
  const movie = isMovie(anime);
  if (movie) episodes = episodes.slice(0, 1);
  return episodes.map((e) => {
    const extra = catalog.get(e.number);
    return { ...e, title: movie ? anime.title : e.title || extra?.title || null, thumbnailUrl: e.thumbnailUrl || extra?.thumbnailUrl || null };
  });
}
