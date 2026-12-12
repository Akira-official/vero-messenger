// Supabase Edge Function: voice-moderate
// Applies a moderator voice action in Postgres (moderate_voice() checks MUTE/DEAFEN/MOVE
// permissions + role hierarchy as the caller), then ENFORCES it on the LiveKit SFU so a
// modified client can't keep talking after a server mute or disconnect.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { RoomServiceClient } from "https://esm.sh/livekit-server-sdk@2.6.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "Unauthorized" }, 401);
  const { spaceId, userId, action } = await req.json().catch(() => ({}));
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data, error } = await supabase.rpc("space_moderate_voice", { p_space: spaceId, p_user: userId, p_action: action });
  if (error) return json({ error: error.message }, 403);

  const url = Deno.env.get("LIVEKIT_URL");
  const key = Deno.env.get("LIVEKIT_API_KEY");
  const secret = Deno.env.get("LIVEKIT_API_SECRET");
  if (url && key && secret && data?.room) {
    const svc = new RoomServiceClient(url.replace(/^ws/, "http"), key, secret);
    try {
      const participants = await svc.listParticipants(data.room);
      for (const p of participants.filter((x) => x.identity.startsWith(`${data.identityPrefix}:`))) {
        if (data.action === "remove") {
          await svc.removeParticipant(data.room, p.identity);
        } else {
          await svc.updateParticipant(data.room, p.identity, undefined, {
            canPublish: !!data.canPublish,
            canSubscribe: true,
            canPublishData: true,
          } as any);
        }
      }
    } catch (e) {
      console.error("[voice-moderate] LiveKit enforcement failed", e);
    }
  }
  return json({ ok: true });
});
