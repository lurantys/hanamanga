import { AnimeCardSkeleton } from "./AnimeCardSkeleton";

export function AnimeRowLoading({ title }: { title?: string }) {
  const tightHeader = title === "Trending Now";
  return (
    <section aria-label={title ? `Loading ${title}` : "Loading anime rows"} aria-busy="true">
      {title ? (
        <h2 className={`${tightHeader ? "mb-1" : "mb-3"} px-5 text-lg font-bold tracking-tight text-zinc-100 md:px-10`}>
          {title}
        </h2>
      ) : (
        <div aria-hidden className="mx-5 mb-3 h-7 w-40 rounded bg-zinc-800 md:mx-10" />
      )}
      <div className={`flex gap-4 overflow-hidden px-5 py-2 md:px-10 md:pb-9 ${tightHeader ? "md:pt-3" : "md:pt-9"}`}>
        {Array.from({ length: 8 }, (_, index) => (
          <AnimeCardSkeleton key={index} />
        ))}
      </div>
    </section>
  );
}
