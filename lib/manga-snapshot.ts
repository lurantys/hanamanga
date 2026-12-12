import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Manga } from "./mangadex";

/**
 * Last-known-good catalog manga, kept on disk so they survive restarts and
 * deploys (deploy.sh only runs `git reset --hard`, which leaves ignored files).
 *
 * AniList allows this server 30 requests a minute. When it throttles us, a
 * manga page whose catalog entry is not in memory used to fail with a 500;
 * with a snapshot it renders the copy from the last successful fetch.
 */
const SNAPSHOT_DIR =
  process.env.HANA_SNAPSHOT_DIR?.trim() || join(process.cwd(), ".data", "manga");
// The same entry is remembered on every page render; rewriting its file each
// time would be wasted disk I/O.
const REWRITE_AFTER_MS = 6 * 60 * 60 * 1000;
const lastWritten = new Map<string, number>();
const LAST_WRITTEN_LIMIT = 5000;

// Route params sometimes still arrive URL-encoded ("al%3A123"); key both
// spellings to one file.
function canonicalId(id: string): string {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

function snapshotFile(id: string): string {
  return join(SNAPSHOT_DIR, `${encodeURIComponent(canonicalId(id))}.json`);
}

export function saveMangaSnapshot(id: string, manga: Manga): void {
  if (!id || !manga?.title) return;
  const now = Date.now();
  const previous = lastWritten.get(canonicalId(id));
  if (previous !== undefined && now - previous < REWRITE_AFTER_MS) return;
  if (lastWritten.size >= LAST_WRITTEN_LIMIT) lastWritten.clear();
  lastWritten.set(canonicalId(id), now);
  const file = snapshotFile(id);
  const temp = `${file}.${process.pid}.${now}.tmp`;
  void mkdir(SNAPSHOT_DIR, { recursive: true })
    .then(() => writeFile(temp, JSON.stringify(manga)))
    .then(() => rename(temp, file))
    .catch(() => {
      lastWritten.delete(canonicalId(id));
    });
}

export async function readMangaSnapshot(id: string): Promise<Manga | null> {
  if (!id) return null;
  try {
    const manga = JSON.parse(await readFile(snapshotFile(id), "utf8")) as Manga | null;
    if (!manga || typeof manga !== "object" || !manga.title) return null;
    return manga.id === id ? manga : { ...manga, id };
  } catch {
    return null;
  }
}
