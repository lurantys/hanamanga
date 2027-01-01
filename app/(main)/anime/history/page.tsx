"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { setPrefs, usePrefs } from "@/lib/anime/player-prefs";
import { emptyHistory, getHistory, removeHistory, subscribe, watchHref, type HistoryEntry } from "@/lib/anime/storage";
import { episodeLabel } from "@/lib/anime/types";
import { useHydrated } from "@/lib/anime/use-hydrated";
import { changeCollection } from "@/components/collectionMotion";
import { EmptyState } from "@/components/EmptyState";
import { ctaPrimary, ctaSecondary, focusRing } from "@/lib/ui";

const pop = "glass-in [--bubble-origin:center]";
const control = `press flex h-11 items-center justify-center gap-2 rounded-full border border-white/10 bg-white/[.045] px-4 text-sm font-semibold text-zinc-200 transition hover:border-white/25 hover:bg-white/10 disabled:opacity-40 lg:h-13 ${focusRing}`;

function Play() {
  return <svg aria-hidden viewBox="0 0 16 16" className="size-3 shrink-0 fill-current"><path d="M3 2.8a1.6 1.6 0 0 1 2.4-1.4l9 5.2a1.6 1.6 0 0 1 0 2.8l-9 5.2A1.6 1.6 0 0 1 3 13.2Z" /></svg>;
}

function HistoryCard({ entry, remove }: { entry: HistoryEntry; remove: () => void }) {
  const label = episodeLabel(entry, entry.episode);
  const pct = Math.round(entry.fraction * 100);
  const minutes = Math.ceil((entry.duration ?? 0) / 60);
  const runtime = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  const artwork = entry.artwork || entry.coverUrl;
  return (
    <article data-collection-item className={`${pop} history-card group relative w-full max-w-[18rem] max-[30rem]:max-w-none`}>
      <Link href={watchHref(entry.animeKey, entry)} aria-label={`${entry.title}, ${label}, ${pct}% watched`}
        className={`press relative isolate block overflow-hidden rounded-2xl bg-zinc-900 group-hover:bg-zinc-800 ${focusRing}`}>
        <div className="relative aspect-video overflow-hidden bg-zinc-800">
          {artwork && <>
            <Image src={artwork} alt="" fill sizes="280px" referrerPolicy="no-referrer"
              className="scale-110 object-cover opacity-45 blur-xl" />
            <Image src={artwork} alt="" fill sizes="(max-width: 540px) 90vw, 280px" referrerPolicy="no-referrer"
              className="object-contain" />
          </>}
        </div>
        <div className="px-3.5 py-3 text-white">
          <h3 className="line-clamp-2 text-base leading-tight font-bold tracking-tight">{entry.title}</h3>
          <div className="mt-2 flex items-center gap-2 text-xs font-semibold text-zinc-300 tabular-nums">
            <Play />
            <span>{label === "Movie" ? label : `EP ${entry.episode}${entry.episodes ? "/" + entry.episodes : ""}`}</span>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
              <span className="block h-full rounded-full bg-red-500" style={{ width: pct + "%" }} />
            </span>
            <span>{minutes ? runtime : pct + "%"}</span>
          </div>
        </div>
        <div className="absolute inset-0 rounded-[inherit] ring-1 ring-white/15 ring-inset transition-shadow duration-200 group-hover:ring-white/25" />
      </Link>
      <button onClick={remove} aria-label={`Remove ${entry.title}, ${label} from history`} title="Remove from history"
        className={`press absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition hover:bg-red-500 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 pointer-coarse:opacity-100 ${focusRing}`}>
        <CloseIcon className="size-3" />
      </button>
    </article>
  );
}

export default function HistoryPage() {
  const history = useSyncExternalStore(subscribe, getHistory, () => emptyHistory);
  const { historyPaused } = usePrefs();
  const hydrated = useHydrated();
  const [query, setQuery] = useState("");
  const [oldest, setOldest] = useState(false);
  const [failed, setFailed] = useState(false);
  const matches = history.filter(entry => entry.title.toLowerCase().includes(query.trim().toLowerCase()));
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of oldest ? matches.reverse() : matches) {
    const date = new Date(entry.updatedAt);
    const day = date.toDateString() === today.toDateString() ? "Today"
      : date.toDateString() === yesterday.toDateString() ? "Yesterday"
      : date.toLocaleDateString("en-US", { dateStyle: "full" });
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(entry);
  }

  const pause = (
    <button aria-pressed={historyPaused} className={`${pop} ${control}`} onClick={() => setFailed(!setPrefs({ historyPaused: !historyPaused }))}>
      <span key={String(historyPaused)} className={`${pop} flex items-center gap-2`}>
      {historyPaused ? <Play /> : <svg aria-hidden viewBox="0 0 16 16" className="size-4 fill-none stroke-current stroke-2"><rect x="3" y="2" width="3" height="12" rx="1" /><rect x="10" y="2" width="3" height="12" rx="1" /></svg>}
      {historyPaused ? "Resume history" : "Pause history"}
      </span>
    </button>
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[1920px] px-5 pt-header pb-28 md:px-10 xl:px-[4%]">
      <h1 className="glass-in [--bubble-origin:left] mb-7 text-3xl font-extrabold tracking-[-.045em] text-white md:mb-10 md:text-5xl">Watch history</h1>
      {failed && <p role="alert" className="mb-4 text-sm text-red-400">Your browser couldn’t save this change.</p>}
      {hydrated && (!history.length ? (
        <EmptyState framed={false} className={pop}
          art={<Image src="/nezukoloading.gif" alt="" width={384} height={384} unoptimized className="size-48 sm:size-56" />}
          title={historyPaused ? "Watch history is paused" : "Nothing watched yet"}
          description={historyPaused ? "Resume history to save new views. Continue Watching still saves your place." : "Play an episode or movie and it’ll appear here."}
          action={<div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 [&>*]:h-12 [&>*]:w-42 [&>*]:rounded-full [&>*]:px-3">
            <Link className={ctaPrimary} href="/anime/browse">Browse anime</Link>
            {pause}
          </div>}
        />
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_clamp(16rem,20vw,22rem)] lg:gap-12">
          <aside className="grid grid-cols-2 gap-2.5 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1 lg:grid-cols-1">
            <label className={`${pop} relative col-span-full`}>
              <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-zinc-400" />
              <input type="search" aria-label="Search history" placeholder="Search history" value={query} onChange={e => setQuery(e.target.value)} className={`${control} w-full pl-11 font-medium`} />
            </label>
            <button className={`${pop} ${control} col-span-full justify-between`} onClick={() => changeCollection(() => setOldest(!oldest))} aria-label={oldest ? "Oldest first, switch to newest first" : "Newest first, switch to oldest first"}>
              {oldest ? "Oldest first" : "Last watched"}
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-4 transition-transform ${oldest ? "rotate-180" : ""}`}><path d="M12 3v18m-7-7 7 7 7-7" /></svg>
            </button>
            {pause}
            <button className={`${pop} ${control} hover:text-red-400`} onClick={() => {
              if (window.confirm("Clear all watch history? Your library, watched episodes and resume points will stay.")) {
                changeCollection(() => {
                  setFailed(!removeHistory());
                  setQuery("");
                });
              }
            }}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></svg>
              Clear all
            </button>
            {historyPaused && <p role="status" className={`${pop} col-span-full px-2 text-sm text-zinc-400`}>History is paused. Continue Watching still saves your place.</p>}
          </aside>
          <div className="min-w-0 space-y-12 lg:col-start-1 lg:row-start-1">
            {!groups.size && <EmptyState framed={false} className={pop} title="No matching titles" action={<button className={ctaSecondary} onClick={() => setQuery("")}>Clear search</button>} />}
            {[...groups].map(([day, entries]) => <section key={day}>
              <h2 className="glass-in [--bubble-origin:left] mb-4 text-xl font-extrabold tracking-tight text-zinc-100 md:text-[1.75rem]">{day}</h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))] gap-4">
                {entries.map(entry => <HistoryCard key={entry.animeKey + ":" + entry.episode} entry={entry} remove={() => changeCollection(() => setFailed(!removeHistory(entry)))} />)}
              </div>
            </section>)}
          </div>
        </div>
      ))}
    </main>
  );
}
