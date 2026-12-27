"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { sectionOf } from "@/lib/anime/section";
import { setPendingPath } from "@/lib/pending-path";
import { animateCover } from "./animateCover";
import { RouteSkeleton as AnimeRouteSkeleton, type SkeletonKind as AnimeSkeletonKind } from "./anime/RouteSkeleton";
import { RouteSkeleton } from "./RouteSkeleton";

const MAX_VISIBLE_MS = 10_000;

type SkeletonKind =
  | "home"
  | "browse"
  | "search"
  | "manga"
  | "library"
  | "account"
  | "characters"
  | "login"
  | "about"
  | "reader";

function skeletonForPath(pathname: string): SkeletonKind {
  if (pathname === "/") return "home";
  if (pathname === "/browse") return "browse";
  if (pathname === "/search") return "search";
  if (pathname === "/library") return "library";
  if (pathname === "/account") return "account";
  if (pathname === "/login") return "login";
  if (pathname === "/about") return "about";
  if (pathname.startsWith("/read/")) return "reader";
  if (/^\/manga\/[^/]+\/characters\/?$/.test(pathname)) return "characters";
  if (pathname.startsWith("/manga/")) return "manga";
  return "home";
}

function animeSkeletonForPath(pathname: string): AnimeSkeletonKind {
  if (pathname.startsWith("/watch/")) return "watch";
  const page = /^\/anime\/(browse|search|library)$/.exec(pathname)?.[1];
  if (page) return page as AnimeSkeletonKind;
  return pathname === "/anime" ? "home" : "anime";
}

function currentRoute(): string {
  return window.location.pathname + window.location.search;
}

function NavigationLoaderInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams?.toString() ?? ""}`;
  const [destination, setDestination] = useState<string | null>(null);
  const [committedRoute, setCommittedRoute] = useState(routeKey);
  if (committedRoute !== routeKey) {
    // Once Next commits the destination, its route-specific loading boundary
    // can take over if more content is still streaming.
    setCommittedRoute(routeKey);
    setDestination(null);
  }

  useEffect(() => {
    setPendingPath(destination);
    // Keeps the header above the loading skeleton (see .site-header). The reader has no header.
    document.documentElement.toggleAttribute("data-navigating", destination !== null && !destination.startsWith("/read/"));
  }, [destination]);

  useEffect(() => {
    if (!destination) return;
    const timeout = window.setTimeout(() => setDestination(null), MAX_VISIBLE_MS);
    return () => window.clearTimeout(timeout);
  }, [destination]);

  useEffect(() => {
    let cancelCover: (() => void) | undefined;
    const beginNavigation = (event: MouseEvent) => {
      if (event.defaultPrevented || ("button" in event && event.button !== 0)) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      if (anchor.target && anchor.target !== "_self") return;
      // Links that switch content in place (episodes on the watch page).
      if (anchor.hasAttribute("data-in-place")) return;
      if (anchor.hasAttribute("download") || anchor.getAttribute("rel")?.includes("external")) return;

      try {
        const next = new URL(href, window.location.href);
        if (next.origin !== window.location.origin) return;
        const route = next.pathname + next.search;
        if (route === currentRoute()) return;
        setDestination(next.pathname);
        cancelCover?.();
        cancelCover = animateCover(anchor, next.pathname);
      } catch {
        // Ignore invalid or non-navigation links.
      }
    };

    // Wait for a confirmed activation. A touch pointerdown may be the start
    // of a scroll; showing the full-screen loader then interrupts the gesture.
    document.addEventListener("click", beginNavigation, true);
    return () => {
      cancelCover?.();
      document.removeEventListener("click", beginNavigation, true);
    };
  }, []);

  if (!destination) return null;
  // Held back briefly (see .animate-nav-overlay): a prefetched route commits
  // within a frame or two, and covering the page for that long only flashed
  // the skeleton between the old page and the new one.
  return (
    <>
      <div aria-hidden className="navigation-progress pointer-events-none fixed inset-x-0 top-0 z-[120] h-0.5 overflow-hidden bg-red-400/20">
        <div className="h-full w-1/3 bg-red-400" />
      </div>
      <div className="animate-nav-overlay pointer-events-none fixed inset-0 z-[100] overflow-y-auto bg-zinc-950">
        {sectionOf(destination) === "anime"
          ? <AnimeRouteSkeleton kind={animeSkeletonForPath(destination)} />
          : <RouteSkeleton kind={skeletonForPath(destination)} />}
      </div>
    </>
  );
}

export function NavigationLoader() {
  return (
    <Suspense fallback={null}>
      <NavigationLoaderInner />
    </Suspense>
  );
}
