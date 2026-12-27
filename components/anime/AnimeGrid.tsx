"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Anime } from "@/lib/anime/types";
import { ctaPrimary, focusRing } from "@/lib/ui";
import { AnimeCard } from "./AnimeCard";
import { AnimeGridSkeleton } from "./AnimeCardSkeleton";
import { EmptyState } from "@/components/EmptyState";

type AnimeGridProps = {
  /** JSON endpoint returning { data, total }; the page number is appended. */
  endpoint: string;
  initial: Anime[];
  total: number;
  errored: boolean;
  /** Text after the count, e.g. "titles · Popular". */
  summary: ReactNode;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
};

/** Infinite grid shared by Browse and Search. */
export function AnimeGrid({ endpoint, initial, total, errored, summary, emptyTitle, emptyDescription, emptyAction }: AnimeGridProps) {
  const [items, setItems] = useState(initial);
  const [page, setPage] = useState(1);
  const [resultTotal, setResultTotal] = useState(total);
  const [exhausted, setExhausted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(errored);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);
  const hasMore = !exhausted && items.length < resultTotal;

  const loadMore = useCallback(async (target: number, replace = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const res = await fetch(`${endpoint}&page=${target}`);
      const json = (await res.json()) as { data?: Anime[]; total?: number };
      if (!res.ok || !json.data) throw new Error("request failed");
      const next = json.data;
      setItems((prev) => {
        if (replace) return next;
        const keys = new Set(prev.map((item) => item.key));
        return [...prev, ...next.filter((item) => !keys.has(item.key))];
      });
      if (typeof json.total === "number") setResultTotal(json.total);
      // Providers can overestimate totals: stop at the first empty page.
      setExhausted(next.length === 0);
      setPage(target);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }, [endpoint]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading || error) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) void loadMore(page + 1); },
      { rootMargin: "800px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, error, page, loadMore]);

  if (loading && !items.length) return <AnimeGridSkeleton />;
  if (error && !items.length) {
    return (
      <EmptyState
        title="Couldn’t load titles"
        description="The catalog service is temporarily unavailable. Please try again."
        action={<button type="button" onClick={() => void loadMore(1, true)} className={ctaPrimary}>Try again</button>}
      />
    );
  }
  if (!items.length) {
    return (
      <EmptyState
        art={<Image src="/noresult.gif" alt="" width={200} height={216} unoptimized className="h-40 w-auto rounded-2xl object-cover" />}
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <>
      <p className="mb-5 text-sm text-zinc-400">{resultTotal.toLocaleString("en-US")} {summary}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {items.map((anime) => <AnimeCard key={anime.key} anime={anime} className="w-full!" />)}
      </div>
      {hasMore ? (
        <div ref={sentinelRef} className="mt-10 flex flex-col items-center gap-4">
          {loading ? <AnimeGridSkeleton count={6} /> : (
            <button
              type="button"
              onClick={() => void loadMore(page + 1)}
              className={`rounded-full border border-white/10 bg-zinc-900/60 px-6 py-2.5 text-sm font-semibold text-zinc-200 backdrop-blur-xl transition-colors duration-200 hover:border-white/25 hover:bg-zinc-800 hover:text-white ${focusRing}`}
            >
              {error ? "Retry" : "Load more"}
            </button>
          )}
        </div>
      ) : <p className="mt-10 text-center text-sm text-zinc-500">You’ve reached the end.</p>}
    </>
  );
}
