# Hosting and usage

Hana is intended to stay within the free Vercel and Cloudflare allocations.
Do not enable paid plans, paid observability, or paid add-ons to diagnose usage.
Check the current account's dashboard before changing caching or request volume;
a successful login alone does not prove the workspace points to production.

## Chapter images

The Cloudflare Worker serves Atsu page and poster images. Its cache key is the
validated immutable Atsu path, so browser retry parameters share the same entry.
A cache hit makes no upstream request. On a miss, the Worker tries Atsu directly;
if that request is blocked or unreachable, it fetches Hana's Vercel
`/api/atsu-image` endpoint. Successful images are cached in Cloudflare and Vercel.
Errors and non-image responses are never cached as images.

`X-Image-Cache` reports `MISS` or `HIT`. `X-Image-Source` reports `atsu` or
`vercel`, including on cache hits. The source header records how the image first
entered the cache; `vercel` on a cache hit does not mean another Vercel request.
Vercel fallback misses still consume Vercel bandwidth and may invoke a function.
Cache eviction and separate Cloudflare locations can cause additional misses.

On 2026-11-09, Atsu returned a Cloudflare security block (403) to Worker fetches
while the same image succeeded from Vercel. The fallback keeps image URLs stable.
Run `npm test` before deploying the Worker with
`wrangler deploy --config wrangler.atsu.jsonc`, then check a cold image and a
repeat request for a valid image response followed by `X-Image-Cache: HIT`.

## Checking free-plan usage

Production is `rumyonsteam-9144/hanamanga`, project
`prj_1NGSZINv8ZKW7ZylIWxTX13byJO3`, at `https://hanamanga.online`.
The previous local link pointed to another Vercel account. Use
`vercel inspect https://hanamanga.online --scope rumyonsteam-9144` to confirm the
current production deployment before reading logs or changing settings.

The account was confirmed on Hobby on 2026-11-09. Its billing usage CLI returned
`Costs not found`; the usage API required Pro/Enterprise and metrics queries
required Observability Plus. These failures do not mean usage is zero. Read
the [usage dashboard](https://vercel.com/rumyonsteam-9144/hanamanga/usage).
Check Fast Data Transfer, Fast Origin Transfer, function invocations, Fluid CPU
and memory, ISR writes, and image optimization against the displayed allowances.
Also check Cloudflare's Worker request and CPU usage separately.

Preserve direct image rendering, crawler gates, bounded caches, and disabled link
prefetching where they avoid unnecessary work. Use measured traffic before
changing TTLs or adding background fetches. Validate cache behavior after any
change that affects images, reader navigation, or data fetching.

Hobby has usage caps rather than purchasable overages; reaching a cap can make
features unavailable. No traffic-independent guarantee of staying below every
cap is possible. This repository does not provide continuous usage monitoring
or an automatic shutdown system. See the current
[Vercel Hobby documentation](https://vercel.com/docs/plans/hobby) and
[Cloudflare Worker limits](https://developers.cloudflare.com/workers/platform/limits/).
