import Image from "next/image";
import type { ExternalLink } from "@/lib/anime/types";
import { focusRing } from "@/lib/ui";
import { PlayIcon } from "./player/icons";

const ORDER = ["TRAILER", "STREAMING", "INFO", "SOCIAL"];
const LABELS: Record<string, string> = { Twitter: "X (Twitter)", iQ: "iQIYI", "Bilibili TV": "Bilibili", "Amazon Prime Video": "Prime Video" };
const labelOf = (link: ExternalLink) => LABELS[link.site] ?? link.site;

/** Where else to find a show: trailer, streaming, official site, then social. */
export function ExternalLinks({ links, className = "" }: { links: ExternalLink[]; className?: string }) {
  const rank = (link: ExternalLink) => (ORDER.indexOf(link.type ?? "") + ORDER.length) % ORDER.length;
  const seen = new Set<string>();
  const shown = [...links]
    .sort((a, b) => rank(a) - rank(b))
    // Regional pages of the same site are listed separately: one is enough.
    .filter((link) => !seen.has(labelOf(link)) && seen.add(labelOf(link)))
    .slice(0, 10);
  if (!shown.length) return null;
  return (
    <ul aria-label="Also on" className={`flex flex-wrap gap-2 ${className}`}>
      {shown.map((link) => (
        <li key={link.url}>
          <a
            href={link.url} target="_blank" rel="noopener noreferrer"
            className={`flex h-9 items-center gap-2 rounded-full border border-white/10 bg-zinc-900/60 pl-1.5 pr-3.5 text-xs font-semibold text-zinc-300 transition duration-200 hover:border-white/25 hover:bg-zinc-800/80 hover:text-white active:scale-[0.97] ${focusRing}`}
          >
            <span
              aria-hidden
              className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-white ring-1 ring-inset ring-white/15"
              style={link.color ? { backgroundColor: link.color } : undefined}
            >
              {link.type === "TRAILER" ? <PlayIcon className="h-3 w-3" />
                : link.icon ? <Image src={link.icon} alt="" width={16} height={16} referrerPolicy="no-referrer" className="h-4 w-4 object-contain" />
                : <GlobeIcon />}
            </span>
            {labelOf(link)}
          </a>
        </li>
      ))}
    </ul>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5">
      <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
    </svg>
  );
}
