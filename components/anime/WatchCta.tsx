"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getProgress, subscribe, watchHref } from "@/lib/anime/storage";
import { ctaPrimary } from "@/lib/ui";

/** "Watch Now", or "Continue" with the episode you stopped at. */
export function WatchCta({ animeKey }: { animeKey: string }) {
  const progress = useSyncExternalStore(subscribe, () => getProgress(animeKey), () => null);
  const pct = progress ? Math.round(progress.fraction * 100) : 0;
  return (
    <Link href={watchHref(animeKey, progress)} prefetch={false} className={ctaPrimary}>
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden><path d="M8 5.14v14l11-7z" /></svg>
      <span className="flex flex-col items-start leading-tight">
        {progress ? "Continue" : "Watch Now"}
        {progress && (
          <span className="text-[11px] font-semibold text-zinc-500">
            Episode {progress.episode}{pct > 0 ? ` · ${pct}%` : ""}
          </span>
        )}
      </span>
    </Link>
  );
}
