"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { setPrefs, usePrefs } from "@/lib/anime/player-prefs";
import { read, write } from "@/lib/anime/storage";
import { lowerTier, pickTier, planUpscale, tierLabel, type UpscaleTier } from "@/lib/anime/upscale";
import { benchmark, canUpscale, NoGraphicsChip, startUpscaler } from "./upscaler";

/** Speed of this device, measured once. `limit` is what Auto learned not to exceed. */
type Speed = { ms: number; limit?: UpscaleTier };
const SPEED = "hana-anime:gpu";
const never = () => () => {};

export type UpscaleStatus =
  | { state: "off" | "loading" | "sharp" }
  | { state: "on"; tier: UpscaleTier; from: number; target: number }
  | { state: "error"; message: string };

/** Draws an upscaled copy of the video on `canvasRef` while the setting is on. */
export function useUpscaler({ videoRef, sourceKey, active, say }: {
  videoRef: RefObject<HTMLVideoElement | null>; sourceKey: string; active: boolean; say: (text: string) => void;
}) {
  const { upscale, upscaleTo } = usePrefs();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const supported = useSyncExternalStore(never, canUpscale, () => false);
  const [status, setStatus] = useState<UpscaleStatus>({ state: "off" });
  /** Changes when the stream switches to another resolution. */
  const [size, setSize] = useState("");
  /** Restarts Auto after it learned a lower limit. */
  const [attempt, setAttempt] = useState(0);
  const running = supported && active && upscale !== "off";

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !running) return;
    const update = () => setSize(v.videoWidth ? `${v.videoWidth}x${v.videoHeight}` : "");
    update();
    v.addEventListener("resize", update);
    return () => v.removeEventListener("resize", update);
  }, [videoRef, running, sourceKey]);

  const tooWeak = useEffectEvent(() => {
    setPrefs({ upscale: "off" });
    say("Upscaling is too heavy for this device, so it’s off");
  });
  const onSlow = useEffectEvent((tier: UpscaleTier) => {
    const lower = lowerTier(tier);
    if (!lower) return tooWeak();
    say(`${tierLabel(tier)} upscaling was too heavy. Now using ${tierLabel(lower)}`);
    if (upscale !== "auto") { setPrefs({ upscale: lower }); return; }
    const speed = read<Speed | null>(SPEED, null);
    if (speed) write(SPEED, { ...speed, limit: lower });
    setAttempt((n) => n + 1);
  });

  useEffect(() => {
    const v = videoRef.current;
    const canvas = canvasRef.current;
    if (!running || !size || !v || !canvas) return;
    const controller = new AbortController();
    const { signal } = controller;
    const update = (next: UpscaleStatus) => { if (!signal.aborted) setStatus(next); };
    const fail = (error: unknown) => {
      if (signal.aborted) return;
      console.warn("[upscale]", error);
      update({
        state: "error",
        message: error instanceof NoGraphicsChip ? "The browser can’t use a graphics chip on this device. You’re watching the normal video."
          : error instanceof DOMException && error.name === "SecurityError" ? "This server doesn’t allow upscaling. Try another one."
          : "Upscaling stopped working. You’re watching the normal video.",
      });
      controller.abort();
    };
    void (async () => {
      const video = { width: v.videoWidth, height: v.videoHeight };
      const plan = planUpscale(video, upscaleTo, Math.min(screen.width, screen.height) * devicePixelRatio);
      if (!plan) return update({ state: "sharp" });
      update({ state: "loading" });
      let tier = upscale as UpscaleTier;
      if (upscale === "auto") {
        let speed = read<Speed | null>(SPEED, null);
        if (!speed) {
          speed = { ms: await benchmark() };
          write(SPEED, speed);
        }
        if (signal.aborted) return;
        const best = pickTier(video, plan.passes, speed.ms, speed.limit);
        if (!best) return tooWeak();
        tier = best;
      }
      await startUpscaler({
        video: v, canvas, tier, plan, signal, onError: fail,
        onStart: () => update({ state: "on", tier, from: plan.from, target: plan.target }),
        onSlow: () => { if (!signal.aborted) onSlow(tier); },
      });
    })().catch(fail);
    return () => {
      controller.abort();
      setStatus({ state: "off" });
    };
  }, [videoRef, running, size, sourceKey, upscale, upscaleTo, attempt]);

  return { canvasRef, supported, status };
}
