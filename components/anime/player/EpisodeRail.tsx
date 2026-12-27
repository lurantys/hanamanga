"use client";

import Image from "next/image";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { EMPTY, getWatched, isWatched, subscribe } from "@/lib/anime/storage";
import type { EpisodeInfo } from "@/lib/anime/types";
import { focusRing } from "@/lib/ui";
import { CheckIcon } from "@/components/icons";

type EpisodeRailProps = {
  animeKey: string;
  episodes: EpisodeInfo[];
  current: number;
  fallbackImage?: string | null;
  onSelect: (episode: number) => void;
  className?: string;
};

/** Scrolling episode list, shared by the watch page and the in-player drawer. */
export function EpisodeRail({ animeKey, episodes, current, fallbackImage, onSelect, className = "" }: EpisodeRailProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const watched = useSyncExternalStore(subscribe, () => getWatched(animeKey), () => EMPTY.watched);

  // Keep the current episode in view without moving the page itself.
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>("[aria-current]");
    if (!list || !active) return;
    const top = active.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    list.scrollTo({ top: top - list.clientHeight / 3, behavior: "smooth" });
  }, [current]);

  return (
    <ol ref={listRef} className={`space-y-1 overflow-y-auto overscroll-y-contain ${className}`}>
      {episodes.map((episode) => {
        const active = episode.number === current;
        const done = isWatched(watched, episode.number);
        const fraction = watched[episode.number]?.f ?? 0;
        const image = episode.thumbnailUrl || fallbackImage;
        return (
          <li key={episode.number} className="episode-row">
            <a
              href={`/watch/${animeKey}?episode=${episode.number}`}
              data-in-place
              aria-current={active ? "true" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onSelect(episode.number);
              }}
              className={`group flex items-center gap-3 rounded-xl p-2 transition-colors duration-200 ${focusRing} ${
                active ? "bg-red-500/12" : "hover:bg-white/[0.06]"
              }`}
            >
              <span className={`relative block aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-zinc-800 ring-1 ${active ? "ring-red-500/60" : "ring-white/10"}`}>
                {image && (
                  <Image src={image} alt="" fill sizes="112px" loading="lazy" referrerPolicy="no-referrer" className={`object-cover transition duration-500 ease-out group-hover:scale-105 ${done && !active ? "opacity-45" : ""}`} />
                )}
                {active && (
                  <span className="absolute inset-0 flex items-center justify-center bg-zinc-950/50">
                    <span aria-hidden className="now-playing"><i /><i /><i /></span>
                  </span>
                )}
                {done && !active && (
                  <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-white"><CheckIcon className="h-2.5 w-2.5" /></span>
                )}
                {!done && fraction > 0 && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-white/20"><span className="block h-full bg-red-500" style={{ width: `${fraction * 100}%` }} /></span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-[11px] font-semibold ${active ? "text-red-300" : "text-zinc-500"}`}>
                  Episode {episode.number}{episode.filler ? " · Filler" : ""}
                </span>
                <span className={`mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug transition-colors ${active ? "text-white" : done ? "text-zinc-500 group-hover:text-zinc-200" : "text-zinc-200 group-hover:text-white"}`}>
                  {episode.title || `Episode ${episode.number}`}
                </span>
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
