import { plausibleSkip } from "./skips";
import type { SkipSegment } from "./types";

const KINDS: Record<string, SkipSegment["kind"]> = { op: "opening", "mixed-op": "opening", ed: "ending", "mixed-ed": "ending" };
const TTL = 24 * 60 * 60_000;
const cache = new Map<string, { until: number; skips: SkipSegment[] }>();

type Row = { interval?: { startTime?: number; endTime?: number }; skipType?: string; episodeLength?: number };

/** Opening and ending times from AniSkip, for episodes whose servers have none. */
export async function fetchAniSkips(malId: number, episode: number): Promise<SkipSegment[]> {
  const key = `${malId}/${episode}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.skips;
  try {
    const types = Object.keys(KINDS).map((type) => `types=${type}`).join("&");
    const res = await fetch(`https://api.aniskip.com/v2/skip-times/${key}?${types}&episodeLength=0`, { signal: AbortSignal.timeout(2500) });
    // 404 means nobody has added this episode.
    if (!res.ok && res.status !== 404) return [];
    const rows = ((await res.json()) as { results?: Row[] }).results ?? [];
    const skips = new Map<string, SkipSegment>();
    for (const row of rows.sort((a, b) => Number(/^mixed/.test(a.skipType ?? "")) - Number(/^mixed/.test(b.skipType ?? "")))) {
      const kind = KINDS[row.skipType ?? ""];
      const start = Number(row.interval?.startTime);
      const end = Number(row.interval?.endTime);
      if (!kind || !(end - start > 5) || skips.has(kind)) continue;
      const skip: SkipSegment = { kind, start, end };
      if (plausibleSkip(skip, row.episodeLength ?? 0)) skips.set(kind, skip);
    }
    if (cache.size > 2000) cache.clear();
    cache.set(key, { until: Date.now() + TTL, skips: [...skips.values()] });
    return [...skips.values()];
  } catch { return []; }
}
