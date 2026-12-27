import { ACCESS_COOKIE, accessPass, animeMode, COOKIE_AGE, isCodeValid } from "@/lib/anime/access";

export async function POST(req: Request) {
  if (animeMode() !== "code") return new Response(null, { status: 404 });
  const form = await req.formData().catch(() => null);
  const wanted = String(form?.get("next") ?? "");
  const next = /^\/(anime|watch)([/?]|$)/.test(wanted) ? wanted : "/anime";
  const go = (location: string, cookie?: string) => {
    const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
    if (cookie) headers.set("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
  };
  if (!isCodeValid(String(form?.get("code") ?? ""))) {
    // Slows down guessing; the 12-character minimum does the rest.
    await new Promise((resolve) => setTimeout(resolve, 800));
    return go(`/anime/unlock?error=1&next=${encodeURIComponent(next)}`);
  }
  const secure = process.env.NODE_ENV === "production" && !/^(localhost|127\.)/.test(req.headers.get("host") ?? "") ? "; Secure" : "";
  return go(next, `${ACCESS_COOKIE}=${accessPass()}; Path=/; Max-Age=${COOKIE_AGE}; HttpOnly; SameSite=Lax${secure}`);
}
