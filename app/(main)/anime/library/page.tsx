import type { Metadata } from "next";
import { LibraryView } from "@/components/anime/LibraryView";

export const metadata: Metadata = { title: "Library | Hana Anime" };

export default function LibraryPage() {
  return <LibraryView />;
}
