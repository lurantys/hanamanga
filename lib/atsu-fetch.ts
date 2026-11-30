import { fetch as undiciFetch, ProxyAgent } from "undici";

/**
 * Atsu's Cloudflare WAF blocks datacenter IPs (Oracle, AWS, Workers) but lets
 * Cloudflare WARP traffic through. On the server, WARP runs in proxy mode on
 * 127.0.0.1:40000 and HANA_ATSU_PROXY points at it, so only Atsu requests
 * leave through WARP; everything else uses the normal network.
 *
 * Installed from instrumentation.ts (server only) because lib/atsu.ts is also
 * bundled into client components, which must not pull in undici.
 */
export function installAtsuFetch(): void {
  const proxyUrl = process.env.HANA_ATSU_PROXY?.trim();
  if (!proxyUrl) return;
  const dispatcher = new ProxyAgent(proxyUrl);
  globalThis.__hanaAtsuFetch = (url, init = {}) =>
    undiciFetch(url, { ...init, dispatcher }) as unknown as Promise<Response>;
}
