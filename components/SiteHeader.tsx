"use client";

import { Suspense, useLayoutEffect, useRef, useState } from "react";
import { useTargetPath } from "@/lib/pending-path";
import { AuthButton } from "./AuthButton";
import { HeaderNav } from "./HeaderNav";
import { morphHeader } from "./headerMotion";
import { SearchBar } from "./SearchBar";
import { SectionToggle } from "./SectionToggle";

const shapeFor = (path: string) => (path.startsWith("/watch/") ? "bar" : "pill");

/** Desktop header: a floating pill that opens into a full-width bar on the watch page. */
export function SiteHeader() {
  const shape = shapeFor(useTargetPath());
  const islandRef = useRef<HTMLDivElement>(null);
  // Only the first shape is rendered by React; morphHeader changes it from then on.
  const [firstShape] = useState(shape);
  useLayoutEffect(() => {
    if (islandRef.current) morphHeader(islandRef.current, shape);
  }, [shape]);

  return (
    <header className="site-header pointer-events-none fixed inset-x-0 top-0 z-40 hidden justify-center lg:flex">
      <div ref={islandRef} data-shape={firstShape} className="header-island pointer-events-auto flex shrink-0 items-center justify-between gap-6 bg-zinc-950/70 backdrop-blur-xl">
        <div className="flex shrink-0 items-center gap-6"><HeaderNav /></div>
        <div className="flex shrink-0 items-center gap-3">
          <SectionToggle />
          <Suspense fallback={null}><SearchBar /></Suspense>
          <AuthButton />
        </div>
      </div>
    </header>
  );
}
