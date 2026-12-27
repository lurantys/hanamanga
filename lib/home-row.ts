import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { MangaListResult } from "./mangadex";

// The build starts with an empty Next data cache. Keep the last successful
// public AniList rows outside it so a throttled build cannot erase them.
export async function homeRow(
  name: "trending" | "JP" | "KR" | "CN",
  load: () => Promise<MangaListResult>,
): Promise<MangaListResult> {
  const dir = join(process.env.HANA_SNAPSHOT_DIR || join(process.cwd(), ".data", "manga"), "home");
  const path = join(dir, name + ".json");
  let result: MangaListResult;
  try {
    result = await load();
    if (!result.data.length) throw new Error("Empty AniList homepage row");
  } catch (error) {
    const saved = await readFile(path, "utf8").then((text) => JSON.parse(text)).catch(() => null);
    if (Array.isArray(saved?.data) && saved.data.length) return saved;
    throw error;
  }
  try {
    await mkdir(dir, { recursive: true });
    const temp = path + "." + crypto.randomUUID() + ".tmp";
    await writeFile(temp, JSON.stringify(result));
    await rename(temp, path);
  } catch {
    // A read-only filesystem must not discard a successful API response.
  }
  return result;
}
