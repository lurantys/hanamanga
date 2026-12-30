"use client";

import Image from "next/image";
import Link from "next/link";
import type { Adaptation } from "@/lib/adaptations";
import { useAnimeUnlocked } from "@/lib/anime/section";
import { formatLabel } from "@/lib/anime/types";
import { focusRing } from "@/lib/ui";
import { Carousel } from "./Carousel";

type Props = { items?: Adaptation[]; target: "anime" | "manga" };

export function Adaptations({ items, target }: Props) {
  const unlocked = useAnimeUnlocked();
  const anime = target === "anime";
  if (!items?.length || (anime && !unlocked)) return null;

  return (
    <div className="mt-5 text-left">
      <Carousel compact title="Related Media" ariaLabel={anime ? "Related anime" : "Related manga"}>
        {items.map((item) => (
          <Link key={item.id} href={`/${target}/al:${item.id}`} prefetch={false}
            className={`group flex w-72 max-w-[90%] shrink-0 snap-start items-center gap-3 rounded-xl border border-white/10 bg-white/[0.035] p-2 transition hover:bg-white/[0.08] ${focusRing}`}>
            <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-md bg-zinc-800">
              {item.cover && <Image src={item.cover} alt="" fill sizes="56px" className="object-cover" />}
            </div>
            <div className="min-w-0">
              <p className="my-1 line-clamp-2 text-sm font-semibold leading-tight text-zinc-100">{item.title}</p>
              <p className="text-xs text-zinc-400">{[anime ? formatLabel(item.format) : "Manga", item.year].filter(Boolean).join(" · ")}</p>
            </div>
          </Link>
        ))}
      </Carousel>
    </div>
  );
}
