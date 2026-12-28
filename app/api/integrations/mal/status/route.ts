import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { malEnabled } from "@/lib/provider-sync";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ connected: false }, { status: 401 });
  }

  const { data } = await supabase
    .from("hana_oauth")
    .select("access_token, synced_at")
    .eq("user_id", user.id)
    .eq("provider", "mal")
    .maybeSingle();

  return NextResponse.json({
    connected: malEnabled() && Boolean(data?.access_token),
    configured: malEnabled(),
    syncedAt: data?.synced_at ?? null,
  });
}
