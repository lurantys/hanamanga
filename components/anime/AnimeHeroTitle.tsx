"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchJsonCached } from "@/lib/api-fetch";
import type { Anime } from "@/lib/anime/types";
import { focusRing } from "@/lib/ui";

export function AnimeHeroTitle({ anime }: { anime: Anime }) {
  const [logo, setLogo] = useState(anime.logoUrl);


  // Older saved titles may predate logo support. Both layouts share this request.
  useEffect(() => {
    if (anime.logoUrl) return;
    let active = true;
    fetchJsonCached<Anime>(`/api/anime/title?key=${encodeURIComponent(anime.key)}`).then(title => {
      if (active && title?.logoUrl) setLogo(title.logoUrl);
    });
    return () => { active = false; };
  }, [anime.key, anime.logoUrl]);

  return (
    <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-white drop-shadow-[0_3px_12px_rgba(0,0,0,0.7)] md:text-5xl lg:text-6xl">
      <Link href={`/anime/${anime.key}`} prefetch={false} className={`inline-block max-w-full align-middle ${focusRing}`}>
        <AnimeTitleArt title={anime.title} logo={logo} className="h-[clamp(5.5rem,25vw,8.125rem)] w-[min(72vw,19.5rem)] object-contain md:h-[clamp(6.25rem,14.5dvh,9.75rem)] md:w-[min(41vw,450px)] md:object-left" />
      </Link>
    </h1>
  );
}


export function AnimeTitleArt({ title, logo, className }: { title: string; logo?: string | null; className: string }) {
  const [failed, setFailed] = useState<string>();
  if (!logo || failed === logo) return <span className="line-clamp-2">{title}</span>;
  return (
    <Image
      src={logo}
      alt={title}
      width={500}
      height={200}
      unoptimized
      loading="eager"
      fetchPriority="high"
      referrerPolicy="no-referrer"
      onError={() => setFailed(logo)}
      className={className}
    />
  );
}
