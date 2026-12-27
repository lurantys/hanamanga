/**
 * Checks whether anime streams can be fetched from the machine it runs on.
 * Read-only: resolves one episode, then downloads one segment per server.
 * Run by .github/workflows/probe-anime.yml on the Oracle server.
 */
import { readMediaUrl, type MediaRequest } from "../lib/anime/access";
import { http2Get, readStream } from "../lib/anime/http2-request";
import { getPlayback } from "../lib/anime/stream";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function get(url: string, media: MediaRequest) {
  const headers: Record<string, string> = { "User-Agent": media.ua || UA };
  if (media.referer) headers.Referer = media.referer;
  if (media.origin) headers.Origin = media.origin;
  const res = await http2Get(url, { headers });
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  return readStream(res.body);
}

async function probe(link: string): Promise<string> {
  const media = readMediaUrl(new URL(link, "http://localhost").searchParams)!;
  let url = media.url;
  for (let depth = 0; depth < 4; depth++) {
    const started = performance.now();
    const body = await get(url, media);
    const text = body.subarray(0, 7).toString() === "#EXTM3U" ? body.toString() : null;
    if (!text) {
      const seconds = (performance.now() - started) / 1000;
      return `ok  ${(body.length / 1e6).toFixed(1)} MB at ${((body.length * 8) / 1e6 / seconds).toFixed(0)} Mbps`;
    }
    const next = text.split("\n").find((line) => line.trim() && !line.startsWith("#"));
    if (!next) throw new Error("empty playlist");
    url = new URL(next.trim(), url).toString();
  }
  throw new Error("playlist nested too deep");
}

async function main() {
  let ok = 0;
  for (const [key, episode] of [["al:16498", 1], ["al:21", 1100]] as const) {
    const { tracks } = await getPlayback(key, episode, true);
    for (const source of tracks[0].sources) {
      const result = await Promise.race([
        probe(source.url),
        new Promise<string>((_, reject) => setTimeout(() => reject(new Error("timed out")), 25_000)),
      ]).catch((error: Error) => `FAILED  ${error.message}`);
      if (result.startsWith("ok")) ok++;
      console.log(`${key} E${episode}  ${source.name.padEnd(10)} ${result}`);
    }
  }
  console.log(`${ok} servers worked`);
  process.exit(ok ? 0 : 1);
}

// Keeps Node alive: HTTP/2 sessions don't hold the process open.
setInterval(() => {}, 1000);
main().catch((error) => { console.error("Lookup failed:", error.message); process.exit(1); });
