import { Suspense } from "react";
import type { Metadata } from "next";
import { AnimeGrid } from "@/components/anime/AnimeGrid";
import { BrowseFilters } from "@/components/anime/BrowseFilters";
import { RouteSkeleton } from "@/components/anime/RouteSkeleton";
import { filterParams, parseFilters, SORTS } from "@/lib/anime/browse";
import { browse } from "@/lib/anime/browse-catalog";
import { animeMetadata, animePageMetadata } from "@/lib/anime/metadata";
import { GENRES } from "@/lib/anime/types";
import { pathWith } from "@/lib/share/metadata";
import { shareTarget } from "@/lib/share/target";

type Params = Record<string, string | string[] | undefined>;

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }): Promise<Metadata> {
  const path = pathWith("/anime/browse", await searchParams, ["genres", "genre"]);
  const target = shareTarget(path);
  if (target.kind !== "anime-genre") return animePageMetadata("/anime/browse", "anime-browse");
  const genres = target.genres.join(" & ");
  return animeMetadata(path, `${genres} Anime | Hana`, `Browse ${genres} anime series and movies on Hana.`);
}

export default async function BrowsePage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  return (
    <Suspense key={JSON.stringify(params)} fallback={<RouteSkeleton kind="browse" />}>
      <BrowseContent params={params} />
    </Suspense>
  );
}

async function BrowseContent({ params }: { params: Params }) {
  const filters = parseFilters(params);
  const result = await browse(filters, 1).catch(() => null);
  const query = filterParams(filters).toString();

  return (
    <main className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <header className="mb-6">
          <h1 className="text-2xl font-extrabold tracking-tight text-white md:text-3xl">Browse</h1>
          <p className="mt-1 text-sm text-zinc-400">Explore the catalog by rating, popularity, or genre.</p>
        </header>
        <BrowseFilters filters={filters} genreOptions={GENRES} />
        <AnimeGrid
          key={query}
          endpoint={`/api/anime/browse?${query}`}
          initial={result?.data ?? []}
          total={result?.total ?? 0}
          errored={!result}
          summary={
            <>
              titles{filters.genres.length > 0 && <> in <span className="font-semibold text-zinc-200">{filters.genres.join(" + ")}</span></>}
              {" · "}
              <span className="font-semibold text-zinc-200">{SORTS.find((s) => s.key === filters.sort)?.label}</span>
            </>
          }
          emptyTitle="Nothing here yet"
          emptyDescription="Try a different genre, status, or sort order."
        />
      </div>
    </main>
  );
}
