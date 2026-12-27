import type { SkipSegment } from "./types";

/** Community times include mistakes, such as an "ending" three minutes in. */
export function plausibleSkip(skip: SkipSegment, duration: number): boolean {
  return skip.kind !== "ending" || !duration || skip.start >= duration / 2;
}

/** Fills each kind from the first list that has it, best list first. */
export function mergeSkips(lists: SkipSegment[][], duration: number): SkipSegment[] {
  const found = new Map<SkipSegment["kind"], SkipSegment>();
  for (const list of lists) {
    for (const skip of list) if (!found.has(skip.kind) && plausibleSkip(skip, duration)) found.set(skip.kind, skip);
  }
  return [...found.values()].sort((a, b) => a.start - b.start);
}

/** Below this, what follows the ending is a preview or a logo, not a scene. */
const SCENE_SECONDS = 20;

/** When a scene follows the ending, the second at which the episode is really over. */
export function finishedAt(skips: SkipSegment[], duration: number): number | undefined {
  const ending = skips.find((s) => s.kind === "ending");
  if (!ending || !duration) return undefined;
  const preview = skips.find((s) => s.kind === "preview" && s.start >= ending.start);
  const left = duration - ending.end - (preview ? Math.max(0, preview.end - Math.max(preview.start, ending.end)) : 0);
  return left > SCENE_SECONDS ? duration - 10 - (preview ? duration - preview.start : 0) : undefined;
}
