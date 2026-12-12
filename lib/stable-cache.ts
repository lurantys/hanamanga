import { unstable_cache } from "next/cache";

type CacheOptions = Parameters<typeof unstable_cache>[2];

/**
 * `unstable_cache` whose entries survive deploys.
 *
 * Next keys every entry on `cb.toString()` plus the key parts. In a production
 * build that source is minified (`async function E(t,e){…(0,y.parseMangaId)…}`)
 * and the one-letter names change whenever the module or its imports change,
 * so a deploy silently orphaned the whole data cache: every manga then had to
 * be refetched from AniList at once, which tripped its 30 requests/minute
 * limit. Here the key is the key parts alone, so they must be unique per
 * cached function, and bumping their version (`-v3`) is now the only way to
 * drop old entries when a cached function's result shape changes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors unstable_cache's own signature
export function stableCache<T extends (...args: any[]) => Promise<any>>(
  cb: T,
  keyParts: string[],
  options?: CacheOptions,
): T {
  const named = ((...args: Parameters<T>) => cb(...args)) as T;
  const stableSource = `hana-stable-cache:${keyParts.join(",")}`;
  Object.defineProperty(named, "toString", { value: () => stableSource });
  return unstable_cache(named, keyParts, options);
}
