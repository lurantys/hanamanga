import { SeasonBadge } from "@/components/anime/SeasonBadge";
import { AnimeTitleArt } from "@/components/anime/AnimeHeroTitle";
import { Adaptations } from "@/components/Adaptations";
import { cache, Suspense } from "react";
import Image from "next/image";
import { GenreTags, Studio } from "@/components/anime/AnimeMetadata";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { AnimeRow } from "@/components/anime/AnimeRow";
import { RelatedRow } from "@/components/anime/RelatedRow";
import { EpisodeList } from "@/components/anime/EpisodeList";
import { Backdrop, isBackdrop } from "@/components/HeroArtwork";
import { ExternalLinks } from "@/components/anime/ExternalLinks";
import { ExpandableDescription } from "@/components/anime/ExpandableDescription";
import { LibraryButton } from "@/components/anime/LibraryButton";
import { WatchCta } from "@/components/anime/WatchCta";
import { fetchAnimeByKey, withBackdrop } from "@/lib/anime/catalog";
import { ANIME_NOT_FOUND, animeMetadata } from "@/lib/anime/metadata";
import { ratingBadgeClass, ratingTier } from "@/lib/rating";
import { getEpisodes } from "@/lib/anime/stream";
import { cleanDescription, formatLabel, isMovie, rating10, slimAnime, statusLabel, truncate, type Anime } from "@/lib/anime/types";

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

const loadEpisodes = cache(getEpisodes);

async function AvailableCount({ anime }: { anime: Anime }) {
  const episodes = await loadEpisodes(anime);
  return episodes.length ? `${episodes.length.toLocaleString("en-US")} available` : "TBA";
}

async function Episodes({ anime }: { anime: Anime }) {
  const episodes = await loadEpisodes(anime);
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
  const headerImage = anime.bannerUrl ?? anime.coverUrl;
  const season = [anime.season && anime.season[0] + anime.season.slice(1).toLowerCase(), anime.seasonYear].filter(Boolean).join(" ");
  const date = anime.startDate;
  const premiere = date?.year && date.month
    ? new Date(Date.UTC(date.year, date.month - 1, date.day || 1)).toLocaleDateString("en-US", {
        month: "short", day: date.day ? "numeric" : undefined, year: "numeric", timeZone: "UTC",
      })
    : season || anime.startYear;
  const facts = [
    ["Premiere", premiere],
    ["Format", format],
    ["Episodes", anime.episodes || (isMovie(anime) ? 1 : (
      <Suspense fallback="…"><AvailableCount anime={anime} /></Suspense>
    ))],
    ["Duration", anime.duration && `${anime.duration} min`],
    ["Source", anime.source?.replace(/_/g, " ").toLowerCase()],
    ["Fans", anime.popularity?.toLocaleString("en-US")],
  ] as const;

  return (
    <main data-anime-details className="bg-zinc-950 pb-24">
      <div className="relative h-[34dvh] min-h-[260px] w-full overflow-hidden md:h-[46dvh] md:min-h-[320px]">
        {headerImage
          ? isBackdrop(headerImage)
            ? <Backdrop src={headerImage} className="opacity-75" />
            : <Image src={headerImage} alt="" priority fill sizes="100vw" referrerPolicy="no-referrer" className="object-cover object-top opacity-75" />
          : <div className="absolute inset-0 bg-zinc-900" />}
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/65 via-zinc-950/35 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/55 to-zinc-950/15" />
      </div>

      <div className="relative z-20 mx-auto -mt-44 grid max-w-lg gap-y-5 px-5 md:-mt-52 md:max-w-5xl md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-10 md:px-10">
        <div data-cover-slot className="relative mx-auto aspect-[2/3] w-[48vw] max-w-[220px] overflow-hidden rounded-xl bg-zinc-900 shadow-2xl ring-1 ring-white/10 md:w-full md:max-w-none">
          {anime.coverUrl ? (
            <Image src={anime.coverUrl} alt={anime.title} fill sizes="(min-width: 768px) 224px, 48vw" referrerPolicy="no-referrer" className="object-cover" />
          ) : (
            <span className="flex h-full items-center justify-center p-4 text-center text-sm text-zinc-400">{anime.title}</span>
          )}
        </div>
        <div className="min-w-0 space-y-5 md:col-start-2 md:row-span-2 md:row-start-1">
          <h1 className="text-center text-3xl font-extrabold tracking-tight text-white drop-shadow-lg md:text-left md:text-4xl lg:text-5xl">
            <AnimeTitleArt title={anime.title} logo={anime.logoUrl} className="mx-auto h-24 w-full max-w-xs object-contain md:mx-0 md:h-28 md:max-w-sm md:object-left" />
          </h1>
          <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
            <span className={`rounded-md px-2.5 py-1 text-sm font-bold ${badge}`}>{rating ? `${rating.toFixed(1)} / 10` : "New"}</span>
            <SeasonBadge anime={anime} />
            <span className="rounded-md border border-white/15 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-zinc-200">{statusLabel(anime.status)}</span>
          </div>
          <div className="flex flex-wrap justify-center gap-3 md:justify-start">
            <WatchCta anime={card} />
            <LibraryButton anime={card} />
          </div>
          {description && <ExpandableDescription text={description} className="max-w-2xl text-sm leading-relaxed text-zinc-300" />}
          {anime.genres.length > 0 && <div className="flex flex-wrap justify-center gap-1.5 md:justify-start"><GenreTags anime={anime} /></div>}
          <ExternalLinks id={anime.id} idMal={anime.idMal} />
        </div>
        <aside aria-label="Anime details" className="self-start md:col-start-1 md:row-start-2">
          <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <Studio anime={anime} />
            <dl className="space-y-2 text-xs">
              {facts.map(([name, value]) => value ? (
                <div key={name} className="flex justify-between gap-2">
                  <dt className="text-zinc-400">{name}</dt>
                  <dd className="text-right capitalize text-zinc-200">{value}</dd>
                </div>
              ) : null)}
            </dl>
          </div>
        </aside>
      </div>

      <div className="relative z-10 mx-auto mt-12 max-w-5xl px-5 md:px-10">
        <section aria-label={isMovie(anime) ? "Movie" : "Episodes"}><Suspense fallback={<EpisodesLoading movie={isMovie(anime)} />}><Episodes anime={anime} /></Suspense></section>

        <Adaptations target="manga" items={anime.adaptations} />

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
