/**
 * Minimal HTTP/2 GET for upstream media/CDN hosts .
 *
 * Several Miruro API endpoints and provider CDNs sit behind Cloudflare rules
 * that reject Node's HTTP/1.1 fetch (403) while accepting HTTP/2 with browser
 * fetch metadata. This helper streams the response body so large .ts segments
 * are never buffered in memory.
 */

import { lookup } from "node:dns/promises";
import http2 from "node:http2";
import { BlockList, isIP } from "node:net";

const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) {
  PRIVATE.addSubnet(net, bits, "ipv4");
}
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVATE.addSubnet(net, bits, "ipv6");

/** Provider data must never point the server at its own network (cloud metadata, local services). */
export async function assertPublicHost(target: URL): Promise<void> {
  const host = target.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  for (const address of addresses) {
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address;
    if (/^::ffff:/i.test(v4) || PRIVATE.check(v4, isIP(v4) === 6 ? "ipv6" : "ipv4")) throw new Error(`Blocked address for ${host}`);
  }
}

export const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type Http2Response = {
  status: number;
  headers: Record<string, string>;
  body: ReadableStream<Uint8Array>;
};

export function browserHeaders(origin: string): Record<string, string> {
  return {
    "user-agent": BROWSER_UA,
    accept: "*/*",
    "accept-language": "en-US,en;q=0.9",
    "sec-fetch-site": "same-origin",
    "sec-fetch-mode": "cors",
    "sec-fetch-dest": "empty",
    "sec-ch-ua": '"Chromium";v="131", "Not_A Brand";v="24"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"macOS"',
    referer: `${origin}/`,
  };
}

// Only lend out idle connections. A cancelled seek or a stalled CDN can never
// tear down another viewer's stream. Limit idle sockets across all media hosts.
type Session = http2.ClientHttp2Session;
const idle = new Map<string, Session>();

function takeIdle(origin: string) {
  const session = idle.get(origin);
  if (!session) return;
  idle.delete(origin);
  session.setTimeout(0);
  return session.closed || session.destroyed ? undefined : session;
}

// Both HTTP/2 windows limit throughput on long CDN round trips. Keep the
// larger in-flight allowance scoped to reusable media connections.
const MEDIA_WINDOW = 2 * 1024 * 1024;
function connect(origin: string, media = false) {
  const session = http2.connect(origin, media ? { settings: { initialWindowSize: MEDIA_WINDOW } } : {});
  if (media) session.once("connect", () => {
    if (!session.destroyed && !session.closed) session.setLocalWindowSize(MEDIA_WINDOW);
  });
  session.unref();
  const forget = () => {
    if (idle.get(origin) === session) idle.delete(origin);
  };
  session.once("close", forget);
  session.on("error", forget);
  session.on("goaway", () => { forget(); session.close(); });
  session.on("timeout", () => { forget(); session.destroy(); });
  return session;
}

function release(origin: string, session: Session) {
  if (session.closed || session.destroyed) return;
  if (idle.size >= 16 || idle.has(origin)) { session.close(); return; }
  idle.set(origin, session);
  session.setTimeout(20_000);
}

export async function http2Get(
  input: string | URL,
  opts: { headers?: Record<string, string>; timeoutMs?: number; redirects?: number; reuse?: boolean; signal?: AbortSignal } = {},
): Promise<Http2Response> {
  const target = typeof input === "string" ? new URL(input) : input;
  await assertPublicHost(target);
  const redirects = opts.redirects ?? 3;
  const timeoutMs = opts.timeoutMs ?? 15_000;

  const { signal } = opts;
  signal?.throwIfAborted();
  const cached = opts.reuse ? takeIdle(target.origin) : undefined;
  const session = cached ?? connect(target.origin, opts.reuse);
  let receivedHeaders = false;
  return new Promise<Http2Response>((resolve, reject) => {
    let controller: ReadableStreamDefaultController<Uint8Array>;
    let done = false;
    let req: http2.ClientHttp2Stream;
    let resolved = false;
    const timer = setTimeout(() => fail(new Error(`HTTP/2 timeout on ${target.hostname}`)), timeoutMs);

    const body = new ReadableStream<Uint8Array>({
      start(c) { controller = c; },
      pull() { if (!done) req.resume(); },
      cancel() {
        if (done) return;
        done = true;
        cleanup();
      },
    });

    const abort = () => fail(signal!.reason);
    const cleanup = (complete = false) => {
      clearTimeout(timer);
      session.removeListener("error", fail);
      signal?.removeEventListener("abort", abort);
      if (complete && opts.reuse) release(target.origin, session);
      else session.destroy();
    };

    const fail = (err: Error) => {
      if (done) return;
      done = true;
      cleanup();
      if (!resolved) reject(err);
      else { try { controller.error(err); } catch { /* already closed */ } }
    };

    timer.unref?.();
    session.on("error", fail);

    const headers: Record<string, string> = {
      ":method": "GET",
      ":path": target.pathname + target.search,
      ...(opts.headers ?? browserHeaders(target.origin)),
    };
    try { req = session.request(headers); }
    catch (error) { fail(error as Error); return; }
    signal?.addEventListener("abort", abort, { once: true });

    req.on("response", (h) => {
      if (done) return;
      clearTimeout(timer);
      receivedHeaders = true;
      const status = Number(h[":status"]) || 0;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(h)) {
        if (!k.startsWith(":")) out[k] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
      }
      if ([301, 302, 303, 307, 308].includes(status) && out.location && redirects > 0) {
        done = true;
        cleanup();
        try { controller.close(); } catch { /* noop */ }
        http2Get(new URL(out.location, target), { ...opts, redirects: redirects - 1 }).then(resolve, reject);
        return;
      }
      resolved = true;
      resolve({ status, headers: out, body });
    });

    req.on("data", (chunk: Buffer) => {
      if (done) return;
      try { controller.enqueue(new Uint8Array(chunk)); } catch { /* cancelled */ }
      if (controller.desiredSize !== null && controller.desiredSize <= 0) req.pause();
    });
    req.on("aborted", () => fail(new Error("HTTP/2 stream aborted")));
    req.on("end", () => {
      if (!resolved && !done) { fail(new Error("Missing HTTP/2 response")); return; }
      if (!done) { done = true; cleanup(true); try { controller.close(); } catch { /* cancelled */ } }
    });
    req.on("close", () => {
      if (!done) fail(new Error("HTTP/2 stream closed before response"));
    });
    req.on("error", fail);
    req.end();
  }).catch((error) => {
    // An idle socket may have been closed by the CDN just before reuse.
    if (cached && !receivedHeaders && !signal?.aborted) return http2Get(target, { ...opts, reuse: false });
    throw error;
  });
}

export async function readStream(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const reader = stream.getReader();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value?.length) chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}
