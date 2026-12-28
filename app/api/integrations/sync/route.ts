import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { syncProviders } from "@/lib/provider-sync";
import { combineResults, syncAnimeProviders } from "@/lib/anime/provider-sync";
import { ACCESS_COOKIE, animeMode, isPassValid } from "@/lib/anime/access";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const summary = await syncProviders(user.id);
  const mode = animeMode();
  if (mode === "open" || (mode === "code" && isPassValid(request.cookies.get(ACCESS_COOKIE)?.value))) {
    summary.providers = combineResults(summary.providers, await syncAnimeProviders(user.id));
  }
  return NextResponse.json(summary);
}
