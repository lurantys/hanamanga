"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getProgress, subscribe, watchHref } from "@/lib/anime/storage";
import { isMovie, type Anime } from "@/lib/anime/types";
import { ctaPrimary } from "@/lib/ui";

/** "Watch Now", or "Continue" with the episode you stopped at. */
export function WatchCta({ anime }: { anime: Anime }) {
  const progress = useSyncExternalStore(subscribe, () => getProgress(anime.key), () => null);

  return (
    <Link href={watchHref(anime.key, progress)} prefetch={false} className={ctaPrimary}>
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden><path d="M8 5.14v14l11-7z" /></svg>
      <span>{!progress ? "Watch Now" : isMovie(anime) ? "Continue Watching" : `Continue Watching · Episode ${progress.episode}`}</span>
    </Link>
  );
}
