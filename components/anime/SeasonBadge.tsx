import type { Anime } from "@/lib/anime/types";

function seasonLabel(title: string) {
  const season = title.match(/\b(?:season\s+(\d+)|(\d+)(?:st|nd|rd|th) season|final season)\b/i);
  const part = title.match(/\bpart\s+(\d+)\b/i);
  const arc = title.split(/:\s+|\s+[-–—]\s+/).at(-1)?.match(/^(.+? Arc)\b/i)?.[1];
  const number = season?.[1] ?? season?.[2];
  const label = number ? `Season ${number}` : season ? "Final Season" : arc;
  return [label, part && `Part ${part[1]}`].filter(Boolean).join(" · ");
}

export function SeasonBadge({ anime, pill = false }: { anime: Anime; pill?: boolean }) {
  if (anime.format === "MOVIE") return null;
  const label = seasonLabel(anime.title) || seasonLabel(anime.romaji ?? "");
  if (!label) return null;
  return (
    <span className={`border border-rose-400/35 bg-rose-950/70 py-1 text-xs font-semibold uppercase tracking-wide text-rose-200 backdrop-blur-md ${pill ? "rounded-full px-3" : "rounded-md px-2.5"}`}>
      {label}
    </span>
  );
}
