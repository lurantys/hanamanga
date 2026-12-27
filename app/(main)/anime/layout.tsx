import type { Metadata } from "next";

/** The anime side is private: keep it out of search engines. */
export const metadata: Metadata = {
  title: "Hana Anime",
  description: "Watch anime with Hana.",
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default function AnimeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
