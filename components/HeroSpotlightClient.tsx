"use client";

import MangaImage from "@/components/MangaImage";
import Image from "next/image";
import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  subscribeContinueHero,
  subscribeProgress,
  getContinueList,
  readContinueHero,
  saveContinueHero,
  type ProgressEntry,
  progressReadHref,
} from "@/lib/progress";
import { getLibraryList, subscribeLibrary } from "@/lib/library";
import { statusLabel, truncate, type Manga } from "@/lib/mangadex";
import { aniListArtwork } from "@/lib/manga-art";
import { ratingBadgeClass, ratingTier } from "@/lib/rating";
import { ctaPrimary, ctaSecondary, focusRing } from "@/lib/ui";
import { useAuth } from "@/lib/auth";
import { getFinishedSnapshot, subscribeFinished } from "@/lib/read-state";
import { HeroArtwork } from "./HeroArtwork";
import { HeroLoading } from "./HeroLoading";
import { StarIcon } from "./icons";

type HeroSpotlightClientProps = {
  initial: Manga | null;
};

type HeroState = {
  manga: Manga;
  isContinue: boolean;
  chapterId?: string;
  chapterLabel?: string;
  chapterNumber?: number | null;
  mangaFraction?: number;
  scrollFraction?: number;
};

async function fetchEnrichedManga(
  mangaId: string,
  signal: AbortSignal,
): Promise<Manga | null> {
  try {
    const res = await fetch(
      `/api/manga?ids=${encodeURIComponent(mangaId)}&banners=1`,
      { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), cache: "no-cache" },
    );
    if (!res.ok) return null;
    return (
      ((await res.json().catch(() => null))?.data?.[0] ?? null) as Manga | null
    );
  } catch {
    return null;
  }
}

export function HeroSpotlightClient({ initial }: HeroSpotlightClientProps) {
  const { dataReady } = useAuth();
  const [hero, setHero] = useState<HeroState | null>(null);
  // Resolve account data before revealing personalized content.
  const [ready, setReady] = useState(false);
  // Sync mirror of the displayed hero so event-driven apply() can compare
  // identities without waiting for a render.
  const heroRef = useRef<HeroState | null>(null);
  const [trending, setTrending] = useState<Manga | null>(null);

  const commit = (next: HeroState | null) => {
    heroRef.current = next;
    setHero(next);
  };

  const displayHero = hero?.manga ?? (
    initial && trending?.id === initial.id && !initial.bannerUrl ? trending : initial
  );
  const isContinue = hero?.isContinue ?? false;
  const chapterId = hero?.chapterId;
  const chapterLabel = hero?.chapterLabel;
  const bannerSrc = aniListArtwork(displayHero?.bannerUrl);
  const coverSrc = aniListArtwork(displayHero?.coverUrl);

  useLayoutEffect(() => {
    if (!dataReady) return;
    let active = true;
    const latestContinue = () => getContinueList().find(
      (entry) => !getFinishedSnapshot()[entry.mangaId],
    );

    function snapshotFor(entry: ProgressEntry): HeroState | null {
      const snapshot = readContinueHero();
      // Only reuse the cached snapshot when it belongs to the latest entry.
      // Otherwise (e.g. progress saved via "mark read" without a hero save)
      // the snapshot points at a previously read manga and the hero would
      // keep showing stale content instead of the latest read.
      if (snapshot?.manga.id !== entry.mangaId) return null;
      return {
        manga: snapshot.manga as Manga,
        isContinue: true,
        chapterId: entry.chapterId,
        chapterLabel: entry.chapterLabel,
        chapterNumber: entry.chapterNumber,
        mangaFraction: entry.mangaFraction,
        scrollFraction: entry.scrollFraction,
      };
    }

    function placeholderFor(entry: ProgressEntry): HeroState {
      const snapshot = readContinueHero();
      const placeholder =
        snapshot && snapshot.manga.id === entry.mangaId
          ? (snapshot.manga as Manga)
          : {
              id: entry.mangaId,
              title: entry.mangaTitle,
              coverUrl: entry.coverUrl,
              bannerUrl: null,
              genres: [],
              availableLanguages: [],
            };
      return {
        manga: placeholder,
        isContinue: true,
        chapterId: entry.chapterId,
        chapterLabel: entry.chapterLabel,
        chapterNumber: entry.chapterNumber,
        mangaFraction: entry.mangaFraction,
        scrollFraction: entry.scrollFraction,
      };
    }

    function apply() {
      if (!active) return;
      const current = heroRef.current;
      const continueEntry = latestContinue();
      if (continueEntry) {
        // Same manga: progress-only update in place, never swap content.
        if (current?.isContinue && current.manga.id === continueEntry.mangaId) {
          const saved = !current.manga.bannerUrl && snapshotFor(continueEntry);
          if (saved && saved.manga.bannerUrl) {
            commit(saved);
            setReady(true);
            return;
          }
          if (
            current.chapterId !== continueEntry.chapterId ||
            current.chapterLabel !== continueEntry.chapterLabel ||
            current.mangaFraction !== continueEntry.mangaFraction ||
            current.scrollFraction !== continueEntry.scrollFraction
          ) {
            commit({
              ...current,
              chapterId: continueEntry.chapterId,
              chapterLabel: continueEntry.chapterLabel,
              mangaFraction: continueEntry.mangaFraction,
              scrollFraction: continueEntry.scrollFraction,
            });
          }
          setReady(true);
          return;
        }
        // Identity change with a full-metadata snapshot: single swap,
        // revealed together with `ready` so no wrong hero is ever visible.
        const snap = snapshotFor(continueEntry);
        if (snap) {
          commit(snap);
          setReady(true);
          return;
        }
        // No snapshot (e.g. progress saved without a hero save): commit the
        // correct-manga placeholder *synchronously* and enrich in the
        // background. Previously the trending hero stayed on screen for the
        // whole fetch — the long version of the flash. Same-id upgrade below
        // never remounts (keyed by manga id), so no second swap is visible.
        commit(placeholderFor(continueEntry));
        setReady(true);
        return;
      }

      const libraryEntry = getLibraryList(1)[0];
      if (libraryEntry) {
        if (
          current &&
          !current.isContinue &&
          current.manga.id === libraryEntry.manga.id
        ) {
          setReady(true);
          return;
        }
        commit({ manga: libraryEntry.manga, isContinue: false });
        setReady(true);
        return;
      }

      if (current !== null) commit(null);
      setReady(true);
    }

    apply();

    const unsubscribe = [
      subscribeContinueHero(apply),
      subscribeProgress(apply),
      subscribeLibrary(apply),
      subscribeFinished(apply),
    ];
    return () => {
      active = false;
      unsubscribe.forEach((dispose) => dispose());
    };
  }, [dataReady]);

  // Progress and snapshot notifications must not restart an in-flight lookup.
  const mangaId = displayHero?.id ?? "";
  const isTrending = hero === null;
  useEffect(() => {
    if (!ready || !dataReady || !mangaId || bannerSrc) return;
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;

    async function load(attempt: number) {
      const manga = await fetchEnrichedManga(mangaId, controller.signal);
      if (controller.signal.aborted) return;
      const current = heroRef.current;
      if (isTrending !== (current === null)) return;
      if (current && (
        current.manga.id !== mangaId ||
        current.isContinue !== isContinue ||
        aniListArtwork(current.manga.bannerUrl)
      )) return;

      if (manga?.id === mangaId) {
        if (current) {
          const merged = {
            ...current.manga,
            ...manga,
            description: manga.description || current.manga.description,
            rating: manga.rating ?? current.manga.rating,
            coverUrl: manga.coverUrl || current.manga.coverUrl,
          };
          if (current.isContinue) {
            const entry = getContinueList().find(e => !getFinishedSnapshot()[e.mangaId]);
            if (entry?.mangaId !== mangaId) return;
            commit({ ...current, manga: merged });
            saveContinueHero({
              manga: merged,
              chapterId: entry.chapterId,
              chapterLabel: entry.chapterLabel,
              chapterNumber: entry.chapterNumber,
              scrollFraction: entry.scrollFraction,
              mangaFraction: entry.mangaFraction,
              updatedAt: entry.updatedAt,
            });
          } else {
            commit({ ...current, manga: merged });
          }
        } else if (manga.bannerUrl) {
          setTrending(manga);
        }
        if (manga.bannerUrl) return;
      }
      // A partial response can also mean AniList was temporarily unavailable.
      if (attempt === 0) retry = setTimeout(() => void load(1), 10_000);
    }

    void load(0);
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, [ready, dataReady, mangaId, bannerSrc, isContinue, isTrending]);

  if (!dataReady || !ready) return <HeroLoading />;
  if (!displayHero) return <div aria-hidden className="h-24 md:h-48" />;

  const rating = displayHero.rating ?? 0;
  const match = rating.toFixed(1);
  const ratingClass = ratingBadgeClass[ratingTier(rating)];
  const showRating =
    Boolean(displayHero.description) && rating > 0 && match !== "0.0";
  const descriptionMobile = truncate(displayHero.description, 220).replace(/…$/, "");
  const descriptionDesktop = truncate(displayHero.description, 280).replace(/…$/, "");
  const pct = isContinue
    ? Math.round((hero?.mangaFraction ?? hero?.scrollFraction ?? 0) * 100)
    : null;
  const primaryHref = isContinue && chapterId
    ? progressReadHref(displayHero.id, { chapterId, chapterLabel: hero?.chapterLabel, chapterNumber: hero?.chapterNumber })
    : `/read/${displayHero.id}`;

  return (
    <div>
    <Fragment key={displayHero.id}>
      {/* ===== MOBILE ONLY — premium streaming presentation ===== */}
      <section
        className="relative hero-mobile-height w-full overflow-hidden bg-zinc-950 pt-[env(safe-area-inset-top)] md:hidden"
      >
        <HeroArtwork bannerSrc={bannerSrc} coverSrc={coverSrc} />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/60 via-45% to-transparent to-80%" />

        {/* Top-left branding — offset for OS status bar */}
        <Link
          href="/"
          aria-label="Hana home"
          className="absolute left-5 z-20 flex items-center gap-1.5"
          style={{ top: "calc(0.75rem + env(safe-area-inset-top))" }}
        >
          <Image src="/logo-v2.png" alt="Hana" width={35} height={35} className="h-[35px] w-[35px] rounded-lg object-contain" />
          <span className="font-netflix text-[17px] font-black tracking-tight text-white" style={{ fontWeight: 900 }}>Hana</span>
        </Link>

        <div className="relative z-10 mx-auto flex min-h-[68dvh] max-w-6xl flex-col items-center gap-8 px-5 pb-8 hero-mobile-offset">

          <Link
            href={`/manga/${displayHero.id}`}
            prefetch={false}
            aria-label={displayHero.title}
            className={`group relative shrink-0 overflow-hidden rounded-[14px] bg-zinc-900 shadow-[0_24px_64px_rgba(0,0,0,0.65),0_8px_24px_rgba(0,0,0,0.5)] ring-1 ring-white/10 transition duration-300 hover:ring-white/20 md:rounded-[16px] ${focusRing}`}
          >
            {coverSrc ? (
              <MangaImage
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
                {displayHero.title}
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
                {statusLabel(displayHero.status)}
              </span>
            </div>

            <h1 className="mx-auto max-w-2xl text-[28px] font-extrabold leading-tight tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)]">
              {displayHero.title}
            </h1>

            {descriptionMobile && (
              <Link
                href={`/manga/${displayHero.id}`}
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
                  {isContinue ? "Continue" : "Read Now"}
                  {isContinue && chapterLabel ? (
                    <span className="text-[11px] font-semibold text-zinc-500">
                      {chapterLabel}
                      {pct !== null && pct > 0 ? ` · ${pct}%` : ""}
                    </span>
                  ) : null}
                </span>
              </Link>
              <Link
                href={`/manga/${displayHero.id}`}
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
                href={`/manga/${displayHero.id}`}
                prefetch={false}
                aria-label={displayHero.title}
                className={`shrink-0 rounded-xl ${focusRing}`}
              >
                <MangaImage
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
                  {statusLabel(displayHero.status)}
                </span>
              </div>

              <h1 className="line-clamp-2 max-w-3xl text-6xl font-extrabold leading-tight tracking-tight text-white drop-shadow-lg">
                {displayHero.title}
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
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                    <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2zM22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                  </svg>
                  <span className="flex flex-col items-start leading-tight">
                    {isContinue ? "Continue" : "Read Now"}
                    {isContinue && (
                      <span className="text-[11px] font-semibold text-zinc-500">
                        {chapterLabel}
                        {pct !== null && pct > 0 ? ` · ${pct}%` : ""}
                      </span>
                    )}
                  </span>
                </Link>
                <Link
                  href={`/manga/${displayHero.id}`}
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
