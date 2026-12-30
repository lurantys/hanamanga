"use client";

import { useSyncExternalStore } from "react";
import { accountKey, PLAYER, read, subscribe, write } from "./storage";
import type { TrackId } from "./stream";
import type { UpscalePref } from "./upscale";

export type SubtitleStyle = {
  size: number; // 1 = default
  color: "white" | "yellow";
  background: "shadow" | "glass" | "solid";
  lift: number; // % of the player height added below the text
};
export type PlayerPrefs = {
  volume: number;
  muted: boolean;
  speed: number;
  /** Preferred height; 0 = automatic. */
  quality: number;
  track: TrackId;
  audioLanguage: { lang: string; name: string } | null;
  source: string | null;
  /** Subtitle id per audio kind, so dubs can stay subtitle-free. "off" hides them. */
  subtitles: { sub: string; dub: string };
  style: SubtitleStyle;
  autoplayNext: boolean;
  autoSkip: boolean;
  ambient: boolean;
  upscale: UpscalePref;
  /** Upscaled height; 0 = match the screen. */
  upscaleTo: 0 | 1440 | 2160;
};

export const DEFAULT_STYLE: SubtitleStyle = { size: 1, color: "white", background: "shadow", lift: 0 };
export const DEFAULTS: PlayerPrefs = {
  volume: 1, muted: false, speed: 1, quality: 0, track: "ssub", audioLanguage: null, source: null,
  subtitles: { sub: "english", dub: "off" }, style: DEFAULT_STYLE,
  autoplayNext: true, autoSkip: false, ambient: true, upscale: "off", upscaleTo: 0,
};

let last: { stored: unknown; value: PlayerPrefs } | null = null;
export function getPrefs(): PlayerPrefs {
  const stored = read<Partial<PlayerPrefs> | null>(accountKey(PLAYER), null)
    // An account starts with what this browser was using.
    ?? read<Partial<PlayerPrefs> | null>(PLAYER, null);
  if (!stored) return DEFAULTS;
  if (last?.stored !== stored) last = { stored, value: { ...DEFAULTS, ...stored } };
  return last.value;
}
export const setPrefs = (patch: Partial<PlayerPrefs>) => write(accountKey(PLAYER), { ...getPrefs(), ...patch });
export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs, () => DEFAULTS);

// HLS rendition indices and labels vary between providers and quality groups.
export function audioLanguage(lang: string | undefined, name: string) {
  const code = lang?.trim().toLowerCase().split(/[-_]/)[0];
  if (code === "eng" || code === "en" || code === "english") return "en";
  if (code === "jpn" || code === "ja" || code === "japanese") return "ja";
  if (code && code !== "und") return code;
  if (/\b(en|eng|english)\b/i.test(name)) return "en";
  if (/\b(ja|jpn|japanese)\b/i.test(name)) return "ja";
  return name.trim().toLowerCase();
}

export function preferredAudio(prefs: PlayerPrefs) {
  return prefs.audioLanguage?.lang ?? (prefs.track === "dub" ? "en" : "ja");
}

export function preferredTrack<T extends { id: TrackId }>(tracks: T[], id: TrackId) {
  return tracks.find(t => t.id === id)
    ?? tracks.find(t => t.id === "ssub")
    ?? tracks.find(t => t.id === "sub")
    ?? tracks[0];
}
