import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnimeRow } from "@/components/anime/AnimeRow";
import { RelatedRow } from "@/components/anime/RelatedRow";
import { WatchExperience } from "@/components/anime/WatchExperience";
import { fetchAnimeByKey, withBackdrop } from "@/lib/anime/catalog";
import { ANIME_NOT_FOUND, animeMetadata } from "@/lib/anime/metadata";
import { watchLogo } from "@/lib/anime/id-map";
import { getEpisodes } from "@/lib/anime/stream";
import { slimAnime, truncate, watchTitle } from "@/lib/anime/types";
import { pathWith } from "@/lib/share/metadata";
import { shareTarget } from "@/lib/share/target";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const dynamic = "force-dynamic";

const load = async (params: Props["params"]) => fetchAnimeByKey(decodeURIComponent((await params).id))
  .then((anime) => anime && withBackdrop(anime)).catch(() => null);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const anime = await load(params);
  if (!anime) return ANIME_NOT_FOUND;
  const path = pathWith(`/watch/${anime.key}`, await searchParams, ["episode"]);
  const target = shareTarget(path);
  const title = watchTitle(anime, target.kind === "episode" ? target.number : 1);
  return animeMetadata(path, `${title} | Hana`, truncate(anime.description) || `Watch ${anime.title} on Hana.`);
}

export default async function WatchPage({ params }: Props) {
  const anime = await load(params);
  if (!anime) notFound();
  const [episodes, logoUrl] = await Promise.all([getEpisodes(anime), anime.logoUrl ?? watchLogo(anime.id)]);
  return (
    <>
      <WatchExperience anime={{ ...slimAnime(anime), studioId: anime.studioId, logoUrl }} episodes={episodes} />
      <div className="mx-auto w-full max-w-[1680px] space-y-8 py-12 sm:py-14">
        <RelatedRow anime={anime} />
        {!!anime.recommendations?.length && <AnimeRow title="More Like This" anime={anime.recommendations} />}
      </div>
    </>
  );
}
