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
  volume: 1, muted: false, speed: 1, quality: 0, track: "ssub", source: null,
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
