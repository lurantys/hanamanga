"use client";

import { useLibraryFilter } from "@/lib/use-library-filter";
import { Segments } from "@/components/Segments";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  clearProgress, getAllWatched, isWatched, type WatchedLists, EMPTY, getFinished, getLibrary, getProgressList, removeFromLibrary, setFinished,
  subscribe, watchHref, watchStatusOf, type ProgressEntry, type WatchStatus,
} from "@/lib/anime/storage";
import { ratingTextClass, ratingTier } from "@/lib/rating";
import { episodeLabel, rating10, type Anime } from "@/lib/anime/types";
import { ctaPrimary, ctaSecondary, focusRing } from "@/lib/ui";
import { useHydrated } from "@/lib/anime/use-hydrated";
import { AnimeCard } from "./AnimeCard";
import { changeCollection } from "@/components/collectionMotion";
import { CustomSelect } from "@/components/CustomSelect";
import { EmptyState } from "@/components/EmptyState";
import { BrowseIcon, CheckIcon, CloseIcon, SearchIcon } from "@/components/icons";
import { RouteSkeleton } from "./RouteSkeleton";
import { StarRating } from "@/components/StarRating";

const NO_EPISODES: WatchedLists = {};

type Item = { anime: Anime; status: WatchStatus; progress: ProgressEntry | null };
type Filter = "saved" | "episodes" | "all" | WatchStatus;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Library" }, { key: "to_watch", label: "To Watch" },
  { key: "watching", label: "Watching" }, { key: "finished", label: "Watched" },
  { key: "saved", label: "Saved" },
  { key: "episodes", label: "Episodes watched" },
];
const SORTS = [
  { key: "added", label: "Recently added" }, { key: "watched", label: "Recently watched" },
  { key: "title", label: "Title A-Z" }, { key: "rating", label: "Top rated" }, { key: "released", label: "Newest releases" },
];
const STATUS_LABEL: Record<WatchStatus, string> = { to_watch: "To Watch", watching: "Watching", finished: "Watched" };

const roundButton = `flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-zinc-950/80 text-zinc-300 shadow-lg transition-colors duration-200 hover:border-white/40 hover:text-white ${focusRing}`;

export function LibraryView() {
  const hydrated = useHydrated();
  const library = useSyncExternalStore(subscribe, getLibrary, () => EMPTY.library);
  const progress = useSyncExternalStore(subscribe, getProgressList, () => EMPTY.progress);
  const finished = useSyncExternalStore(subscribe, getFinished, () => EMPTY.finished);
  const watched = useSyncExternalStore(subscribe, getAllWatched, () => NO_EPISODES);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useLibraryFilter(FILTERS);
  const [sort, setSort] = useState("added");
  const [view, setView] = useState<"grid" | "list">("grid");

  const items = useMemo<Item[]>(() => {
    const byKey = new Map(progress.map((p) => [p.animeKey, p]));
    const saved = library.map((anime): Item => {
      const entry = byKey.get(anime.key) ?? null;
      return { anime, progress: entry, status: watchStatusOf(anime, Boolean(finished[anime.key]), entry !== null) };
    });
    // Started but never saved: still worth finding here.
    const started = progress
      .filter((p) => !library.some((a) => a.key === p.animeKey))
      .map((p): Item => ({
        anime: { key: p.animeKey, id: 0, title: p.title, coverUrl: p.coverUrl, genres: [] }, progress: p, status: finished[p.animeKey] ? "finished" : "watching",
      }));
    return [...saved, ...started];
  }, [library, progress, finished]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter(({ anime, status }, index) => {
      if (q && !anime.title.toLowerCase().includes(q)) return false;
      if (filter === "saved") return index < library.length;
      if (filter === "episodes") {
        const episodes = watched[anime.key] ?? {};
        return Object.keys(episodes).some((n) => isWatched(episodes, Number(n)));
      }
      return filter === "all" || status === filter;
    });
    if (sort === "title") list.sort((a, b) => a.anime.title.localeCompare(b.anime.title));
    if (sort === "rating") list.sort((a, b) => rating10(b.anime) - rating10(a.anime));
    if (sort === "released") list.sort((a, b) => (b.anime.seasonYear ?? 0) - (a.anime.seasonYear ?? 0));
    if (sort === "watched") list.sort((a, b) => (b.progress?.updatedAt ?? 0) - (a.progress?.updatedAt ?? 0));
    return list;
  }, [items, filter, query, sort, library.length, watched]);

  if (!hydrated) return <RouteSkeleton kind="library" />;

  const toggleFinished = (i: Item) => changeCollection(() => setFinished(i.anime.key, i.status !== "finished"));
  const remove = (i: Item) => changeCollection(() => {
    removeFromLibrary(i.anime.key);
    clearProgress(i.anime.key);
    if (finished[i.anime.key]) setFinished(i.anime.key, false);
  });
  const isSaved = (i: Item) => library.includes(i.anime);
  const pill = (active: boolean) => (active ? "" : "text-zinc-400 hover:bg-zinc-800 hover:text-white");

  const actions = (i: Item) => (
    <>
      {isSaved(i) && (
        <button
          type="button" aria-pressed={i.status === "finished"}
          aria-label={i.status === "finished" ? `Mark ${i.anime.title} as unwatched` : `Mark ${i.anime.title} as watched`}
          title={i.status === "finished" ? "Mark as unwatched" : "Mark as watched"}
          onClick={() => toggleFinished(i)} className={roundButton}
        >
          <CheckIcon className="h-3 w-3" />
        </button>
      )}
      <button type="button" aria-label={`Remove ${i.anime.title}`} title="Remove" onClick={() => remove(i)} className={`collection-action ${roundButton} hover:bg-red-500`}>
        <CloseIcon className="h-3 w-3" />
      </button>
    </>
  );

  return (
    <main className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <header className="mb-6">
          <Link href="/anime/history" className="float-right py-1 text-sm font-semibold text-red-400 hover:text-red-300">Watch history →</Link>
          <h1 className="text-2xl font-extrabold tracking-tight text-white md:text-3xl">Library</h1>
          <p className="mt-1 text-sm text-zinc-400">
            {items.length ? "All the anime you’re following, in one place." : "Anime you save will show up here."}
          </p>
        </header>

        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-56">
              <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your library..." aria-label="Search your library"
                className="w-full appearance-none rounded-full border border-white/10 bg-zinc-900/60 py-2.5 pl-10 pr-4 text-[16px] font-medium text-zinc-200 outline-none backdrop-blur-xl transition-colors duration-200 placeholder:text-zinc-500 hover:border-white/25 focus:border-red-400/50 sm:text-sm"
              />
            </div>
            <Segments className="flex rounded-full border border-white/10 bg-zinc-900/60 p-1 backdrop-blur-xl">
              {FILTERS.filter(({ key }) => key === filter || (key !== "saved" && key !== "episodes")).map((option) => (
                <button
                  key={option.key} type="button" aria-pressed={filter === option.key}
                  onClick={() => changeCollection(() => setFilter(option.key))}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition duration-200 active:scale-[0.97] sm:px-4 ${focusRing} ${pill(filter === option.key)}`}
                >
                  {option.label}
                </button>
              ))}
            </Segments>
            <CustomSelect label="Sort library" value={sort} options={SORTS} onChange={(value) => changeCollection(() => setSort(value))} />
            <Segments className="flex gap-1.5 rounded-full border border-white/10 bg-zinc-900/60 p-1 backdrop-blur-xl">
              {(["grid", "list"] as const).map((value) => (
                <button
                  key={value} type="button" aria-label={`${value === "grid" ? "Grid" : "List"} view`} aria-pressed={view === value}
                  onClick={() => changeCollection(() => setView(value))}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition duration-200 active:scale-[0.97] ${focusRing} ${pill(view === value)}`}
                >
                  {value === "grid" ? <BrowseIcon /> : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4" aria-hidden>
                      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                    </svg>
                  )}
                </button>
              ))}
            </Segments>
          </div>
        )}

        <div className="mt-8">
          {!items.length ? (
            <EmptyState
              art={<Image src="/pochitasleep.gif" alt="" width={200} height={216} unoptimized className="h-40 w-auto rounded-2xl object-cover" />}
              title="Nothing saved yet"
              description={<>Open any anime and hit <span className="font-semibold text-zinc-200">Add to List</span> to keep track of it here.</>}
              action={<><Link href="/anime/browse" className={ctaPrimary}>Browse Catalog</Link><Link href="/anime" className={ctaSecondary}>Home</Link></>}
            />
          ) : !shown.length ? (
            <EmptyState
              title={query ? "No matches" : filter === "finished" ? "Nothing finished yet" : filter === "watching" ? "Nothing in progress" : "Nothing here yet"}
              description={query ? `No titles match “${query}”.` : filter === "watching" ? "Open an episode to start watching." : "Titles you add will show up here."}
              action={
                <button type="button" onClick={() => changeCollection(() => { setQuery(""); setFilter("all"); })} className={`text-sm font-semibold text-zinc-200 underline-offset-4 hover:underline ${focusRing}`}>
                  Show all
                </button>
              }
            />
          ) : view === "grid" ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {shown.map((i) => {
                const pct = i.progress ? Math.round(i.progress.fraction * 100) : null;
                return (
                  <AnimeCard
                    key={i.anime.key} anime={i.anime} className="w-full!"
                    subtitle={<Meta item={i} />}
                    coverExtra={
                      <>
                        {pct !== null && <div className="absolute inset-x-0 bottom-0 z-10 h-1 bg-white/10"><div className="h-full bg-red-500" style={{ width: `${pct}%` }} /></div>}
                        {i.status === "finished" && (
                          <span aria-label="Finished" title="Finished" className="absolute bottom-2 right-2 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white">
                            <CheckIcon className="h-3 w-3" />
                          </span>
                        )}
                      </>
                    }
                    actions={<div className="pointer-events-auto absolute right-1.5 top-1.5 z-20 flex gap-1">{actions(i)}</div>}
                  />
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {shown.map((i) => (
                <div key={i.anime.key} data-collection-item className="group relative flex items-center gap-3.5 rounded-xl border border-white/10 bg-zinc-900/50 p-2.5 transition-colors hover:border-white/20 hover:bg-zinc-900/80">
                  <Link href={`/anime/${i.anime.key}`} prefetch={false} aria-label={i.anime.title} className={`relative block h-20 w-14 shrink-0 overflow-hidden rounded-md bg-zinc-800 ${focusRing}`}>
                    {i.anime.coverUrl && <Image src={i.anime.coverUrl} alt="" fill sizes="56px" referrerPolicy="no-referrer" className="object-cover" />}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link href={`/anime/${i.anime.key}`} prefetch={false} className={`line-clamp-1 rounded text-sm font-semibold text-zinc-200 hover:text-white ${focusRing}`}>{i.anime.title}</Link>
                    <Meta item={i} />
                    {i.progress && <div className="mt-2 h-1 max-w-xs overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-red-500" style={{ width: `${i.progress.fraction * 100}%` }} /></div>}
                  </div>
                  <Link href={watchHref(i.anime.key, i.progress)} prefetch={false} className={`hidden rounded-lg bg-white px-4 py-2 text-xs font-bold text-zinc-950 transition-colors hover:bg-white/80 sm:block ${focusRing}`}>
                    {i.progress ? "Continue" : "Watch"}
                  </Link>
                  <div className="flex gap-1.5">{actions(i)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

function Meta({ item: { anime, status, progress } }: { item: Item }) {
  const rating = rating10(anime);
  const tone = ratingTextClass[ratingTier(rating)];
  return (
    <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs">
      {rating > 0 && <span className={`inline-flex shrink-0 items-center gap-1 font-semibold ${tone}`}><StarRating className={tone} />{rating.toFixed(1)}</span>}
      <span className="truncate text-zinc-500">{progress ? episodeLabel(anime, progress.episode) : STATUS_LABEL[status]}</span>
    </div>
  );
}
