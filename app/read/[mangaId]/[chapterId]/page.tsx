import type { Metadata } from "next";
import { Reader } from "@/components/Reader";
import { buildReaderProps } from "@/lib/reader-data";
import { fetchCatalogManga } from "@/lib/catalog";
import { truncate } from "@/lib/mangadex";

type ReadPageProps = {
  params: Promise<{ mangaId: string; chapterId: string }>;
  searchParams: Promise<{ chapter?: string | string[]; alt?: string | string[] }>;
};

// Provider data remains cached for five minutes; chapter hints are read per request.
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: ReadPageProps): Promise<Metadata> {
  const { mangaId } = await params;
  try {
    const manga = await fetchCatalogManga(mangaId, { withStats: false });
    return {
      title: `${manga.title} | Hana`,
      description: manga.description ? truncate(manga.description, 160) : undefined,
    };
  } catch {
    return { title: "Reader | Hana" };
  }
}

export default async function ReadPage({ params, searchParams }: ReadPageProps) {
  const { mangaId, chapterId } = await params;
  const { chapter, alt } = await searchParams;
  const parsedChapter = typeof chapter === "string" && chapter.trim() !== ""
    ? Number(chapter) : undefined;
  const chapterNumber = parsedChapter !== undefined && Number.isFinite(parsedChapter)
    ? parsedChapter : undefined;
  // `alt=1` is set by the reader when Atsu images fail in the browser.
  const skipAtsu = alt === "1";
  const props = await buildReaderProps(mangaId, chapterId, chapterNumber, { skipAtsu });
  return (
    <Reader
      key={`${props.mangaId}/${props.currentChapterId}/${props.source}`}
      {...props}
      triedAlternate={skipAtsu}
    />
  );
}
