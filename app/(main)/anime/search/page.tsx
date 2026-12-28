import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AnimeGrid } from "@/components/anime/AnimeGrid";
import { EmptyState } from "@/components/EmptyState";
import { RouteSkeleton } from "@/components/anime/RouteSkeleton";
import { SearchField } from "@/components/SearchField";
import { fetchStudioAnime, parseStudioId, searchAnime } from "@/lib/anime/catalog";
import { animeMetadata, animePageMetadata } from "@/lib/anime/metadata";
import { slimAnime } from "@/lib/anime/types";
import { pathWith } from "@/lib/share/metadata";
import { shareTarget } from "@/lib/share/target";
import { ctaPrimary, ctaSecondary } from "@/lib/ui";

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) => ((Array.isArray(value) ? value[0] : value) ?? "").trim();

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }): Promise<Metadata> {
  const params = await searchParams;
  const studio = parseStudioId(one(params.studio));
  if (studio) {
    const name = (await fetchStudioAnime(studio).catch(() => null))?.name;
    if (name) return animeMetadata(`/anime/search?studio=${studio}`, `${name} | Hana`, `Anime by ${name} on Hana.`);
  }
  const path = pathWith("/anime/search", params, ["q"]);
  const target = shareTarget(path);
  return target.kind === "anime-results"
    ? animeMetadata(path, `${target.query} | Hana`, `Anime matching ${target.query} on Hana.`)
    : animePageMetadata("/anime/search", "anime-search");
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const query = one(params.q);
  const studio = parseStudioId(one(params.studio));
  return (
    <Suspense key={studio ? `studio:${studio}` : query} fallback={<RouteSkeleton kind="search" />}>
      {studio ? <StudioContent id={studio} /> : <SearchContent query={query} />}
    </Suspense>
  );
}

const EMPTY_ACTION = <><Link href="/anime" className={ctaPrimary}>Back to Home</Link><Link href="/anime/browse" className={ctaSecondary}>Browse</Link></>;

async function StudioContent({ id }: { id: number }) {
  const result = await fetchStudioAnime(id).catch(() => null);
  return (
    <main className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <h1 className="mb-1 text-2xl font-extrabold tracking-tight text-white md:text-3xl">{result?.name ?? "Studio"}</h1>
        <div className="mb-6 mt-4 lg:hidden"><SearchField /></div>
        <AnimeGrid
          endpoint={`/api/anime/search?studio=${id}`}
          initial={result?.data.map(slimAnime) ?? []}
          total={result?.total ?? 0}
          totalKnown={false}
          errored={!result}
          summary="Anime by this studio · Most popular first"
          emptyTitle="No anime found for this studio"
          emptyDescription="It may not have any titles in the Hana catalog yet."
          emptyAction={EMPTY_ACTION}
        />
      </div>
    </main>
  );
}

async function SearchContent({ query }: { query: string }) {
  if (!query) {
    return (
      <main className="bg-zinc-950 pb-24">
        <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
          <div className="mb-8 lg:hidden"><SearchField /></div>
          <EmptyState
            art={<Image src="/conansearch.png" alt="" width={498} height={501} className="h-44 w-auto object-contain" />}
            title="Search the catalog"
            description="Type a title to discover anime from the Hana catalog."
            action={<Link href="/anime" className={ctaPrimary}>Back to Home</Link>}
          />
        </div>
      </main>
    );
  }

  const result = await searchAnime(query, 24).catch(() => null);
  return (
    <main className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <h1 className="mb-1 text-2xl font-extrabold tracking-tight text-white md:text-3xl">Search Results</h1>
        <div className="mb-6 mt-4 lg:hidden"><SearchField initialQuery={query} /></div>
        <AnimeGrid
          endpoint={`/api/anime/search?q=${encodeURIComponent(query)}`}
          initial={result?.data.map(slimAnime) ?? []}
          total={result?.total ?? 0}
          errored={!result}
          summary={<>{result?.total === 1 ? "result" : "results"} for <span className="font-semibold text-zinc-200">“{query}”</span></>}
          emptyTitle={`Nothing found for “${query}”`}
          emptyDescription="Try a different title, or check your spelling."
          emptyAction={EMPTY_ACTION}
        />
      </div>
    </main>
  );
}
