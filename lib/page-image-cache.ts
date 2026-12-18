"use client";

/**
 * Reader page images that are downloaded and decoded ahead of time.
 *
 * A fresh <img> for a page the browser has only *downloaded* still paints
 * blank for a few frames while it decodes, which is the flash seen on every
 * paged turn. Decoding upcoming pages with `HTMLImageElement.decode()` and
 * holding the element keeps the bitmap ready, so the reader can mount the next
 * page with `decoding="sync"` and show it in the same frame.
 */

// Decoded bitmaps are large (a 1066x1600 page is ~7 MB), so keep only a small
// window: the pages around the reader's position plus the next chapter's first.
const MAX_DECODED = 12; // Two visible, four on each side, two from the next chapter.
const decoded = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<boolean>>();

function remember(src: string, image: HTMLImageElement) {
  decoded.delete(src);
  decoded.set(src, image);
  while (decoded.size > MAX_DECODED) {
    const oldest = decoded.keys().next();
    if (oldest.done) break;
    decoded.delete(oldest.value);
  }
}

/** Whether a page can be shown without waiting for the network. */
export function isPageImageReady(src: string): boolean {
  return decoded.has(src);
}

/** Download and decode a page in the background. Resolves to whether it worked. */
export function warmPageImage(
  src: string | null | undefined,
  priority: "high" | "low" | "auto" = "low",
): Promise<boolean> {
  if (!src || typeof window === "undefined") return Promise.resolve(false);
  const ready = decoded.get(src);
  if (ready) {
    remember(src, ready);
    return Promise.resolve(true);
  }
  const inFlight = pending.get(src);
  if (inFlight) return inFlight;
  const image = new Image();
  // Must match the reader's <img> so the browser reuses the same cache entry.
  image.referrerPolicy = "no-referrer";
  image.decoding = "async";
  image.fetchPriority = priority;
  image.src = src;
  const work = image
    .decode()
    .then(() => {
      remember(src, image);
      return true;
    })
    .catch(() => false)
    .finally(() => pending.delete(src));
  pending.set(src, work);
  return work;
}
