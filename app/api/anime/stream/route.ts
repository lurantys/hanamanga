import { getPlayback } from "@/lib/anime/stream";

export const dynamic = "force-dynamic";

/** Resolves an episode's sources. The player calls this per episode, and again when links expire. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const id = sp.get("id") ?? "";
  const episode = Number(sp.get("episode"));
  if (!id || !Number.isInteger(episode) || episode < 1) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  try {
    const data = await getPlayback(id, episode, sp.get("fresh") === "1");
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Stream lookup failed" }, { status: 502 });
  }
}
