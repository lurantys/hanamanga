// Only proxy AniList manga artwork. Never accept an arbitrary upstream URL.
export function mangaArtPath(src: string): string | null {
  const match = /^https:\/\/s4\.anilist\.co(\/file\/anilistcdn\/media\/manga\/(?:banner|cover\/(?:small|medium|large))\/[\w-]+\.(?:jpg|jpeg|png|webp))$/.exec(src);
  return match?.[1] ?? null;
}

export function aniListArtwork(url?: string | null): string | null {
  return url && /^https:\/\/s\d+\.anilist\.co\/file\/anilistcdn\/media\/manga\//.test(url) ? url : null;
}
