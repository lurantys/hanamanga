# The anime side

`/anime`, `/watch` and `/api/anime` share the header, styles and cards with the
manga side. Its own code is in `lib/anime` and `components/anime`.

## Access

It is **off in production** unless one of these is set at runtime:

| Variable | Effect |
|---|---|
| `ANIME_ACCESS_CODE` | On, for people with the code (12+ characters). Changing it signs everyone out. |
| `ANIME_OPEN=1` | On for everyone. Only for running a production build on your own machine. |

`next dev` is always open. The Manga | Anime switch appears only in browsers that
have been let in. An invite link is `https://<host>/anime/unlock#<code>`.

## Video traffic

Providers need headers a browser can't send, so all video passes through
`/api/anime/hls`: about 1.2 GB for a 24-minute episode at 1080p. It only fetches
links signed by this server, and never private network addresses. Serve it from a
hostname that is not proxied by Cloudflare, whose CDN terms restrict video.

Lists and progress are stored in the browser; they are not synced to accounts.

Optional: `TMDB_ACCESS_TOKEN` or `TMDB_API_KEY` (catalog; AniList otherwise),
`MIRURO_MIRRORS`, `CONSUMET_BASE_URL`, `HANA_ANIME_TEST_STREAMS=1`.
