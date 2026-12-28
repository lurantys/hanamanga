"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { isAnimeUnlocked } from "./unlocked";

export type Section = "manga" | "anime";

export const sectionOf = (pathname: string): Section =>
  /^\/(anime|watch)(\/|$)/.test(pathname) ? "anime" : "manga";

/** Which side of Hana this page belongs to, and the start of its links. */
export function useSection(): { section: Section; base: "" | "/anime"; pathname: string } {
  const pathname = usePathname();
  const section = sectionOf(pathname);
  return { section, base: section === "anime" ? "/anime" : "", pathname };
}

const subscribe = () => () => {};
const isDev = process.env.NODE_ENV !== "production";

/** True once this browser has been let into the anime side (see proxy.ts). */
export function useAnimeUnlocked(): boolean {
  return useSyncExternalStore(subscribe, isAnimeUnlocked, () => isDev);
}
