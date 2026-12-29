import Link from "next/link";
import type { Anime } from "@/lib/anime/types";

const LABEL = "text-[11px] font-semibold uppercase tracking-widest text-zinc-500";
const CHIP = "rounded-full border border-white/10 bg-zinc-800/60 font-medium text-zinc-200 transition-colors duration-200 hover:bg-zinc-700/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

export function Studio({ anime }: { anime: Anime }) {
  if (!anime.studio) return null;
  return (
    <p className="text-sm text-zinc-200">
      <span className={`${LABEL} mr-2`}>Studio</span>
      {anime.studioId ? (
        <Link
          href={`/anime/search?studio=${anime.studioId}`}
          prefetch={false}
          aria-label={`View anime by ${anime.studio}`}
          className="rounded-sm underline decoration-white/20 underline-offset-4 transition-colors hover:text-white hover:decoration-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          {anime.studio}
        </Link>
      ) : anime.studio}
    </p>
  );
}

export function GenreTags({ anime }: { anime: Anime }) {
  return anime.genres.map((genre) => (
    <Link key={genre} href={`/anime/browse?genres=${encodeURIComponent(genre)}`} prefetch={false} className={`${CHIP} px-3 py-1 text-xs hover:border-red-400/40`}>
      {genre}
    </Link>
  ));
}
