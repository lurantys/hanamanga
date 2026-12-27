import type { Metadata } from "next";
import { shareMetadata } from "@/lib/share/metadata";

export const metadata: Metadata = shareMetadata("/library", "Library | Hana", "Saved titles and reading history on Hana.");

export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return children;
}
