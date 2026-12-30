import { Suspense } from "react";
import { AnimeRow } from "@/components/anime/AnimeRow";
import { AnimeRowLoading } from "@/components/anime/AnimeRowLoading";
import { ContinueRow } from "@/components/anime/ContinueRow";
import { HeroLoading } from "@/components/HeroLoading";
import { HeroSpotlight } from "@/components/anime/HeroSpotlight";
import { HomeRows } from "@/components/anime/HomeRows";
import { LibraryRow } from "@/components/anime/LibraryRow";
import { getMovies, getPopular, getThisSeason, getTopRated, getTrending, withBackdrop } from "@/lib/anime/catalog";
import { slimAnime, type AnimeListResult } from "@/lib/anime/types";

// Catalog reads are cached in lib/anime/tmdb.ts and lib/anime/anilist.ts.
export const dynamic = "force-dynamic";

const ROWS = [
  { title: "Trending Now", load: getTrending },
  { title: "This Season", load: getThisSeason },
  { title: "All-Time Popular", load: getPopular },
  { title: "Top Rated", load: getTopRated },
  { title: "Movies", load: getMovies },
];

async function Row({ title, load }: { title: string; load: () => Promise<AnimeListResult> }) {
  const anime = await load().then((r) => r.data).catch(() => []);
  if (anime.length) return <AnimeRow title={title} anime={anime} />;
  return (
    <section aria-label={title}>
      <h2 className="mb-3 px-5 text-lg font-bold tracking-tight text-zinc-100 md:px-10">{title}</h2>
      <p className="px-5 py-4 text-sm text-zinc-500 md:px-10">Couldn’t load this row right now. Please try again in a moment.</p>
    </section>
  );
}

async function Hero() {
  const trending = await getTrending().then((r) => r.data).catch(() => []);
  // The top title nearly always has TMDB artwork; if not, one with a banner.
  const top = trending[0] && await withBackdrop(trending[0]);
  const pick = top?.bannerUrl ? top : trending.find((a) => a.bannerUrl) ?? top;
  if (!pick) {
    return (
      <section className="flex min-h-[50dvh] items-center justify-center bg-zinc-950 px-6">
        <p className="text-center text-sm text-zinc-500">The catalog is busy right now. Refresh in a few seconds.</p>
      </section>
    );
  }
  return <HeroSpotlight initial={slimAnime(pick)} />;
}

export default function Home() {
  return (
    <main className="relative bg-zinc-950">
      <h1 className="sr-only">Hana Anime — discover and watch anime</h1>
      <Suspense fallback={<HeroLoading anime />}><Hero /></Suspense>
      <div className="relative z-10 -mt-6 space-y-10 pb-24 md:-mt-16">
        <HomeRows>
          <ContinueRow />
          <LibraryRow />
          {ROWS.map((row) => (
            <Suspense key={row.title} fallback={<AnimeRowLoading title={row.title} />}><Row {...row} /></Suspense>
          ))}
        </HomeRows>
      </div>
    </main>
  );
}
