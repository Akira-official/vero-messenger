// Supabase Edge Function: voice-token
// 1. Runs join_voice() AS THE CALLER (their JWT) → Postgres checks CONNECT/SPEAK/STREAM,
//    user limits and stage roles, and records the voice state.
// 2. Mints a short-lived LiveKit access token whose grants mirror those permissions.
// Secrets (never in the app): LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
// If LiveKit isn't configured this returns 501 and the client falls back to presence-only.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { AccessToken } from "https://esm.sh/livekit-server-sdk@2.6.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const LIVEKIT_URL = Deno.env.get("LIVEKIT_URL");
  const LIVEKIT_API_KEY = Deno.env.get("LIVEKIT_API_KEY");
  const LIVEKIT_API_SECRET = Deno.env.get("LIVEKIT_API_SECRET");
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return json({ error: "Voice server not configured" }, 501);

  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "Unauthorized" }, 401);
  const { channelId } = await req.json().catch(() => ({}));
  if (!channelId) return json({ error: "channelId required" }, 400);

  // Call as the user so permission functions see auth.uid()
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: "Unauthorized" }, 401);

  const { data, error } = await supabase.rpc("space_join_voice", { p_channel: channelId });
  if (error) return json({ error: error.message }, 403);

  const g = data.grants;
  const { data: device } = await supabase
    .from("devices")
    .select("id")
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .order("last_seen_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: `${user.id}:${device?.id ?? crypto.randomUUID()}`,
    ttl: 60 * 10, // 10 minutes to connect; LiveKit keeps the session alive afterwards
    metadata: JSON.stringify({ spaceMode: g.mode }),
  });
  const sources = ["microphone"];
  if (g.canPublishVideo) sources.push("camera", "screen_share", "screen_share_audio");
  at.addGrant({
    room: g.room,
    roomJoin: true,
    canPublish: !!g.canPublish,
    canPublishSources: g.canPublish ? sources : [],
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: false,
  } as any);

  return json({ state: data.state, livekit: { url: LIVEKIT_URL, token: await at.toJwt() } });
});
