import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { AnimeRow } from "@/components/anime/AnimeRow";
import { RelatedRow } from "@/components/anime/RelatedRow";
import { EpisodeList } from "@/components/anime/EpisodeList";
import { Backdrop, isBackdrop } from "@/components/HeroArtwork";
import { ExternalLinks } from "@/components/anime/ExternalLinks";
import { ExpandableDescription } from "@/components/anime/ExpandableDescription";
import { LibraryButton } from "@/components/anime/LibraryButton";
import { StarRating } from "@/components/StarRating";
import { WatchCta } from "@/components/anime/WatchCta";
import { fetchAnimeByKey, withBackdrop } from "@/lib/anime/catalog";
import { ANIME_NOT_FOUND, animeMetadata } from "@/lib/anime/metadata";
import { ratingBadgeClass, ratingTextClass, ratingTier } from "@/lib/rating";
import { getEpisodes } from "@/lib/anime/stream";
import { cleanDescription, formatLabel, isMovie, rating10, slimAnime, statusLabel, truncate, type Anime, type ExternalLink } from "@/lib/anime/types";

type Props = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

const load = async (params: Props["params"]) => fetchAnimeByKey(decodeURIComponent((await params).id))
  .then((anime) => anime && withBackdrop(anime)).catch(() => null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const anime = await load(params);
  if (!anime) return ANIME_NOT_FOUND;
  return animeMetadata(`/anime/${anime.key}`, `${anime.title} | Hana`,
    truncate(anime.description) || `Watch ${anime.title} on Hana.`);
}

const LABEL = "text-[11px] font-semibold uppercase tracking-widest text-zinc-500";
const CHIP = "rounded-full border border-white/10 bg-zinc-800/60 font-medium text-zinc-200 transition-colors duration-200 hover:bg-zinc-700/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

function Studio({ anime }: { anime: Anime }) {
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

async function Episodes({ anime }: { anime: Anime }) {
  const episodes = await getEpisodes(anime);
  const movie = isMovie(anime);
  return (
    <>
      <div className="mb-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-xl font-bold tracking-tight text-white">{movie ? "Movie" : "Episodes"}</h2>
        {!movie && episodes.length > 0 && (
          <span className="text-sm text-zinc-500">
            {episodes.length.toLocaleString("en-US")} {episodes.length === 1 ? "episode" : "episodes"}
          </span>
        )}
      </div>
      {episodes.length ? (
        <EpisodeList animeKey={anime.key} coverUrl={anime.bannerUrl ?? anime.coverUrl} episodes={episodes} movie={movie} />
      ) : (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 px-6 py-12 text-center">
          <p className="text-sm text-zinc-400">
            {anime.status === "NOT_YET_RELEASED" ? "This one hasn’t aired yet." : movie ? "This movie isn’t available yet." : "No episodes listed yet."}
          </p>
        </div>
      )}
    </>
  );
}

function EpisodesLoading({ movie }: { movie: boolean }) {
  return (
    <div aria-label={movie ? "Loading movie" : "Loading episodes"} aria-busy="true">
      <h2 className="mb-5 text-xl font-bold tracking-tight text-white">{movie ? "Movie" : "Episodes"}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: movie ? 1 : 6 }, (_, i) => <div key={i} className="aspect-video rounded-xl bg-zinc-800/80 motion-safe:animate-pulse" />)}
      </div>
    </div>
  );
}

export default async function AnimePage({ params }: Props) {
  const anime = await load(params);
  if (!anime) notFound();

  const rating = rating10(anime);
  const badge = rating ? ratingBadgeClass[ratingTier(rating)] : "bg-zinc-500/15 text-zinc-300";
  const description = cleanDescription(anime.description);
  const format = formatLabel(anime.format);
  const card = slimAnime(anime);
  const trailer = anime.trailerSite === "youtube" && anime.trailerId ? `https://www.youtube.com/watch?v=${anime.trailerId}` : null;
  const headerImage = anime.bannerUrl ?? anime.coverUrl;
  const season = [anime.season && anime.season[0] + anime.season.slice(1).toLowerCase(), anime.seasonYear].filter(Boolean).join(" ");
  const facts = [
    season || null,
    anime.duration ? `${anime.duration} min` : null,
    anime.source && anime.source !== "ORIGINAL" ? `${anime.source.replace(/_/g, " ").toLowerCase()} adaptation` : null,
    anime.popularity ? `${anime.popularity.toLocaleString("en-US")} fans` : null,
  ].filter(Boolean) as string[];

  const genres = anime.genres.map((genre) => (
    <Link key={genre} href={`/anime/browse?genres=${encodeURIComponent(genre)}`} prefetch={false} className={`${CHIP} px-3 py-1 text-xs hover:border-red-400/40`}>
      {genre}
    </Link>
  ));
  const links: ExternalLink[] = [
    ...(trailer ? [{ site: "Trailer", url: trailer, type: "TRAILER", color: "#ef4444" }] : []),
    ...(anime.externalLinks ?? []),
  ];

  return (
    <main data-anime-details className="bg-zinc-950 pb-24">
      <div className="relative h-[34dvh] min-h-[260px] w-full overflow-hidden md:h-[46dvh] md:min-h-[320px]">
        {headerImage
          ? isBackdrop(headerImage)
            ? <Backdrop src={headerImage} className="opacity-40" />
            : <Image src={headerImage} alt="" priority fill sizes="100vw" referrerPolicy="no-referrer" className="object-cover object-top opacity-40" />
          : <div className="absolute inset-0 bg-zinc-900" />}
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/70 to-zinc-950/30" />
      </div>

      {/* Mobile */}
      <div className="relative z-20 mx-auto -mt-44 max-w-lg px-5 md:hidden">
        <div className="flex flex-col items-center text-center">
          <div data-cover-slot className="relative shrink-0 overflow-hidden rounded-[14px] bg-zinc-900 shadow-[0_24px_64px_rgba(0,0,0,0.65),0_8px_24px_rgba(0,0,0,0.5)] ring-1 ring-white/10">
            {anime.coverUrl ? (
              <Image src={anime.coverUrl} alt={anime.title} width={360} height={540} sizes="48vw" referrerPolicy="no-referrer" className="aspect-[2/3] w-[48vw] max-w-[220px] object-cover" />
            ) : (
              <span className="flex aspect-[2/3] w-[48vw] max-w-[220px] items-center justify-center p-4 text-center text-sm text-zinc-500">{anime.title}</span>
            )}
            <div className="pointer-events-none absolute inset-0 rounded-[14px] ring-1 ring-inset ring-white/10" />
          </div>
          <h1 className="mx-auto mt-5 max-w-sm text-[26px] font-extrabold leading-tight tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)]">{anime.title}</h1>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs font-bold backdrop-blur-md ${badge}`}>
              {rating ? <><StarRating sizeClass="h-3 w-3" className={ratingTextClass[ratingTier(rating)]} />{rating.toFixed(1)}</> : "New"}
            </span>
            {[statusLabel(anime.status), format].filter(Boolean).map((text) => (
              <span key={text} className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-xs font-semibold uppercase tracking-wide text-zinc-100 backdrop-blur-md">{text}</span>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <WatchCta anime={card} />
            <LibraryButton anime={card} />
          </div>
        </div>
        {description && (
          <div className="mx-auto mt-6 rounded-2xl border border-white/[0.06] bg-white/[0.04] p-4">
            <ExpandableDescription text={description} className="text-left text-sm leading-relaxed text-zinc-300" />
          </div>
        )}
        {genres.length > 0 && <div className="mt-5 flex flex-wrap justify-center gap-1.5">{genres}</div>}
        <div className="mx-auto mt-6 space-y-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-4 py-4 text-center">
          <Studio anime={anime} />
          <ExternalLinks links={links} className="justify-center" />
          <p className="text-sm text-zinc-400">{facts.join(" · ")}</p>
        </div>
      </div>

      {/* Desktop */}
      <div className="relative z-20 mx-auto -mt-52 hidden max-w-5xl px-10 md:block">
        <div className="flex items-start gap-10">
          <div data-cover-slot className="relative aspect-[2/3] w-56 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl shadow-zinc-950/70 ring-1 ring-white/10">
            {anime.coverUrl ? (
              <Image src={anime.coverUrl} alt={anime.title} fill sizes="224px" referrerPolicy="no-referrer" className="object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center p-4 text-center text-sm text-zinc-500">{anime.title}</span>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-5 pb-2">
            <h1 className="text-4xl font-extrabold tracking-tight text-white lg:text-5xl">{anime.title}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-sm font-bold ${badge}`}>{rating ? `${rating.toFixed(1)} / 10` : "New"}</span>
              {[statusLabel(anime.status), format].filter(Boolean).map((text) => (
                <span key={text} className="rounded-md border border-white/15 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-zinc-200">{text}</span>
              ))}
              <span className="text-sm text-zinc-400">{facts.join(" · ")}</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <WatchCta anime={card} />
              <LibraryButton anime={card} />
            </div>
            <div className="border-t border-white/[0.06]" />
            {description && <ExpandableDescription text={description} className="max-w-2xl text-sm leading-relaxed text-zinc-300" />}
            {genres.length > 0 && <div className="flex flex-wrap gap-1.5">{genres}</div>}
            <div className="space-y-3">
              <Studio anime={anime} />
              <ExternalLinks links={links} />
            </div>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-auto mt-12 max-w-5xl px-5 md:px-10">
        <section aria-label={isMovie(anime) ? "Movie" : "Episodes"}><Suspense fallback={<EpisodesLoading movie={isMovie(anime)} />}><Episodes anime={anime} /></Suspense></section>

        {!!anime.characters?.length && (
          <section aria-label="Characters" className="mt-14">
            <h2 className="mb-5 text-xl font-bold tracking-tight text-white">Characters</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {anime.characters.slice(0, 12).map((c) => (
                <div key={c.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-zinc-900/60 p-2 pr-3 transition-colors duration-200 hover:border-white/25">
                  <div className="relative h-14 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
                    {c.imageUrl && <Image src={c.imageUrl} alt="" fill sizes="44px" referrerPolicy="no-referrer" className="object-cover" />}
                  </div>
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-200">{c.name}</p>
                    {c.voiceActor && <p className="mt-0.5 truncate text-[11px] text-zinc-500">{c.voiceActor}</p>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="mx-auto mt-14 max-w-7xl space-y-8">
        <RelatedRow anime={anime} />
        {!!anime.recommendations?.length && <AnimeRow title="More Like This" anime={anime.recommendations} />}
      </div>
    </main>
  );
}
