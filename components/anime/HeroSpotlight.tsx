"use client";

import Image from "next/image";
import Link from "next/link";
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { ratingBadgeClass, ratingTier } from "@/lib/rating";
import { EMPTY, getHeroSnapshot, getLibrary, getProgressList, saveHeroSnapshot, subscribe, watchHref } from "@/lib/anime/storage";
import { episodeLabel as labelFor, rating10, statusLabel, truncate, type Anime } from "@/lib/anime/types";
import { ctaPrimary, ctaSecondary, focusRing } from "@/lib/ui";
import { useHydrated } from "@/lib/anime/use-hydrated";
import { HeroArtwork } from "@/components/HeroArtwork";
import { HeroLoading } from "@/components/HeroLoading";
import { StarIcon } from "@/components/icons";

/** Shows what you are watching, then something you saved, then what is trending. */
export function HeroSpotlight({ initial }: { initial: Anime }) {
  const hydrated = useHydrated();
  const progress = useSyncExternalStore(subscribe, getProgressList, () => EMPTY.progress)[0] ?? null;
  const saved = useSyncExternalStore(subscribe, getLibrary, () => EMPTY.library);
  const snapshot = useSyncExternalStore(subscribe, getHeroSnapshot, () => null);

  const key = progress?.animeKey ?? null;
  const known = key ? (snapshot?.key === key ? snapshot : saved.find((a) => a.key === key)) ?? null : null;

  // History synced from the account has no artwork or synopsis in this browser yet.
  const [fetched, setFetched] = useState<{ key: string; anime: Anime | null } | null>(null);
  const missing = known ? null : key;
  useEffect(() => {
    if (!missing) return;
    const controller = new AbortController();
    fetch(`/api/anime/title?key=${encodeURIComponent(missing)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((anime: Anime | null) => {
        setFetched({ key: missing, anime });
        if (anime) saveHeroSnapshot(anime);
      })
      .catch(() => { if (!controller.signal.aborted) setFetched({ key: missing, anime: null }); });
    return () => controller.abort();
  }, [missing]);

  // Reveal once, with the right title: local history is not readable before hydration.
  if (!hydrated || (missing && fetched?.key !== missing)) return <HeroLoading />;

  // If the catalog can't be reached, what the history itself holds still beats an unrelated title.
  const continuing: Anime | null = progress
    ? known ?? fetched?.anime ?? {
      key: progress.animeKey, id: 0, title: progress.title, coverUrl: progress.coverUrl, genres: [],
      format: progress.format, episodes: progress.episodes,
    }
    : null;
  const anime = continuing ?? saved[0] ?? initial;
  const isContinue = continuing !== null;

  const bannerSrc = anime.bannerUrl ?? null;
  const coverSrc = anime.coverUrl ?? null;
  const rating = rating10(anime);
  const match = rating.toFixed(1);
  const ratingClass = ratingBadgeClass[ratingTier(rating)];
  const showRating = rating > 0;
  const descriptionMobile = truncate(anime.description, 220).replace(/…$/, "");
  const descriptionDesktop = truncate(anime.description, 280).replace(/…$/, "");
  const pct = isContinue && progress ? Math.round(progress.fraction * 100) : 0;
  const episodeLabel = isContinue && progress ? labelFor(anime, progress.episode) : null;
  const primaryHref = watchHref(anime.key, isContinue ? progress : null);

  return (
    <div>
    <Fragment key={anime.key}>
      {/* ===== MOBILE ONLY — premium streaming presentation ===== */}
      <section
        className="relative hero-mobile-height w-full overflow-hidden bg-zinc-950 pt-[env(safe-area-inset-top)] md:hidden"
      >
        <HeroArtwork bannerSrc={bannerSrc} coverSrc={coverSrc} />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/60 via-45% to-transparent to-80%" />

        {/* Top-left branding — offset for OS status bar */}
        <Link
          href="/anime"
          aria-label="Hana Anime home"
          className="absolute left-5 z-20 flex items-center gap-1.5"
          style={{ top: "calc(0.75rem + env(safe-area-inset-top))" }}
        >
          <Image src="/logo-v2.png" alt="Hana" width={35} height={35} className="h-[35px] w-[35px] rounded-lg object-contain" />
          <span className="font-netflix text-[17px] font-black tracking-tight text-white" style={{ fontWeight: 900 }}>Hana <span className="text-red-500">Anime</span></span>
        </Link>

        <div className="relative z-10 mx-auto flex min-h-[68dvh] max-w-6xl flex-col items-center gap-8 px-5 pb-8 hero-mobile-offset">

          <Link
            href={`/anime/${anime.key}`}
            prefetch={false}
            aria-label={anime.title}
            className={`group relative shrink-0 overflow-hidden rounded-[14px] bg-zinc-900 shadow-[0_24px_64px_rgba(0,0,0,0.65),0_8px_24px_rgba(0,0,0,0.5)] ring-1 ring-white/10 transition duration-300 hover:ring-white/20 md:rounded-[16px] ${focusRing}`}
          >
            {coverSrc ? (
              <Image
                src={coverSrc}
                alt=""
                priority
                width={360}
                height={540}
                sizes="48vw"
                referrerPolicy="no-referrer"
                className="aspect-[2/3] w-[48vw] max-w-[220px] object-cover"
              />
            ) : (
              <span className="flex aspect-[2/3] w-[48vw] max-w-[220px] items-center justify-center p-6 text-center text-sm text-zinc-500">
                {anime.title}
              </span>
            )}
            <div className="pointer-events-none absolute inset-0 rounded-[14px] ring-1 ring-inset ring-white/10 md:rounded-[16px]" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-white/[0.04]" />
          </Link>

          <div className="flex w-full min-w-0 flex-1 flex-col gap-4 pt-2 text-center">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {showRating ? (
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold backdrop-blur-md ${ratingClass} border border-white/10`}>
                  <StarIcon className="h-3.5 w-3.5" />
                  {match} / 10
                </span>
              ) : null}
              <span className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-xs font-semibold uppercase tracking-wide text-zinc-100 backdrop-blur-md">
                {statusLabel(anime.status)}
              </span>
            </div>

            <h1 className="mx-auto max-w-2xl text-[28px] font-extrabold leading-tight tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)]">
              {anime.title}
            </h1>

            {descriptionMobile && (
              <Link
                href={`/anime/${anime.key}`}
                prefetch={false}
                className="mx-auto block max-w-2xl rounded-2xl border border-white/[0.06] bg-white/[0.04] p-4 backdrop-blur-xl transition-colors hover:bg-white/[0.06] hover:border-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                <p className="line-clamp-2 text-sm leading-relaxed text-zinc-200">
                  {descriptionMobile}
                </p>
              </Link>
            )}

            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <Link
                href={primaryHref}
                prefetch={false}
                className={ctaPrimary}
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden>
                  <path d="M8 5.14v14l11-7z" />
                </svg>
                <span className="flex flex-col items-start leading-tight">
                  {isContinue ? "Continue" : "Watch Now"}
                  {isContinue && episodeLabel ? (
                    <span className="text-[11px] font-semibold text-zinc-500">
                      {episodeLabel}
                      {pct > 0 ? ` · ${pct}%` : ""}
                    </span>
                  ) : null}
                </span>
              </Link>
              <Link
                href={`/anime/${anime.key}`}
                prefetch={false}
                className={ctaSecondary}
              >
                More Info
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ===== DESKTOP ONLY — original conventional hero ===== */}
      <section
        className="relative hidden w-full overflow-hidden bg-zinc-950 md:block hero-desktop-height"
      >
        <HeroArtwork bannerSrc={bannerSrc} coverSrc={coverSrc} />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/55 via-45% to-transparent to-85%" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-zinc-950/70 via-zinc-950/20 via-50% to-transparent to-75%" />

        <div className="absolute inset-x-0 bottom-0 z-10 px-10 pb-20">
          <div className="flex items-end gap-8">
            {coverSrc && (
              <Link
                href={`/anime/${anime.key}`}
                prefetch={false}
                aria-label={anime.title}
                className={`shrink-0 rounded-xl ${focusRing}`}
              >
                <Image
                  src={coverSrc}
                  alt=""
                  priority
                  width={224}
                  height={336}
                  sizes="224px"
                  referrerPolicy="no-referrer"
                  className="aspect-[2/3] w-44 rounded-lg object-cover shadow-2xl shadow-zinc-950/70 ring-1 ring-white/10 transition duration-200 hover:ring-white/30 2xl:w-56"
                />
              </Link>
            )}
            <div className="relative isolate flex min-w-0 max-w-3xl flex-1 flex-col gap-4">
              {/* Keeps text readable over bright artwork without dimming the rest. */}
              <div aria-hidden className="absolute -inset-x-6 -inset-y-4 -z-10 rounded-full bg-zinc-950/50 blur-2xl" />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {showRating ? (
                  <span className="inline-flex rounded-md bg-zinc-950/80">
                    <span className={`inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-sm font-bold ${ratingClass}`}>
                      <StarIcon className="h-4 w-4" />
                      {match} / 10
                    </span>
                  </span>
                ) : null}
                <span className="rounded-md border border-white/15 bg-zinc-950/70 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-zinc-200">
                  {statusLabel(anime.status)}
                </span>
              </div>

              <h1 className="line-clamp-2 max-w-3xl text-6xl font-extrabold leading-tight tracking-tight text-white drop-shadow-lg">
                {anime.title}
              </h1>

              {descriptionDesktop && (
                <p className="line-clamp-2 max-w-2xl text-base leading-relaxed text-zinc-200">
                  {descriptionDesktop}
                </p>
              )}

              <div className="mt-2 flex flex-wrap gap-3">
                <Link
                  href={primaryHref}
                  prefetch={false}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg bg-white px-6 py-2.5 text-sm font-semibold text-zinc-950 transition duration-200 hover:bg-white/80 active:scale-[0.97] ${focusRing}`}
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden>
                    <path d="M8 5.14v14l11-7z" />
                  </svg>
                  <span className="flex flex-col items-start leading-tight">
                    {isContinue ? "Continue" : "Watch Now"}
                    {isContinue && (
                      <span className="text-[11px] font-semibold text-zinc-500">
                        {episodeLabel}
                        {pct > 0 ? ` · ${pct}%` : ""}
                      </span>
                    )}
                  </span>
                </Link>
                <Link
                  href={`/anime/${anime.key}`}
                  prefetch={false}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-800/60 px-6 py-2.5 text-sm font-semibold text-zinc-100 backdrop-blur-sm transition duration-200 hover:border-white/30 hover:bg-zinc-700/60 hover:text-white ${focusRing}`}
                >
                  More Info
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </Fragment>
    </div>
  );
}
