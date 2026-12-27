import { Suspense } from "react";
import { fetchFranchise } from "@/lib/anime/anilist";
import type { Anime } from "@/lib/anime/types";
import { AnimeRow } from "./AnimeRow";

async function Franchise({ anime }: { anime: Anime }) {
  const related = await fetchFranchise(anime);
  return <AnimeRow title="Related" anime={related} />;
}

/** Every season of the story, not only the ones next to this title. */
export function RelatedRow({ anime }: { anime: Anime }) {
  if (!anime.relations?.length) return null;
  return (
    <Suspense fallback={<AnimeRow title="Related" anime={anime.relations} />}>
      <Franchise anime={anime} />
    </Suspense>
  );
}
