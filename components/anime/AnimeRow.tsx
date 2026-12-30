import type { ReactNode } from "react";
import { slimAnime, type Anime } from "@/lib/anime/types";
import { AnimeCard } from "./AnimeCard";
import { Carousel } from "@/components/Carousel";

export function AnimeRow({ title, anime, headerRight }: { title: string; anime: Anime[]; headerRight?: ReactNode }) {
  return (
    <Carousel tightHeader={title === "Trending Now"} title={title} ariaLabel={title} headerRight={headerRight}>
      {anime.map((item) => <AnimeCard key={item.key} anime={slimAnime(item)} />)}
    </Carousel>
  );
}
