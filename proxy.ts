import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isBotUserAgent, isPreviewBot } from "@/lib/bots";
import { ACCOUNT_MAINTENANCE } from "@/lib/account-status";
import { ACCESS_COOKIE, animeMode, COOKIE_AGE, isPassValid, MARKER_COOKIE } from "@/lib/anime/access";

const NOT_FOUND_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page not found | Hana</title>
<body style="margin:0;min-height:100dvh;display:grid;place-items:center;background:#09090b;color:#fafafa;font:16px system-ui,sans-serif;text-align:center">
<main><h1 style="font-size:1.5rem">Page not found</h1><a href="/" style="color:#f87171">Back to Hana</a></main></body></html>`;

/** Shared links get a card for that exact page, which the bot could not open itself. */
function sharePreview(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/share";
  url.search = `?path=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
  return NextResponse.redirect(url, 307);
}

/** The anime side is off, open, or behind an invite code. */
function guardAnime(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const mode = animeMode();
  if (mode === "off") {
    if (isApi) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // Not a rewrite: behind the HTTPS proxy Next would fetch it as an external site and fail.
    return new NextResponse(NOT_FOUND_PAGE, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  if (!isApi && isPreviewBot(request.headers.get("user-agent"))) return sharePreview(request);
  // Media links are signed, and may be on a hostname that doesn't get the cookie.
  if (pathname === "/api/anime/hls") {
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Range", "Access-Control-Max-Age": "86400" };
    if (request.method === "OPTIONS") return new NextResponse(null, { status: 204, headers });
    return NextResponse.next({ request, headers });
  }
  const isUnlock = pathname === "/anime/unlock" || pathname === "/api/anime/unlock";
  if (mode === "code" && !isPassValid(request.cookies.get(ACCESS_COOKIE)?.value)) {
    if (isUnlock) return NextResponse.next({ request });
    if (isApi) return NextResponse.json({ error: "Enter your invite code to keep watching." }, { status: 401 });
    const url = request.nextUrl.clone();
    url.pathname = "/anime/unlock";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url, 307);
  }
  const response = NextResponse.next({ request });
  if (!isApi) response.cookies.set(MARKER_COOKIE, "1", { path: "/", maxAge: COOKIE_AGE, sameSite: "lax" });
  return response;
}

/** Auth refresh for account pages; crawler redirects before reader work. */
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (/^\/(anime|watch|api\/anime)(\/|$)/.test(pathname)) return guardAnime(request);
  const isPreview = isPreviewBot(request.headers.get("user-agent"));
  if (isPreview && /^\/(read|account)(\/|$)/.test(pathname)) return sharePreview(request);
  if (pathname.startsWith("/read/")) {
    if (isBotUserAgent(request.headers.get("user-agent"))) {
      const mangaId = pathname.split("/")[2];
      if (mangaId) {
        const url = request.nextUrl.clone();
        url.pathname = `/manga/${mangaId}`;
        url.search = "";
        return NextResponse.redirect(url, 307);
      }
    }
    // Reader traffic never needs an auth lookup.
    return NextResponse.next({ request });
  }

  const response = NextResponse.next({ request });
  if (ACCOUNT_MAINTENANCE) return response;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
            response.cookies.set(name, value);
          }
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isProtected = request.nextUrl.pathname.startsWith("/account");
  const isLocalAccountPreview =
    process.env.NODE_ENV !== "production" &&
    request.nextUrl.searchParams.get("preview") === "1";
  if (isProtected && !user && !isLocalAccountPreview) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    "/account/:path*",
    "/anime/:path*",
    "/watch/:path*",
    "/api/anime/:path*",
    // Match only known crawlers so human chapter views skip the proxy entirely.
    {
      source: "/read/:path*",
      has: [{
        type: "header",
        key: "user-agent",
        value: ".*([Bb][Oo][Tt]|[Ss][Pp][Ii][Dd][Ee][Rr]|[Mm][Ee][Tt][Aa]-[Ee][Xx][Tt][Ee][Rr][Nn][Aa][Ll][Aa][Gg][Ee][Nn][Tt]|[Ff][Aa][Cc][Ee][Bb][Oo][Oo][Kk]|[Ww][Hh][Aa][Tt][Ss][Aa][Pp][Pp]|[Ii][Ff][Rr][Aa][Mm][Ee][Ll][Yy]|[Gg][Oo][Oo][Gg][Ll][Ee]|[Mm]astodon|[Bb]luesky|[Cc]ardyb|[Vv]iber|[Ss]kype[Uu]ri[Pp]review|[Ee]mbedly).*",
      }],
    },
  ],
};
