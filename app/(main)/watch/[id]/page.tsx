import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnimeRow } from "@/components/anime/AnimeRow";
import { RelatedRow } from "@/components/anime/RelatedRow";
import { WatchExperience } from "@/components/anime/WatchExperience";
import { fetchAnimeByKey, withBackdrop } from "@/lib/anime/catalog";
import { getEpisodes } from "@/lib/anime/stream";
import { slimAnime } from "@/lib/anime/types";

type Props = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

const load = async (params: Props["params"]) => fetchAnimeByKey(decodeURIComponent((await params).id))
  .then((anime) => anime && withBackdrop(anime)).catch(() => null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const anime = await load(params);
  return { title: `${anime ? `Watch ${anime.title}` : "Not found"} | Hana Anime` };
}

export default async function WatchPage({ params }: Props) {
  const anime = await load(params);
  if (!anime) notFound();
  return (
    <>
      <WatchExperience anime={slimAnime(anime)} episodes={await getEpisodes(anime)} />
      <div className="mx-auto w-full max-w-[1680px] space-y-8 py-12 sm:py-14">
        <RelatedRow anime={anime} />
        {!!anime.recommendations?.length && <AnimeRow title="More Like This" anime={anime.recommendations} />}
      </div>
    </>
  );
}
