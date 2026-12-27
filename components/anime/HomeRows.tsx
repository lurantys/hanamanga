"use client";

import type { ReactNode } from "react";
import { useHydrated } from "@/lib/anime/use-hydrated";
import { AnimeRowLoading } from "./AnimeRowLoading";

/** Mounts the rows together once local history is readable, so nothing jumps. */
export function HomeRows({ children }: { children: ReactNode }) {
  return useHydrated() ? children : <AnimeRowLoading />;
}
