"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ErrorPage } from "@/components/ErrorPage";

export default function ChapterError() {
  const { mangaId } = useParams<{ mangaId: string }>();
  return (
    <ErrorPage
      eyebrow="Reader"
      title="Chapter unavailable"
      description="Hana couldn't open this chapter. Retry in a moment or choose a chapter from the series page."
    >
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-white/80"
      >
        Retry chapter
      </button>
      <Link
        href={`/manga/${mangaId}`}
        prefetch={false}
        className="rounded-full border border-white/15 px-6 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
      >
        All chapters
      </Link>
    </ErrorPage>
  );
}
