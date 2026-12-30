import { focusRing } from "@/lib/ui";
import { ExternalLinkLogo } from "@/components/BrandIcons";

export function ExternalLinks({ id, idMal }: { id: number; idMal?: number | null }) {
  const links = [
    { key: "al", name: "AniList", url: `https://anilist.co/anime/${id}` },
    { key: "mal", name: "MyAnimeList", url: idMal ? `https://myanimelist.net/anime/${idMal}` : null },
  ] as const;
  return (
    <section className="border-t border-white/10 pt-4">
      <h2 className="mb-2 text-xs font-semibold text-zinc-400">External Links</h2>
      <div className="flex flex-wrap gap-2">
        {links.map(link => link.url && (
          <a key={link.key} href={link.url} target="_blank" rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900/60 px-2 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 hover:text-white ${focusRing}`}>
            <ExternalLinkLogo logoKey={link.key} />
            {link.name}
          </a>
        ))}
      </div>
    </section>
  );
}
