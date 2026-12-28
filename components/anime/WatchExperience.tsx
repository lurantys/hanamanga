"use client";

import { Segments } from "@/components/Segments";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { setPrefs, usePrefs } from "@/lib/anime/player-prefs";
import type { Playback } from "@/lib/anime/stream";
import type { Anime, EpisodeInfo } from "@/lib/anime/types";
import { formatLabel, isMovie, statusLabel, watchTitle } from "@/lib/anime/types";
import { focusRing } from "@/lib/ui";
import { HeaderNav } from "@/components/HeaderNav";
import { SectionToggle } from "@/components/SectionToggle";
import { formatAirDate } from "./EpisodeList";
import { ExpandableDescription } from "./ExpandableDescription";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { LibraryButton } from "./LibraryButton";
import { EpisodeRail } from "./player/EpisodeRail";
import { Player, TRACK_LABEL } from "./player/Player";

type Result = { key: string; data?: Playback; error?: string };

const iconButton = `inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-900/70 text-zinc-200 shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition duration-200 active:scale-[0.97] hover:bg-zinc-800/80 hover:text-white disabled:pointer-events-none disabled:opacity-40 ${focusRing}`;

/**
 * The watch page. Episodes change in place, so fullscreen, volume and the
 * browser's permission to autoplay all survive from one episode to the next.
 */
export function WatchExperience({ anime, episodes }: { anime: Anime; episodes: EpisodeInfo[] }) {
  const prefs = usePrefs();
  const params = useSearchParams();
  const wanted = Math.max(1, Number(params.get("episode")) || 1);
  const index = Math.max(0, episodes.findIndex((e) => e.number === wanted));
  const episode = useMemo<EpisodeInfo>(() => episodes[index] ?? { number: wanted }, [episodes, index, wanted]);
  const prev = episodes[index - 1]?.number ?? null;
  const next = episodes[index + 1] ?? null;

  const movie = isMovie(anime);
  const [theaterOn, setTheater] = useState(false);
  // A movie has no episode list to make room for.
  const theater = movie || theaterOn;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const refreshedAt = useRef(0);

  const key = `${episode.number}:${attempt}`;
  const ready = result?.key === key ? result : null;
  const failedIds = failed.key === key ? failed.ids : [];

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ id: anime.key, episode: String(episode.number) });
    if (attempt) qs.set("fresh", "1");
    fetch(`/api/anime/stream?${qs}`, { signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json()) as Playback & { error?: string };
        setResult(res.ok ? { key, data: json } : { key, error: json.error });
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ key, error: "Check your connection and try again." }); });
    return () => controller.abort();
  }, [anime.key, episode.number, attempt, key]);

  useEffect(() => { document.title = `${watchTitle(anime, episode.number)} | Hana`; }, [anime, episode.number]);

  const tracks = ready?.data?.tracks ?? [];
  const track = tracks.find((t) => t.id === prefs.track) ?? tracks[0];
  const usable = track?.sources.filter((s) => !failedIds.includes(s.id)) ?? [];
  const source = usable.find((s) => s.id === prefs.source) ?? usable[0] ?? null;
  const dead = Boolean(ready?.data) && !source;
  const status = !ready ? "loading" : ready.error !== undefined || dead ? "error" : "ready";

  const select = (number: number) => {
    if (number === episode.number) return;
    window.history.pushState(null, "", `/watch/${anime.key}?episode=${number}`);
    if (window.scrollY > 200 && !document.fullscreenElement) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const retry = () => setAttempt((n) => n + 1);
  const onSourceFailed = (id: string, hadPlayed: boolean) => {
    // Links expire: a stream that worked before usually just needs a fresh one.
    if (hadPlayed && Date.now() - refreshedAt.current > 60_000) {
      refreshedAt.current = Date.now();
      setNotice((n) => ({ id: (n?.id ?? 0) + 1, text: "Reconnecting…" }));
      retry();
      return;
    }
    const from = track?.sources.find((s) => s.id === id);
    const to = usable.find((s) => s.id !== id);
    setFailed({ key, ids: [...failedIds, id] });
    if (from && to) setNotice((n) => ({ id: (n?.id ?? 0) + 1, text: `${from.name} didn’t respond, switched to ${to.name}` }));
  };
  const pickSource = (id: string) => {
    setPrefs({ source: id });
    setFailed({ key, ids: failedIds.filter((f) => f !== id) });
  };

  const meta = [
    formatAirDate(episode.airedOn),
    episode.durationSeconds ? `${Math.round(episode.durationSeconds / 60)} min` : null,
    episode.filler ? "Filler" : null,
  ].filter(Boolean).join(" · ");
  const list = (className: string) => (
    <EpisodeRail animeKey={anime.key} episodes={episodes} current={episode.number} fallbackImage={anime.bannerUrl ?? anime.coverUrl} onSelect={select} className={className} />
  );

  return (
    <div className="overflow-x-clip bg-zinc-950">
      {/* Phones only: wide screens keep the site header, opened into a bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-zinc-950 pt-[env(safe-area-inset-top)] md:bg-zinc-950/70 md:backdrop-blur-xl lg:hidden">
        <div className="flex h-[60px] items-center gap-3 px-3 sm:gap-6 sm:px-5">
          <HeaderNav />
          <SectionToggle className="ml-auto w-36" />
        </div>
      </header>

      <main
        className="watch-grid mx-auto grid max-w-[1680px] grid-cols-[minmax(0,1fr)] sm:px-5 sm:pt-5 lg:pt-[81px] lg:grid-cols-[minmax(0,1fr)_var(--rail)]"
        style={{ "--rail": theater ? "0rem" : "22rem", columnGap: theater ? 0 : "1.5rem" } as React.CSSProperties}
      >
        <div className="min-w-0">
          <Player
            anime={anime} episode={episode} episodes={episodes} prev={prev} next={next}
            status={status} error={ready?.error ?? "None of the servers responded. They may be busy right now."}
            tracks={tracks} track={track?.id ?? "ssub"} source={source} skips={ready?.data?.skips} notice={notice}
            theater={theater} onTheater={() => setTheater((v) => !v)}
            onTrack={(id) => setPrefs({ track: id })} onSource={pickSource} onSourceFailed={onSourceFailed}
            onRetry={retry} onEpisode={select}
          />

          <div className="px-5 pt-5 sm:px-0">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
              <div key={episode.number} className="collection-reveal min-w-0 flex-1 basis-80">
                <p className="mb-1.5 flex min-w-0 items-center gap-2 text-sm">
                  <Link href={`/anime/${anime.key}`} className={`flex min-w-0 items-center gap-1 rounded font-semibold text-red-400 transition-colors hover:text-red-300 ${focusRing}`}>
                    <ChevronLeftIcon className="h-4 w-4 shrink-0" /><span className="truncate">{movie ? "Movie details" : anime.title}</span>
                  </Link>
                  {!movie && <span className="shrink-0 text-zinc-500">Episode {episode.number}{episodes.length > 1 ? ` of ${episodes.length.toLocaleString("en-US")}` : ""}</span>}
                </p>
                <h1 className="text-xl font-extrabold tracking-tight text-white md:text-2xl">{movie ? anime.title : episode.title || `Episode ${episode.number}`}</h1>
                <p className="mt-1 text-sm text-zinc-500">{meta || [formatLabel(anime.format), statusLabel(anime.status), anime.seasonYear].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex items-center gap-2">
                <LibraryButton anime={anime} />
                {episodes.length > 1 && (
                  <>
                    <button type="button" aria-label="Previous episode" title="Previous episode" disabled={prev === null} onClick={() => prev !== null && select(prev)} className={iconButton}><ChevronLeftIcon /></button>
                    <button type="button" aria-label="Next episode" title="Next episode" disabled={!next} onClick={() => next && select(next.number)} className={iconButton}><ChevronRightIcon /></button>
                  </>
                )}
              </div>
            </div>
            {episode.synopsis && (
              <ExpandableDescription key={episode.number} text={episode.synopsis} className="mt-4 max-w-3xl text-sm leading-relaxed text-zinc-300" />
            )}

            <section aria-label="Servers" className="mt-6 rounded-2xl border border-white/10 bg-zinc-900/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">Servers</h2>
                  <p className="mt-0.5 text-xs text-zinc-500">Hana switches by itself when one stops responding.</p>
                </div>
                {tracks.length > 0 && (
                  <Segments className="flex rounded-full border border-white/10 bg-zinc-900/60 p-1">
                    {tracks.map((t) => (
                      <button
                        key={t.id} type="button" aria-pressed={t.id === track?.id} onClick={() => setPrefs({ track: t.id })}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition duration-200 active:scale-[0.97] sm:text-sm sm:font-medium ${focusRing} ${
                          t.id === track?.id ? "" : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
                        }`}
                      >
                        {TRACK_LABEL[t.id]}
                      </button>
                    ))}
                  </Segments>
                )}
              </div>
              <div key={track?.id ?? status} className="collection-reveal mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {!ready && Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[58px] rounded-xl bg-zinc-800/70 motion-safe:animate-pulse" />)}
                {track?.sources.map((s) => {
                  const active = s.id === source?.id;
                  const down = failedIds.includes(s.id);
                  return (
                    <button
                      key={s.id} type="button" aria-pressed={active} onClick={() => pickSource(s.id)}
                      className={`flex items-center gap-3 rounded-xl border p-2.5 text-left transition duration-200 active:scale-[0.97] ${focusRing} ${
                        active ? "border-red-400/50 bg-red-500/12" : "border-white/10 bg-zinc-800/40 hover:border-white/25 hover:bg-zinc-800/80"
                      } ${down ? "opacity-50" : ""}`}
                    >
                      <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base transition-colors duration-200 ${active ? "bg-red-500 text-white" : "bg-white/[0.06] text-red-300"}`}>{s.kanji}</span>
                      <span className="min-w-0">
                        <span className={`block truncate text-sm font-semibold ${active ? "text-white" : "text-zinc-200"}`}>{s.name}</span>
                        <span className="block truncate text-[11px] text-zinc-500">{down ? "Not responding" : active ? "Playing" : `via ${s.provider}`}</span>
                      </span>
                    </button>
                  );
                })}
                {status === "error" && !track && <p className="col-span-full text-sm text-zinc-500">No servers found for this {movie ? "movie" : "episode"}.</p>}
              </div>
            </section>
          </div>

          {episodes.length > 1 && (
            <section aria-label="Episodes" className={`mt-8 px-3 sm:px-0 ${theater ? "" : "lg:hidden"}`}>
              <h2 className="mb-3 px-2 text-lg font-bold tracking-tight text-white">Episodes</h2>
              {list("max-h-[70dvh]")}
            </section>
          )}
        </div>

        {!movie && <aside aria-label="Episodes" inert={theater} className={`relative hidden min-w-0 overflow-clip transition-opacity duration-300 lg:block ${theater ? "opacity-0" : ""}`}>
          <div className="sticky top-20 flex h-[calc(100dvh-6.5rem)] w-[22rem] flex-col rounded-2xl border border-white/10 bg-zinc-900/40">
            <div className="flex items-baseline justify-between px-4 pb-2 pt-3.5">
              <h2 className="text-sm font-bold text-white">Episodes</h2>
              <span className="text-xs tabular-nums text-zinc-500">{index + 1} / {episodes.length || 1}</span>
            </div>
            {!theater && list("min-h-0 flex-1 px-2 pb-2")}
          </div>
        </aside>}
      </main>
    </div>
  );
}
