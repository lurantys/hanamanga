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
  const fresh = sp.get("fresh") === "1";
  if (req.headers.get("accept") === "application/x-ndjson") {
    const encoder = new TextEncoder();
    let cancelled = false;
    const body = new ReadableStream({
      async start(controller) {
        const send = (value: unknown) => {
          if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
        };
        try {
          send({ progress: 5 });
          const data = await getPlayback(id, episode, fresh, progress => send({ progress }));
          send(data);
        } catch (e) {
          send({ error: e instanceof Error ? e.message : "Stream lookup failed" });
        } finally {
          if (!cancelled) controller.close();
        }
      },
      cancel() { cancelled = true; },
    });
    return new Response(body, { headers: {
      "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no",
    } });
  }
  try {
    const data = await getPlayback(id, episode, fresh);
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Stream lookup failed" }, { status: 502 });
  }
}
