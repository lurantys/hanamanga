"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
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
  if (!unlocked) return null;
  return (
    <nav aria-label="Switch between manga and anime" className={`relative grid h-9 grid-cols-2 rounded-full border border-white/10 bg-zinc-900/60 p-1 text-xs font-semibold leading-none ${className}`}>
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-zinc-100 transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)]"
        style={{ transform: `translateX(${section === "anime" ? 100 : 0}%)` }}
      />
      {SECTIONS.map(({ id, label }) => (
        <Link
          key={id}
          href={counterpart(pathname, id)}
          prefetch={false}
          aria-current={section === id ? "true" : undefined}
          onClick={(event) => {
            window.localStorage.setItem(LAST_SECTION, id);
            if (id === section) event.preventDefault();
          }}
          className={`relative flex items-center justify-center rounded-full px-3 transition-colors duration-200 ${focusRing} ${section === id ? "text-zinc-950" : "text-zinc-400 hover:text-white"}`}
        >
          {label}
        </Link>
      ))}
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
