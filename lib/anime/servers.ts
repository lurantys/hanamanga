/**
 * Provider and server names as Hana shows them. Every provider is a flower and
 * its servers are numbered, so raw CDN ids never reach the interface.
 */
const FLOWERS: Record<string, { name: string; kanji: string }> = {
  kickassanime: { name: "Sakura", kanji: "桜" },
  anikoto: { name: "Tsubaki", kanji: "椿" },
  icarus: { name: "Fuji", kanji: "藤" },
  consumet: { name: "Ajisai", kanji: "紫" },
  test: { name: "Tane", kanji: "種" },
};
const SPARE = [
  { name: "Ume", kanji: "梅" }, { name: "Kiku", kanji: "菊" }, { name: "Botan", kanji: "牡" },
  { name: "Hasu", kanji: "蓮" }, { name: "Ran", kanji: "蘭" }, { name: "Sumire", kanji: "菫" },
];

export function flowerFor(provider: string): { name: string; kanji: string } {
  const known = FLOWERS[provider.toLowerCase()];
  if (known) return known;
  let hash = 0;
  for (const char of provider) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return SPARE[hash % SPARE.length];
}
