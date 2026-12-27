import { Suspense } from "react";
import { RouteSkeleton } from "@/components/RouteSkeleton";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { SearchResults } from "@/components/SearchResults";
import { SearchField } from "@/components/SearchField";
import { EmptyState } from "@/components/EmptyState";
import { ctaPrimary } from "@/lib/ui";
import {
  fetchCachedAuthorCatalog,
  fetchCachedSearchCatalog,
} from "@/lib/catalog";
import type { Manga } from "@/lib/mangadex";
import { pathWith, shareMetadata } from "@/lib/share/metadata";
import { shareTarget } from "@/lib/share/target";

const FIRST_PAGE = 24;

type QueryParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ searchParams }: { searchParams: Promise<QueryParams> }): Promise<Metadata> {
  const path = pathWith("/search", await searchParams, ["q", "author"]);
  const target = shareTarget(path);
  return target.kind === "results" || target.kind === "author"
    ? shareMetadata(path, `${target.query} | Hana`, `Manga ${target.kind === "author" ? "by" : "matching"} ${target.query} on Hana.`)
    : shareMetadata("/search", "Search | Hana", "Find manga by title or author.");
}

export default async function SearchPage({
  searchParams,
}: { searchParams: Promise<QueryParams> }) {
  const params = await searchParams;
  return (
    <Suspense key={JSON.stringify(params)} fallback={<RouteSkeleton kind="search" />}>
      <SearchContent params={params} />
    </Suspense>
  );
}

async function SearchContent({ params }: { params: QueryParams }) {
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const rawAuthor = Array.isArray(params.author)
    ? params.author[0]
    : params.author;
  const query = rawQuery?.trim() ?? "";
  const author = rawAuthor?.trim() ?? "";

  if (!query && !author) {
    return (
      <main className="bg-zinc-950 pb-24">
        <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
          <div className="mb-8 lg:hidden">
            <SearchField />
          </div>
          <EmptyState
            art={
              <Image
                src="/conansearch.png"
                alt="Detective Conan on the case, searching the catalog"
                width={498}
                height={501}
                className="h-44 w-auto object-contain"
              />
            }
            title="Search the catalog"
            description="Type a title to discover manga from the Hana catalog."
            action={
              <Link href="/" className={`${ctaPrimary} mt-2`}>
                Back to Catalog
              </Link>
            }
          />
        </div>
      </main>
    );
  }

  let initialData: Manga[] = [];
  let total = 0;
  let errored = false;
  let authorName: string | undefined;
  let authorImageUrl: string | null | undefined;
  // Author search is AniList-only; when AniList is unreachable we silently
  // fall back to a plain title search with the same terms.
  let fellBackToTitle = false;
  try {
    if (author) {
      const pool = await fetchCachedAuthorCatalog(author);
      initialData = pool.data.slice(0, FIRST_PAGE);
      total = pool.data.length;
      authorName = pool.authorName;
      authorImageUrl = pool.authorImageUrl;
    }
  } catch {
    fellBackToTitle = true;
  }
  if (!author || fellBackToTitle) {
    try {
      const pool = await fetchCachedSearchCatalog(fellBackToTitle ? author : query);
      initialData = pool.data.slice(0, FIRST_PAGE);
      total = pool.data.length;
    } catch {
      errored = true;
    }
  }

  return (
    <main className="bg-zinc-950 pb-8 lg:pb-24">
      <div className="mx-auto max-w-7xl px-5 pt-header md:px-10">
        <h1 className="mb-1 text-2xl font-extrabold tracking-tight text-white md:text-3xl">
          Search Results
        </h1>
        <div className="mb-6 mt-4 lg:hidden">
          <SearchField initialQuery={query} />
        </div>
        <SearchResults
          key={fellBackToTitle ? `title:${author}` : author ? `author:${author}` : query}
          query={fellBackToTitle ? author : query}
          author={fellBackToTitle ? undefined : author || undefined}
          authorName={authorName}
          authorImageUrl={authorImageUrl}
          initialData={initialData}
          total={total}
          errored={errored}
        />
      </div>
    </main>
  );
}
