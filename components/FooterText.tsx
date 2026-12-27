"use client";

import Link from "next/link";
import { useSection } from "@/lib/anime/section";

export function FooterText() {
  const { section } = useSection();
  if (section === "anime") {
    return (
      <div className="max-w-xl space-y-2 text-xs leading-relaxed text-zinc-500">
        <p><span className="font-semibold text-zinc-400">Hana Anime</span> — the anime side of Hana, for invited friends.</p>
        <p>
          Hana Anime is a player only — it does not host or store any video. Episodes come from
          third-party providers at the moment you open them, and all rights remain with their
          creators and publishers.
        </p>
      </div>
    );
  }
  return (
      <div className="max-w-xl space-y-2 text-xs leading-relaxed text-zinc-500">
        <p>
          <span className="font-semibold text-zinc-400">
            Hana by Hanamanga
          </span>{" "}
          — read manga, manhwa, manhua, and webtoons online at{" "}
          <a
            href="https://hanamanga.online"
            className="text-zinc-400 transition-colors duration-200 hover:text-white"
          >
            hanamanga.online
          </a>
          .
        </p>
        <p>
          Hana is a reader app only — it does not host, store, or distribute
          any manga. All titles, chapters, and images are sourced directly
          from third-party providers at the moment you open them, and all
          rights remain with their creators and publishers.
        </p>
      </div>
  );
}

export function FooterNav() {
  const { base } = useSection();
  return (
      <nav className="flex items-center gap-4 text-sm">
        <Link
          href={`${base}/browse`}
          className="text-zinc-400 transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          Browse
        </Link>
        <Link
          href="/about"
          className="text-zinc-400 transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          About
        </Link>
        <Link
          href={`${base}/library`}
          className="text-zinc-400 transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          Library
        </Link>
      </nav>
  );
}
