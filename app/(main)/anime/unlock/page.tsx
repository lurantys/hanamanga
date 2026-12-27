import type { Metadata } from "next";
import { shareMetadata } from "@/lib/share/metadata";
import { ctaPrimary } from "@/lib/ui";
import { UnlockField } from "./unlock-field";

export const metadata: Metadata = shareMetadata("/anime/unlock", "Enter code | Hana Anime", "Hana Anime is invite-only.");

export default async function UnlockPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next, error } = await searchParams;
  return (
    <main className="flex min-h-[80dvh] items-center justify-center bg-zinc-950 px-5 pt-header">
      <form method="post" action="/api/anime/unlock" className="collection-reveal w-full max-w-sm rounded-2xl border border-white/10 bg-zinc-900/60 p-6 text-center sm:p-8">
        <h1 className="text-xl font-extrabold tracking-tight text-white">Hana Anime is invite-only</h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">Enter the code you were given. This device will remember it.</p>
        <input type="hidden" name="next" value={typeof next === "string" ? next : "/anime"} />
        <UnlockField />
        {error && <p role="alert" className="mt-3 text-sm font-medium text-red-400">That code isn’t right.</p>}
        <button type="submit" className={`${ctaPrimary} mt-4 w-full justify-center`}>Continue</button>
      </form>
    </main>
  );
}
