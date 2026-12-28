"use client";

import { Segments } from "@/components/Segments";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { EMPTY, getProgress, getWatched, isWatched, setEpisodesWatched, subscribe } from "@/lib/anime/storage";
import type { EpisodeInfo } from "@/lib/anime/types";
import { chipButton, focusRing } from "@/lib/ui";
import { changeCollection } from "@/components/collectionMotion";
import { CustomSelect } from "@/components/CustomSelect";
import { CheckIcon } from "@/components/icons";

const BATCH = 30;
const RANGE = 100;

export function formatAirDate(date?: string | null): string | null {
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null
    : parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function EpisodeList({ animeKey, coverUrl, episodes, movie = false }: { animeKey: string; coverUrl?: string | null; episodes: EpisodeInfo[]; movie?: boolean }) {
  const [order, setOrder] = useState<"oldest" | "newest">("oldest");
  const [range, setRange] = useState("0");
  const [revealed, setRevealed] = useState(BATCH);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const watched = useSyncExternalStore(subscribe, () => getWatched(animeKey), () => EMPTY.watched);
  const current = useSyncExternalStore(subscribe, () => getProgress(animeKey)?.episode ?? 0, () => 0);

  const ranges = useMemo(() => Array.from({ length: Math.ceil(episodes.length / RANGE) }, (_, i) => {
    const part = episodes.slice(i * RANGE, (i + 1) * RANGE);
    return { key: String(i), label: `Episodes ${part[0].number}–${part[part.length - 1].number}` };
  }), [episodes]);
  const ordered = useMemo(() => {
    const part = episodes.slice(Number(range) * RANGE, (Number(range) + 1) * RANGE);
    return order === "newest" ? part.reverse() : part;
  }, [episodes, order, range]);
  const visible = ordered.slice(0, revealed);
  const hasMore = revealed < ordered.length;
  const allWatched = episodes.length > 0 && episodes.every((e) => isWatched(watched, e.number));

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) setRevealed((n) => n + BATCH); },
      { rootMargin: "600px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, revealed]);

  return (
    <div className="space-y-4">
      {!movie && <div className="flex flex-wrap items-center gap-3">
        <Segments className="flex rounded-full border border-white/10 bg-zinc-900/60 p-1">
          {(["oldest", "newest"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => { setOrder(value); setRevealed(BATCH); }}
              aria-pressed={order === value}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition duration-200 active:scale-[0.97] ${focusRing} ${
                order === value ? "" : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
              }`}
            >
              {value === "newest" ? "Newest" : "Oldest"}
            </button>
          ))}
        </Segments>
        {ranges.length > 1 && (
          <CustomSelect label="Episode range" value={range} options={ranges} onChange={(value) => { setRange(value); setRevealed(BATCH); }} />
        )}
        <button
          type="button"
          onClick={() => changeCollection(() => setEpisodesWatched(animeKey, episodes.map((e) => e.number), !allWatched))}
          className={`collection-action ${chipButton}`}
        >
          {allWatched ? "Mark all unwatched" : "Mark all watched"}
        </button>
      </div>}

      <ol key={`${order}-${range}`} className="collection-reveal grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((episode) => {
          const done = isWatched(watched, episode.number);
          const fraction = watched[episode.number]?.f ?? 0;
          const image = episode.thumbnailUrl || coverUrl;
          const meta = [
            formatAirDate(episode.airedOn),
            episode.durationSeconds ? `${Math.round(episode.durationSeconds / 60)} min` : null,
          ].filter(Boolean).join(" · ");
          return (
            <li key={episode.number} className="group relative">
              <Link
                href={`/watch/${animeKey}?episode=${episode.number}`}
                prefetch={false}
                className={`flex gap-3.5 rounded-xl sm:block ${focusRing}`}
              >
                <div className={`episode-still relative aspect-video w-36 shrink-0 overflow-hidden rounded-xl bg-zinc-800 ring-1 sm:w-full ${
                  current === episode.number ? "ring-red-500/70" : "ring-white/10"
                }`}>
                  {image && (
                    <Image
                      src={image} alt="" fill sizes="(max-width: 640px) 144px, 320px" referrerPolicy="no-referrer"
                      className={`object-cover transition duration-500 ease-out group-hover:scale-105 ${done ? "opacity-45" : ""}`}
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/70 via-transparent to-transparent" />
                  <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-zinc-950 shadow-xl">
                      <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden><path d="M8 5.14v14l11-7z" /></svg>
                    </span>
                  </span>
                  {!movie && <span className="absolute bottom-2 left-2 rounded-md bg-zinc-950/80 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white ring-1 ring-white/15">
                    {episode.number}
                  </span>}
                  {episode.filler && (
                    <span className="absolute left-2 top-2 rounded-md bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300 ring-1 ring-white/15">Filler</span>
                  )}
                  {!done && fraction > 0 && (
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                      <span className="block h-full bg-red-500" style={{ width: `${fraction * 100}%` }} />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1 self-center sm:mt-2.5 sm:px-0.5">
                  <p className={`line-clamp-1 text-sm font-semibold transition-colors group-hover:text-white ${done ? "text-zinc-500" : "text-zinc-200"}`}>
                    {episode.title || `Episode ${episode.number}`}
                  </p>
                  {meta && <p className="mt-0.5 text-xs text-zinc-500">{meta}</p>}
                  {!movie && episode.synopsis && <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-500">{episode.synopsis}</p>}
                </div>
              </Link>
              <button
                type="button"
                aria-pressed={done}
                aria-label={`Mark ${movie ? "movie" : `episode ${episode.number}`} as ${done ? "unwatched" : "watched"}`}
                title={done ? "Mark as unwatched" : "Mark as watched"}
                onClick={() => setEpisodesWatched(animeKey, [episode.number], !done)}
                className={`absolute left-[6.75rem] top-1.5 flex h-7 w-7 items-center justify-center rounded-full border shadow-lg sm:left-auto sm:right-2 sm:top-2 ${focusRing} ${
                  done
                    ? "border-transparent bg-red-500 text-white hover:bg-red-400"
                    : "border-white/20 bg-zinc-950/80 text-zinc-300 opacity-0 hover:border-white/40 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                }`}
              >
                <CheckIcon key={String(done)} className={`h-3.5 w-3.5 ${done ? "action-confirm" : ""}`} />
              </button>
            </li>
          );
        })}
      </ol>
      {hasMore && <div ref={sentinelRef} aria-hidden className="h-8" />}
    </div>
  );
}
