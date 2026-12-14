"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { MangaRowLoading } from "./MangaRowLoading";

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function HomeRows({ children }: { children: ReactNode }) {
  const { dataReady } = useAuth();
  // Local-only guests can have dataReady on the server, where the reading
  // stores still return empty snapshots. Mount all rows together on the client.
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  if (!hydrated || !dataReady) return <MangaRowLoading />;
  return children;
}
