import { AnimeGridSkeleton } from "./AnimeCardSkeleton";
import { HeroLoading } from "@/components/HeroLoading";
import { AnimeRowLoading } from "./AnimeRowLoading";

export type SkeletonKind = "home" | "browse" | "search" | "anime" | "library" | "watch";

function Block({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`motion-safe:animate-pulse rounded-xl bg-zinc-800/80 ${className}`} />;
}

function CardGrid({ count = 12 }: { count?: number }) {
  return <AnimeGridSkeleton count={count} />;
}

function HomeSkeleton() {
  return (
    <main aria-label="Loading home page" aria-busy="true" className="min-h-screen bg-zinc-950 pb-24">
      <HeroLoading />
      <div className="relative z-10 -mt-6 space-y-10 md:-mt-16">
        <AnimeRowLoading />
      </div>
    </main>
  );
}

function BrowseSkeleton() {
  return (
    <main aria-label="Loading browse page" aria-busy="true" className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <div className="mb-6"><Block className="h-8 w-36" /><Block className="mt-1 h-5 w-80 max-w-full" /></div>
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <Block className="h-10 w-80 max-w-full rounded-full" />
          <Block className="h-10 w-32 rounded-full" />
          <Block className="h-10 w-32 rounded-full" />
          <Block className="h-10 w-24 rounded-full" />
        </div>
        <Block className="mb-5 h-5 w-48" />
        <CardGrid />
      </div>
    </main>
  );
}

function SearchSkeleton() {
  return (
    <main aria-label="Loading search results" aria-busy="true" className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <Block className="mb-1 h-8 w-56" />
        <Block className="mb-6 mt-4 h-[54px] w-full rounded-full lg:hidden" />
        <Block className="mb-5 h-5 w-64 max-w-full" />
        <CardGrid />
      </div>
    </main>
  );
}

function AnimeSkeleton() {
  return (
    <main aria-label="Loading anime page" aria-busy="true" className="min-h-screen bg-zinc-950 pb-24">
      <Block className="h-[34dvh] min-h-[260px] rounded-none bg-gradient-to-t from-zinc-950 to-zinc-800 md:h-[46dvh] md:min-h-[320px]" />
      <div className="relative z-10 mx-auto -mt-44 max-w-lg px-5 md:hidden">
        <div className="flex flex-col items-center text-center">
          <div data-cover-slot className="bg-zinc-800 motion-safe:animate-pulse aspect-[2/3] w-[48vw] max-w-[220px] rounded-[14px]" />
          <Block className="mx-auto mt-5 h-7 w-2/3 max-w-sm rounded-md" />
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Block className="h-7 w-20 rounded-full" />
            <Block className="h-7 w-24 rounded-full" />
            <Block className="h-7 w-20 rounded-full" />
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Block className="h-11 w-32 rounded-xl" />
            <Block className="h-11 w-36 rounded-xl" />
          </div>
        </div>
        <div className="mx-auto mt-6 space-y-2 rounded-2xl border border-white/[0.06] p-4">
          {Array.from({ length: 6 }, (_, index) => <Block key={index} className={`h-4 ${index === 5 ? "w-3/4" : "w-full"}`} />)}
          <Block className="mt-3 h-4 w-20" />
        </div>
        <div className="mt-5 flex flex-wrap justify-center gap-1.5">
          {Array.from({ length: 4 }, (_, index) => <Block key={index} className="h-7 w-20 rounded-full" />)}
        </div>
        <div className="mx-auto mt-6 space-y-3 rounded-2xl border border-white/[0.06] px-4 py-4">
          <Block className="h-5 w-48" /><Block className="h-5 w-32" />
        </div>
      </div>

      <div className="relative z-10 mx-auto -mt-52 hidden max-w-5xl px-10 md:block">
        <div className="flex items-start gap-10">
          <div data-cover-slot className="bg-zinc-800 motion-safe:animate-pulse aspect-[2/3] w-56 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-5 pb-2">
            <Block className="h-11 w-3/4 max-w-xl rounded-md" />
            <div className="flex flex-wrap gap-2">
              <Block className="h-7 w-20 rounded-md" />
              <Block className="h-7 w-24 rounded-md" />
              <Block className="h-7 w-20 rounded-md" />
              <Block className="h-7 w-24 rounded-md" />
            </div>
            <div className="flex flex-wrap gap-3">
              <Block className="h-11 w-32 rounded-xl" />
              <Block className="h-11 w-36 rounded-xl" />
            </div>
            <Block className="h-px w-full rounded-none" />
            <Block className="h-20 max-w-2xl rounded-xl" />
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: 5 }, (_, index) => <Block key={index} className="h-7 w-20 rounded-full" />)}
            </div>
            <div className="space-y-3 pt-1">
              <Block className="h-5 w-48 rounded-md" />
              <Block className="h-5 w-32 rounded-md" />
            </div>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-auto mt-12 max-w-5xl px-5 md:px-10">
        <div className="mb-5 flex items-baseline gap-3">
          <Block className="h-6 w-36 rounded-md" />
          <Block className="h-4 w-32 rounded-md bg-zinc-900" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => <Block key={index} className="aspect-video rounded-xl" />)}
        </div>
      </div>
    </main>
  );
}

function LibrarySkeleton() {
  return (
    <main aria-label="Loading library" aria-busy="true" className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <div className="mb-6"><Block className="h-8 w-40" /><Block className="mt-1 h-5 w-72 max-w-full" /></div>
        <div className="flex flex-wrap items-center gap-3">
          <Block className="h-11 min-w-0 flex-1 basis-56 rounded-full" />
          <Block className="h-11 w-72 max-w-full rounded-full" />
          <Block className="h-11 w-36 rounded-full" />
        </div>
        <div className="mt-8 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 12 }, (_, index) => <div key={index}><Block className="aspect-[2/3] rounded-lg" /><Block className="mt-2 h-5 w-4/5" /><Block className="mt-1 h-4 w-2/5" /></div>)}
        </div>
      </div>
    </main>
  );
}

function WatchSkeleton() {
  return (
    <main aria-label="Loading episode" aria-busy="true" className="min-h-screen bg-zinc-950 pb-24">
      <div className="border-b border-white/10">
        <div className="mx-auto flex max-w-[1680px] items-center gap-3 px-3 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-5">
          <Block className="h-9 w-9 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-1.5"><Block className="h-4 w-56 max-w-full rounded-md" /><Block className="h-3 w-24 rounded-md" /></div>
          <Block className="h-9 w-9 shrink-0 rounded-lg" /><Block className="h-9 w-9 shrink-0 rounded-lg" />
        </div>
      </div>
      <div className="mx-auto grid max-w-[1680px] gap-6 sm:px-5 sm:pt-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <Block className="aspect-video w-full rounded-none bg-zinc-900 sm:rounded-2xl" />
          <div className="space-y-3 px-5 pt-6 sm:px-0"><Block className="h-7 w-2/3 rounded-md" /><Block className="h-4 w-full rounded-md" /><Block className="h-4 w-4/5 rounded-md" /></div>
        </div>
        <div className="hidden space-y-2 lg:block">{Array.from({ length: 7 }, (_, i) => <Block key={i} className="h-[74px]" />)}</div>
      </div>
    </main>
  );
}

export function RouteSkeleton({ kind }: { kind: SkeletonKind }) {
  if (kind === "home") return <HomeSkeleton />;
  if (kind === "browse") return <BrowseSkeleton />;
  if (kind === "search") return <SearchSkeleton />;
  if (kind === "library") return <LibrarySkeleton />;
  if (kind === "watch") return <WatchSkeleton />;
  return <AnimeSkeleton />;
}
