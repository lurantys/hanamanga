import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnimeRow } from "@/components/anime/AnimeRow";
import { Footer } from "@/components/Footer";
import { MobileTabBar } from "@/components/MobileTabBar";
import { WatchExperience } from "@/components/anime/WatchExperience";
import { fetchAnimeByKey } from "@/lib/anime/catalog";
import { getEpisodes } from "@/lib/anime/stream";
import { slimAnime } from "@/lib/anime/types";

type Props = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

const load = async (params: Props["params"]) => fetchAnimeByKey(decodeURIComponent((await params).id)).catch(() => null);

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
        {!!anime.relations?.length && <AnimeRow title="Related" anime={anime.relations} />}
        {!!anime.recommendations?.length && <AnimeRow title="More Like This" anime={anime.recommendations} />}
      </div>
      <Footer />
      <MobileTabBar />
      <div aria-hidden className="h-[calc(6rem+env(safe-area-inset-bottom))] lg:hidden" />
    </>
  );
}
