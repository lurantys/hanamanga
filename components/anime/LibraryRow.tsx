"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { EMPTY, getFinished, getLibrary, getProgressList, subscribe, watchStatusOf } from "@/lib/anime/storage";
import { focusRing } from "@/lib/ui";
import { AnimeRow } from "./AnimeRow";

/** Saved titles that have not been started. */
export function LibraryRow() {
  const library = useSyncExternalStore(subscribe, getLibrary, () => EMPTY.library);
  const progress = useSyncExternalStore(subscribe, getProgressList, () => EMPTY.progress);
  const finished = useSyncExternalStore(subscribe, getFinished, () => EMPTY.finished);
  const toWatch = library.filter((a) => !progress.some((p) => p.animeKey === a.key) && watchStatusOf(a, Boolean(finished[a.key]), false) === "to_watch");
  if (!toWatch.length) return null;
  return (
    <AnimeRow
      title="To Watch"
      anime={toWatch}
      headerRight={
        <Link href="/anime/library" aria-label="View your library" className={`rounded text-xs font-semibold text-zinc-400 transition-colors duration-200 hover:text-white ${focusRing}`}>
          View all
        </Link>
      }
    />
  );
}
