"use client";

import { useSyncExternalStore } from "react";
import { clearProgress, EMPTY, getLibrary, getProgressList, subscribe, watchHref } from "@/lib/anime/storage";
import { episodeLabel } from "@/lib/anime/types";
import { focusRing } from "@/lib/ui";
import { AnimeCard } from "./AnimeCard";
import { Carousel } from "@/components/Carousel";
import { changeCollection } from "@/components/collectionMotion";
import { CloseIcon } from "@/components/icons";

export function ContinueRow() {
  const entries = useSyncExternalStore(subscribe, getProgressList, () => EMPTY.progress);
  const library = useSyncExternalStore(subscribe, getLibrary, () => EMPTY.library);
  if (!entries.length) return null;

  return (
    <Carousel title="Continue Watching" ariaLabel="Continue Watching">
      {entries.slice(0, 18).map((entry) => {
        const pct = Math.round(entry.fraction * 100);
        const anime = library.find((a) => a.key === entry.animeKey) ?? {
          key: entry.animeKey, id: 0, title: entry.title, coverUrl: entry.coverUrl, genres: [],
          format: entry.format, episodes: entry.episodes,
        };
        const label = episodeLabel(anime, entry.episode);
        return (
          <AnimeCard
            key={entry.animeKey}
            anime={anime}
            href={watchHref(entry.animeKey, entry)}
            ariaLabel={`${entry.title} — ${label.toLowerCase()}, ${pct}% watched. Continue watching.`}
            subtitle={<p className="mt-1 line-clamp-1 text-xs text-zinc-500">{label}</p>}
            coverExtra={
              <>
                <span aria-hidden className="absolute right-1.5 top-1.5 min-w-10 rounded-md bg-zinc-950/80 px-2 py-0.5 text-center text-[11px] font-bold tabular-nums text-white ring-1 ring-white/15 backdrop-blur-md">
                  {pct}%
                </span>
                <div className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/10">
                  <div className="h-full bg-red-500" style={{ width: `${pct}%` }} />
                </div>
              </>
            }
            actions={
              <button
                type="button"
                aria-label={`Remove ${entry.title} from Continue Watching`}
                title="Remove from Continue Watching"
                onClick={() => changeCollection(() => clearProgress(entry.animeKey))}
                className={`continue-remove pointer-events-auto absolute left-1.5 top-1.5 z-20 inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/20 bg-zinc-950/80 text-zinc-300 shadow-lg transition-all duration-200 hover:border-white/40 hover:bg-red-500 hover:text-white md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 pointer-coarse:opacity-100 ${focusRing}`}
              >
                <CloseIcon className="h-2.5 w-2.5" />
              </button>
            }
          />
        );
      })}
    </Carousel>
  );
}
