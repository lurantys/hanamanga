"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { mangaArtPath } from "@/lib/manga-art";

type Props = Omit<ImageProps, "src"> & { src: string; fallback?: string | null };

export default function MangaImage({ src, fallback, ...props }: Props) {
  return <Artwork key={src} src={src} fallback={fallback} {...props} />;
}

function Artwork({ src, fallback, onError, alt, ...props }: Props) {
  const [index, setIndex] = useState(0);
  const sources = [src, ...(fallback && fallback !== src ? [fallback] : [])].flatMap((url) => {
    const path = mangaArtPath(url);
    return path ? [url, "/api/manga-art?path=" + encodeURIComponent(path)] : [url];
  });
  return (
    <Image
      {...props}
      alt={alt}
      src={sources[index] ?? src}
      onError={(event) => {
        if (index + 1 < sources.length) setIndex(index + 1);
        else onError?.(event);
      }}
    />
  );
}
