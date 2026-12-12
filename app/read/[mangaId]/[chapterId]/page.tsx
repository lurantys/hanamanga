import type { Metadata } from "next";
import { headers } from "next/headers";
import { Reader } from "@/components/Reader";
import { buildReaderProps } from "@/lib/reader-data";
import { fetchCatalogManga } from "@/lib/catalog";
import { truncate } from "@/lib/mangadex";
import { withLowAniListPriority } from "@/lib/anilist";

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
    const manga = await withLowAniListPriority(() => fetchCatalogManga(mangaId, { withStats: false }));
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
  // Temporary: reader renders cost AniList quota; log who requests them.
  const h = await headers();
  console.log(
    `[read] ${new Date().toISOString()} ${h.get("next-router-prefetch") ? "prefetch" : h.get("rsc") ? "nav" : "page"} ${mangaId}/${chapterId} ip=${(h.get("cf-connecting-ip") ?? "").replace(/[.:][^.:]+$/, ".x")} ref=${(h.get("referer") ?? "-").replace(/^https?:\/\/[^/]+/, "").slice(0, 60)} site=${h.get("sec-fetch-site") ?? "-"} lang=${(h.get("accept-language") ?? "-").slice(0, 12)} cookies=${h.get("cookie") ? "y" : "n"} ${(h.get("user-agent") ?? "").slice(0, 160)}`,
  );
  const parsedChapter = typeof chapter === "string" && chapter.trim() !== ""
    ? Number(chapter) : undefined;
  const chapterNumber = parsedChapter !== undefined && Number.isFinite(parsedChapter)
    ? parsedChapter : undefined;
  // `alt=1` is set by the reader when Atsu images fail in the browser.
  const skipAtsu = alt === "1";
  const props = await withLowAniListPriority(() =>
    buildReaderProps(mangaId, chapterId, chapterNumber, { skipAtsu }),
  );
  return (
    <Reader
      key={`${props.mangaId}/${props.currentChapterId}/${props.source}`}
      {...props}
      triedAlternate={skipAtsu}
    />
  );
}
