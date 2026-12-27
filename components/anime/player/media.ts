import type { SkipSegment } from "@/lib/anime/types";

export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/* ---------- seek preview sprites ---------- */

export type Thumbnail = { start: number; end: number; src: string; x: number; y: number; w: number; h: number };

const clock = (value: string) => value.trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

export async function loadThumbnails(url: string): Promise<Thumbnail[]> {
  const res = await fetch(url);
  if (!res.ok) return [];
  const lines = (await res.text()).split(/\r?\n/);
  const out: Thumbnail[] = [];
  lines.forEach((line, i) => {
    if (!line.includes("-->")) return;
    const [start, end] = line.split("-->").map((v) => clock(v.trim().split(" ")[0]));
    const m = /^(.*)#xywh=(\d+),(\d+),(\d+),(\d+)/.exec(lines[i + 1] ?? "");
    if (m && Number.isFinite(start)) {
      out.push({ start, end, src: m[1], x: Number(m[2]), y: Number(m[3]), w: Number(m[4]), h: Number(m[5]) });
    }
  });
  return out;
}

/* ---------- chapters ---------- */

export const SKIP_LABEL: Record<SkipSegment["kind"], string> = {
  recap: "Recap", opening: "Opening", ending: "Ending", preview: "Preview",
};
export type Chapter = { start: number; end: number; label: string | null };

/** Split the timeline at the opening, ending and so on. */
export function chaptersFor(duration: number, skips: SkipSegment[]): Chapter[] {
  if (!duration) return [];
  const out: Chapter[] = [];
  let at = 0;
  for (const s of skips) {
    const start = Math.max(at, s.start);
    const end = Math.min(duration, s.end);
    if (end - start < 2) continue;
    if (start - at > 1) out.push({ start: at, end: start, label: null });
    out.push({ start: out.length || start > 1 ? start : 0, end, label: SKIP_LABEL[s.kind] });
    at = end;
  }
  if (duration - at > 1 || !out.length) out.push({ start: at, end: duration, label: null });
  else out[out.length - 1].end = duration;
  return out;
}

/** The provider's own times fit its video best; community times fill the gaps. */
export function mergeSkips(source: SkipSegment[], episode: SkipSegment[]): SkipSegment[] {
  const kinds = new Set(source.map((s) => s.kind));
  return [...source, ...episode.filter((s) => !kinds.has(s.kind))].sort((a, b) => a.start - b.start);
}

/* ---------- subtitles ---------- */

export type CueLine = { html: string; top: boolean };

/**
 * Karaoke effects converted from ASS leave one cue per sung syllable, on top of
 * the full lyric line. Syllables of a line all end together, which gives them away.
 */
const syllables = new WeakMap<TextTrack, { size: number; cues: Set<TextTrackCue> }>();
function syllablesOf(track: TextTrack, cues: TextTrackCueList): Set<TextTrackCue> {
  const known = syllables.get(track);
  if (known?.size === cues.length) return known.cues;
  const short = Array.from(cues).filter((c) => /^\S{1,8}$/.test((c as VTTCue).text.trim()));
  const byEnd = new Map<number, TextTrackCue[]>();
  for (const cue of short) byEnd.set(cue.endTime, [...(byEnd.get(cue.endTime) ?? []), cue]);
  const found = new Set<TextTrackCue>();
  const starts = new Set<string>();
  const id = (c: TextTrackCue) => `${c.startTime}|${(c as VTTCue).text.trim()}`;
  for (const group of byEnd.values()) {
    if (new Set(group.map((c) => c.startTime)).size < 3) continue;
    group.forEach((c) => { found.add(c); starts.add(id(c)); });
  }
  // Each syllable also has a shorter twin for its highlight.
  short.forEach((c) => { if (starts.has(id(c))) found.add(c); });
  syllables.set(track, { size: cues.length, cues: found });
  return found;
}

/** Lines on screen at `time`, using the browser's own WebVTT parser. */
export function cuesAt(track: TextTrack | undefined, time: number): CueLine[] {
  const out: CueLine[] = [];
  const cues = track?.cues;
  if (!track || !cues) return out;
  const skip = syllablesOf(track, cues);
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i] as VTTCue;
    if (cue.startTime > time) break;
    if (cue.endTime <= time || skip.has(cue)) continue;
    const box = document.createElement("div");
    box.append(cue.getCueAsHTML());
    const text = box.textContent?.trim() ?? "";
    // Skip empty cues and the site watermarks some files carry.
    if (!text || /^(https?:\/\/)?[\w-]+(\.[\w-]+)+$/.test(text)) continue;
    const top = /\{\\an[789]\}/.test(text) || (typeof cue.line === "number" && cue.line >= 0 && cue.line < (cue.snapToLines ? 5 : 40));
    // Drop ASS override codes from the text itself; editing the markup could break its escaping.
    const nodes = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) nodes.currentNode.nodeValue = nodes.currentNode.nodeValue!.replace(/\{\\[^}]*\}/g, "");
    const html = box.innerHTML.trim();
    if (!out.some((line) => line.html === html)) out.push({ html, top });
  }
  return out;
}
