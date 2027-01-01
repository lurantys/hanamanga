"use client";

import Image from "next/image";
import Link from "next/link";
import { useTargetPath } from "@/lib/pending-path";
import { sectionOf, useAnimeUnlocked, useSection } from "@/lib/anime/section";

const LINKS = [
  { path: "", label: "Home" },
  { path: "/browse", label: "Browse" },
  { path: "/library", label: "Library" },
];

/** Wordmark and links for whichever side of Hana is open. */
export function HeaderNav() {
  const { section, base, pathname } = useSection();
  const unlocked = useAnimeUnlocked();
  const showHistory = sectionOf(useTargetPath()) === "anime";
  return (
    <>
      <Link href={base || "/"} className="-translate-y-0.5 flex h-12 items-center gap-2" aria-label={section === "anime" ? "Hana Anime home" : "Hana home"}>
        <Image src="/logo-v2.png" alt="Hana" width={48} height={48} className="h-12 w-12 rounded-xl object-contain" />
        <span className="header-wordmark font-heading text-xl font-bold leading-none text-zinc-50 md:text-2xl">Hana</span>
      </Link>
      <nav aria-label="Main" className="hidden h-12 items-center gap-5 text-sm font-medium leading-none text-zinc-300 lg:flex">
        {(unlocked || section === "anime" ? [...LINKS, { path: "/history", label: "History" }] : LINKS).map(({ path, label }) => {
          const history = path === "/history";
          const href = history ? "/anime/history" : `${base}${path}` || "/";
          const active = pathname === href;
          const link = (
            <Link
              key={label}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`relative transition-colors duration-200 after:absolute after:inset-x-0 after:-bottom-1.5 after:h-0.5 after:origin-left after:rounded-full after:bg-red-500 after:transition-transform after:duration-200 hover:text-white hover:after:scale-x-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                active ? "text-zinc-50 after:scale-x-100" : "after:scale-x-0"
              }`}
            >
              {label}
            </Link>
          );
          if (!history) return link;
          return (
            <span key={label} inert={!showHistory} className="header-history" data-open={showHistory}>
              {link}
            </span>
          );
        })}
      </nav>
    </>
  );
}
