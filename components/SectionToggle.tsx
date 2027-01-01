"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Segments } from "./Segments";
import { startTransition, useEffect, useOptimistic } from "react";
import { useAnimeUnlocked, useSection, type Section } from "@/lib/anime/section";
import { focusRing } from "@/lib/ui";

const LAST_SECTION = "hana:section";
const SECTIONS: { id: Section; label: string }[] = [{ id: "manga", label: "Manga" }, { id: "anime", label: "Anime" }];

/** Browse goes to Browse and Library to Library; anything else goes to the other home. */
function counterpart(pathname: string, to: Section): string {
  const page = /^(?:\/anime)?\/(browse|library)$/.exec(pathname)?.[1];
  const base = to === "anime" ? "/anime" : "";
  return page ? `${base}/${page}` : base || "/";
}

/** Manga | Anime switch. Hidden from anyone who hasn't unlocked the anime side. */
export function SectionToggle({ className = "" }: { className?: string }) {
  const { section, pathname } = useSection();
  const unlocked = useAnimeUnlocked();
  const router = useRouter();
  const [selected, select] = useOptimistic(section);
  if (!unlocked) return null;
  return (
    <nav aria-label="Switch between manga and anime" className={className}>
      <Segments className="grid h-9 grid-cols-2 rounded-full border border-white/10 bg-zinc-900/60 p-1 text-xs font-semibold leading-none">
        {SECTIONS.map(({ id, label }) => (
          <Link
            key={id}
            href={counterpart(pathname, id)}
            prefetch={false}
            aria-current={selected === id ? "true" : undefined}
            onNavigate={(event) => {
              event.preventDefault();
              if (id === selected) return;
              try { window.localStorage.setItem(LAST_SECTION, id); } catch { /* Storage may be disabled. */ }
              startTransition(() => {
                select(id);
                router.push(counterpart(pathname, id));
              });
            }}
            className={`relative flex items-center justify-center rounded-full px-3 transition-colors duration-200 ${focusRing} ${selected === id ? "text-zinc-950" : "text-zinc-400 hover:text-white"}`}
          >
            {label}
          </Link>
        ))}
      </Segments>
    </nav>
  );
}

/** Reopening Hana starts on the side that was used last. */
export function ResumeSection() {
  const router = useRouter();
  const { pathname } = useSection();
  const unlocked = useAnimeUnlocked();
  useEffect(() => {
    if (!unlocked || window.sessionStorage.getItem(LAST_SECTION)) return;
    window.sessionStorage.setItem(LAST_SECTION, "1");
    if (pathname === "/" && window.localStorage.getItem(LAST_SECTION) === "anime") router.replace("/anime");
  }, [pathname, router, unlocked]);
  return null;
}

/** Phones have no header pill, so the switch sits at the top of the main pages. */
export function MobileSectionToggle() {
  const { pathname } = useSection();
  if (!/^(\/|(\/anime)?\/(browse|library)|\/anime)$/.test(pathname)) return null;
  return <SectionToggle className="absolute! right-4 top-[calc(0.7rem+env(safe-area-inset-top))] z-30 w-36 lg:hidden" />;
}
