# The anime side

`/anime`, `/watch` and `/api/anime` share the header, styles and cards with the
manga side. Its own code is in `lib/anime` and `components/anime`.

## Access

It is **off in production** unless one of these is set at runtime:

| Variable | Effect |
|---|---|
| `ANIME_ACCESS_CODE` | On, for people with the code (12+ characters). Changing it signs everyone out, except passes in `ANIME_KEPT_PASSES`. |
| `ANIME_OPEN=1` | On for everyone. Only for running a production build on your own machine. |
| `ANIME_MEDIA_ORIGIN` | Hostname for video, e.g. `https://watch.hanamanga.online`. |

`next dev` is always open. The Manga | Anime switch appears only in browsers that
have been let in. An invite link is `https://<host>/anime/unlock#<code>`.

## Video traffic

Providers need headers a browser can't send, so all video passes through
`/api/anime/hls`: about 1.2 GB for a 24-minute episode at 1080p. It only fetches
links signed by this server, and never private network addresses.

Cloudflare's CDN terms restrict video, so production sends it through
`watch.hanamanga.online` (`ANIME_MEDIA_ORIGIN`), a DNS-only record pointing at the
server. Everything else stays on the main hostname.

## Turning it on or off

Set the `ANIME_ACCESS_CODE` and `ANIME_MEDIA_ORIGIN` repository secrets and run the
"Deploy to Oracle" workflow. Delete `ANIME_ACCESS_CODE` and run it again to turn
the anime side off. "Probe anime streams from Oracle" checks that providers still
answer the server.

## Accounts

Lists, progress, watched episodes and the shared player settings are stored in the
browser and, when signed in, kept the same as the account (`lib/anime/sync.ts`, tables
`hana_anime_*`). Volume, quality and upscaling stay on the device. Lists made before
signing in go to the first account used in that browser. `lib/anime/provider-sync.ts`
syncs the list with AniList and MyAnimeList, only for people let into the anime side.

## Skips

Opening and ending times come from the servers, then AniSkip, then the episode list.

## Catalog

With `TMDB_ACCESS_TOKEN` set (repository secret), TMDB fills the popular,
top-rated and movie lists, and the banners (AniList's are the fallback). Titles are matched to AniList through the
Fribb/anime-lists id list, so links, seasons and saved progress are the same either
way. AniList does the rest: details, seasons, search, trending, genres and newest. It allows 30
requests a minute for the whole server, so results are kept on disk.

Optional: `MIRURO_MIRRORS`, `CONSUMET_BASE_URL`, `HANA_ANIME_TEST_STREAMS=1`.

## Upscaling

Player settings > Upscaling. It runs Anime4K (`anime4k-webgpu`) on the viewer's
graphics chip through WebGPU and draws the result on a canvas over the video, so the
server does no extra work. The model file is only downloaded when someone turns it on.
Presets, their cost and the choice Auto makes are in `lib/anime/upscale.ts`; the
graphics work is in `components/anime/player/upscaler.ts`. Auto times the device once
and remembers it. When too many frames are skipped, the preset steps down by itself.
