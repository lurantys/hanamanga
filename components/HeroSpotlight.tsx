import { getManga, getManhua, getTrending, getWebtoons, pickHero } from "@/lib/read";
import { HeroSpotlightClient } from "./HeroSpotlightClient";

export async function HeroSpotlight() {
  const trending = await getTrending().catch(() => null);
  let picked = pickHero(trending?.data ?? []);
  // These calls share the homepage rows' React cache entries.
  for (const row of [getManga, getWebtoons, getManhua]) {
    if (picked) break;
    picked = pickHero(await row(18).catch(() => []));
  }
  // Continue Reading and the library can render even if every public row fails.
  return <HeroSpotlightClient initial={picked} />;
}
