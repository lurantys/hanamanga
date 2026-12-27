import type { Metadata } from "next";
import { shareMetadata } from "@/lib/share/metadata";

/** The anime side is private: keep it out of search engines. */
export const metadata: Metadata = {
  ...shareMetadata("/anime", "Hana Anime", "Watch anime with Hana."),
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default function AnimeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
