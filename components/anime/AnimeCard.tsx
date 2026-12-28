"use client";

import { changeSaved } from "@/components/collectionMotion";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { StarRating } from "@/components/StarRating";
import { focusRing } from "@/lib/ui";
import { episodeLabel, isMovie, rating10, statusLabel, type Anime } from "@/lib/anime/types";
import { ratingTextClass, ratingTier } from "@/lib/rating";
import { getProgress, isInLibrary, subscribe, toggleLibrary, watchHref } from "@/lib/anime/storage";

type AnimeCardProps = {
  anime: Anime;
  className?: string;
  /** Override the link target (defaults to the detail page). */
  href?: string;
  /** Override the accessible label. */
  ariaLabel?: string;
  /** Replaces the default rating/status meta row under the title. */
  subtitle?: ReactNode;
  /** Extra absolutely-positioned content inside the cover (badges, bars). */
  coverExtra?: ReactNode;
  /** Rendered after the link inside the group wrapper (action buttons). */
  actions?: ReactNode;
};

export function AnimeCard({
  anime,
  className = "",
  href,
  ariaLabel,
  subtitle,
  coverExtra,
  actions,
}: AnimeCardProps) {
  const genres = anime.genres.slice(0, 2);
  const rating = rating10(anime);
  const ratingClass = ratingTextClass[ratingTier(rating)];
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const saved = useSyncExternalStore(subscribe, () => isInLibrary(anime.key), () => false);
  const progress = useSyncExternalStore(subscribe, () => getProgress(anime.key), () => null);
  const progressPercent = progress ? Math.round(progress.fraction * 100) : null;
  const coverSrc = anime.coverUrl;
  const loaded = loadedSrc === coverSrc;

  const label =
    ariaLabel ??
    (rating
      ? `${anime.title} — rated ${rating.toFixed(1)}/10. Open detail page.`
      : `${anime.title}. Open detail page.`);

  return (
    <div data-collection-item className={`group relative w-36 shrink-0 snap-start md:w-44 ${className}`}>
      <Link
        href={href ?? `/anime/${anime.key}`}
        prefetch={false}
        aria-label={label}
        className={`block rounded-lg text-left ${focusRing}`}
      >
        <div className="manga-card-surface relative aspect-[2/3] overflow-hidden rounded-lg bg-zinc-800 shadow-lg">
          {coverSrc && failedSrc !== coverSrc ? (
            <>
              {!loaded && (
                <div
                  className="absolute inset-0 animate-pulse bg-zinc-800"
                  aria-hidden
                />
              )}
              <Image
                src={coverSrc}
                alt={anime.title}
                fill
                sizes="(max-width: 768px) 144px, 176px"
                referrerPolicy="no-referrer"
                onLoad={() => {
                  setLoadedSrc(coverSrc);
                }}
                onError={() => {
                  setFailedSrc(coverSrc);
                }}
                className={`object-cover transition-opacity duration-300 ${
                  loaded ? "opacity-100" : "opacity-0"
                }`}
              />
            </>
          ) : (
            <span className="flex h-full w-full items-center justify-center p-3 text-center text-sm text-zinc-500">
              {anime.title}
            </span>
          )}

          <div className="absolute inset-x-0 bottom-0 z-10 flex flex-wrap gap-1 bg-gradient-to-t from-zinc-950/90 to-transparent p-2 pt-6 opacity-0 transition-opacity duration-200 group-hover:opacity-100 pointer-coarse:opacity-100">
            {genres.map((genre) => (
              <span
                key={genre}
                className="rounded-md bg-zinc-700/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200"
              >
                {genre}
              </span>
            ))}
          </div>

          {coverExtra}
        </div>

        <div className="mt-2 px-0.5">
          <p className="line-clamp-1 text-sm font-semibold text-zinc-200">
            {anime.title}
          </p>
          {subtitle !== undefined ? (
            subtitle
          ) : (
            <div className="mt-1 flex items-center gap-1.5">
              {rating > 0 && (
                <>
                  <StarRating className={ratingClass} />
                  <span
                    className={`text-xs font-semibold ${ratingClass}`}
                  >
                    {rating.toFixed(1)}
                  </span>
                </>
              )}
              <span className="text-xs text-zinc-500">
                {statusLabel(anime.status)}
                {anime.seasonYear ? ` · ${anime.seasonYear}` : ""}
              </span>
            </div>
          )}
        </div>
      </Link>
      <div className="manga-card-hover-layer pointer-events-none absolute inset-0 z-40">
        <div className="manga-card-hover-panel absolute inset-0 hidden flex-col justify-end overflow-hidden rounded-lg bg-gradient-to-t from-zinc-950 via-zinc-950/80 to-transparent p-3 pt-16 md:flex">
          <p className="line-clamp-2 text-sm font-bold leading-tight text-white">{anime.title}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {genres.map((genre) => (
              <span key={genre} className="rounded-md bg-white/15 px-1.5 py-0.5 text-[9px] font-medium text-zinc-200">
                {genre}
              </span>
            ))}
          </div>
          <p className="mt-2 text-[10px] font-medium text-zinc-300">
            {[
              progress ? episodeLabel(anime, progress.episode) : isMovie(anime) ? "Movie" : anime.episodes ? `${anime.episodes} ${anime.episodes === 1 ? "episode" : "episodes"}` : "Episodes available",
              anime.studio,
            ].filter(Boolean).join(" · ")}
          </p>
          {progressPercent !== null && (
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/15" aria-label={`${progressPercent}% watched`}>
              <div className="h-full rounded-full bg-red-500" style={{ width: `${progressPercent}%` }} />
            </div>
          )}
          <div className="pointer-events-auto mt-3 flex items-stretch gap-1.5">
            <Link href={watchHref(anime.key, progress)} prefetch={false} className="flex h-9 min-w-0 flex-1 flex-col items-center justify-center rounded-md bg-white px-2 text-[10px] font-bold leading-tight text-zinc-950 transition-colors hover:bg-zinc-200">
              {progress ? "Continue" : "Watch"}
              {progress && (
                <span className="mt-0.5 text-[9px] font-semibold text-zinc-500">
                  {episodeLabel(anime, progress.episode)}
                </span>
              )}
            </Link>
            <button
              type="button"
              aria-label={saved ? `Remove ${anime.title} from library` : `Add ${anime.title} to library`}
              aria-pressed={saved}
              title={saved ? "Remove from Library" : "Add to Library"}
              onClick={() => changeSaved(() => toggleLibrary(anime))}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/20 bg-zinc-800/80 text-zinc-100 transition-colors hover:bg-zinc-700"
            >
              <svg key={String(saved)} viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" className="action-confirm h-3.5 w-3.5" aria-hidden>
                <path d="M4 4v16l8-4 8 4V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z" />
              </svg>
            </button>
          </div>
        </div>
        {actions}
      </div>
    </div>
  );
}
