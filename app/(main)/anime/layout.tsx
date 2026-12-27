import type { Metadata } from "next";
import { animePageMetadata } from "@/lib/anime/metadata";

export const metadata: Metadata = animePageMetadata("/anime", "anime");

export default function AnimeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
