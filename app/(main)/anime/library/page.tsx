import type { Metadata } from "next";
import { LibraryView } from "@/components/anime/LibraryView";
import { animePageMetadata } from "@/lib/anime/metadata";

export const metadata: Metadata = animePageMetadata("/anime/library", "watchlist");

export default function LibraryPage() {
  return <LibraryView />;
}
