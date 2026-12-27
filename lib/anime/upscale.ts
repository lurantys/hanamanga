/** Upscaling choices. The graphics work is in components/anime/player/upscaler.ts. */
export type UpscaleTier = "light" | "balanced" | "high" | "ultra";
export type UpscalePref = "off" | "auto" | UpscaleTier;

/**
 * Weakest first. `cost` is milliseconds per million source pixels on the
 * reference chip (Apple M5 Pro), where BENCHMARK takes REFERENCE_MS.
 */
export const TIERS: { id: UpscaleTier; label: string; hint: string; cost: number }[] = [
  { id: "light", label: "Light", hint: "Phones, older laptops", cost: 1.4 },
  { id: "balanced", label: "Balanced", hint: "Most laptops", cost: 2.2 },
  { id: "high", label: "High", hint: "New Macs, gaming laptops", cost: 10.8 },
  { id: "ultra", label: "Ultra", hint: "Top graphics cards", cost: 32 },
];
export const tierLabel = (id: UpscaleTier) => TIERS.find((t) => t.id === id)!.label;

/** The Balanced models on one 720p frame. */
export const BENCHMARK = { width: 1280, height: 720 };
const REFERENCE_MS = 2;
/** A second pass, for small videos, runs the Light model on 4x the pixels. */
const SECOND_PASS_COST = 1.4 * 4;
/** Anime is 24 frames a second. The rest is for the browser and the video itself. */
const FRAME_MS = 1000 / 24;
const SHARE = 0.65;

export type Size = { width: number; height: number };
/** Widescreen films are cropped: 1920×1036 still counts as 1080p. */
const nominal = (s: Size) => Math.max(s.height, Math.round((s.width * 9) / 16));

export type Plan = { output: Size; target: 1440 | 2160; from: number; passes: 1 | 2 };

/** What to draw, or null when the video already has that many pixels. */
export function planUpscale(video: Size, wanted: number, screenPixels: number): Plan | null {
  const target = wanted === 1440 || wanted === 2160 ? wanted : screenPixels > 1440 ? 2160 : 1440;
  const from = nominal(video);
  if (!from || from >= target) return null;
  const scale = target / from;
  return {
    target, from, passes: scale > 2.05 ? 2 : 1,
    output: { width: Math.round(video.width * scale), height: Math.round(video.height * scale) },
  };
}

export function estimateMs(tier: UpscaleTier, video: Size, passes: number, benchmarkMs: number): number {
  const cost = TIERS.find((t) => t.id === tier)!.cost + (passes > 1 ? SECOND_PASS_COST : 0);
  return (cost * video.width * video.height * benchmarkMs) / REFERENCE_MS / 1e6;
}

/** The best preset this device can play smoothly; null when even Light is too much. */
export function pickTier(video: Size, passes: number, benchmarkMs: number, limit?: UpscaleTier | null): UpscaleTier | null {
  const top = limit ? TIERS.findIndex((t) => t.id === limit) : TIERS.length - 1;
  for (let i = top; i >= 0; i--) {
    if (estimateMs(TIERS[i].id, video, passes, benchmarkMs) <= FRAME_MS * SHARE) return TIERS[i].id;
  }
  return null;
}

export const lowerTier = (tier: UpscaleTier): UpscaleTier | null => TIERS[TIERS.findIndex((t) => t.id === tier) - 1]?.id ?? null;
