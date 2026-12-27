"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatLabel, rating10, statusLabel, type Anime } from "@/lib/anime/types";

type SearchLiveResultsProps = {
  query: string;
  onPick: () => void;
};

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 px-2 py-1.5">
          <div className="h-14 w-10 shrink-0 animate-pulse rounded-md bg-zinc-800" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="h-3 w-3/4 animate-pulse rounded-full bg-zinc-800" />
            <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-zinc-800/70" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SearchLiveResults({ query, onPick }: SearchLiveResultsProps) {
  const [resolvedQuery, setResolvedQuery] = useState<string | null>(null);
  const [data, setData] = useState<Anime[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    fetch(`/api/anime/search?q=${encodeURIComponent(q)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (controller.signal.aborted) return;
        setResolvedQuery(q);
        if (!json?.data) {
          setFailed(true);
          setData([]);
          return;
        }
        setFailed(false);
        setData(json.data);
      })
      .catch((error) => {
        if (error?.name === "AbortError" || controller.signal.aborted) return;
        setResolvedQuery(q);
        setFailed(true);
        setData([]);
      });
    return () => controller.abort();
  }, [query]);

  if (query.trim().length < 2) {
    return (
      <div className="px-2 py-6 text-center">
        <p className="text-sm font-medium text-zinc-500">
          Type at least 2 characters to search.
        </p>
      </div>
    );
  }

  if (resolvedQuery !== query.trim() || data === null) {
    return <ListSkeleton />;
  }

  if (failed) {
    return (
      <div className="px-2 py-6 text-center">
        <p className="text-sm font-medium text-red-300">
          Search is unavailable right now.
        </p>
      </div>
    );
  }

  if (!data.length) {
    return (
      <div className="px-2 py-6 text-center">
        <p className="text-sm font-medium text-zinc-300">
          No results for “{query}”
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          Check the spelling or try another title.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="max-h-[55vh] space-y-0.5 overflow-y-auto pr-1">
        {data.slice(0, 8).map((anime) => {
          const rating = rating10(anime);
          const coverSrc = anime.coverUrl;
          return (
            <Link
              key={anime.key}
              href={`/anime/${anime.key}`}
              prefetch={false}
              onClick={onPick}
              aria-label={`${anime.title}. Open detail page.`}
              className="group flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-zinc-800/70"
            >
              <div className="relative aspect-[2/3] h-14 w-auto shrink-0 overflow-hidden rounded-md bg-zinc-800">
                {coverSrc ? (
                  <Image
                    src={coverSrc}
                    alt=""
                    fill
                    sizes="40px"
                    referrerPolicy="no-referrer"
                    className="object-cover"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-zinc-200">
                  {anime.title}
                </p>
                <p className="mt-0.5 truncate text-xs text-zinc-500">
                  {rating > 0 ? `${rating.toFixed(1)} · ` : ""}
                  {[formatLabel(anime.format), statusLabel(anime.status)].filter(Boolean).join(" · ")}
                  {anime.seasonYear ? ` · ${anime.seasonYear}` : ""}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      {data.length > 0 && (
        <div className="mt-2 border-t border-white/5 pt-2">
          <Link
            href={`/anime/search?q=${encodeURIComponent(query)}`}
            onClick={onPick}
            className="flex items-center justify-between rounded-xl px-2 py-2 text-sm font-semibold text-red-300 transition-colors hover:bg-zinc-800/70 hover:text-red-200"
          >
            <span className="truncate">See all results for “{query}”</span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4 shrink-0"
              aria-hidden
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
          </Link>
        </div>
      )}
    </div>
  );
}
