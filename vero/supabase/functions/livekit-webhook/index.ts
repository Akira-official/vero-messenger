// Supabase Edge Function: livekit-webhook
// LiveKit → Vero. Keeps voice_states honest when clients vanish (crash, network loss):
// on participant_left / room_finished we delete the stale voice state and broadcast it.
// Configure in LiveKit: webhook URL = https://<project>.functions.supabase.co/livekit-webhook

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { WebhookReceiver } from "https://esm.sh/livekit-server-sdk@2.6.1";

serve(async (req: Request) => {
  const key = Deno.env.get("LIVEKIT_API_KEY");
  const secret = Deno.env.get("LIVEKIT_API_SECRET");
  if (!key || !secret) return new Response("not configured", { status: 501 });
  const receiver = new WebhookReceiver(key, secret);
  const body = await req.text();
  let event;
  try {
    event = await receiver.receive(body, req.headers.get("Authorization") ?? "");
  } catch {
    return new Response("bad signature", { status: 401 });
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const room = event.room?.name ?? "";
  const channelId = room.startsWith("vc_") ? room.slice(3) : null;
  if (!channelId) return new Response("ignored");

  const leave = async (userId: string) => {
    const { data: vs } = await admin
      .from("space_voice_states")
      .select("space_id, channel_id")
      .eq("user_id", userId)
      .eq("channel_id", channelId)
      .maybeSingle();
    if (!vs) return;
    await admin.from("space_voice_states").delete().eq("user_id", userId).eq("channel_id", channelId);
    // service role may call the internal emitter directly
    await admin.rpc("spc_emit", { p_topic: `space:${vs.space_id}`, p_event: { type: "voice.remove", userId, channelId } });
  };

  if (event.event === "participant_left" && event.participant) {
    await leave(event.participant.identity.split(":")[0]);
  } else if (event.event === "room_finished") {
    const { data: rows } = await admin.from("space_voice_states").select("user_id").eq("channel_id", channelId);
    for (const r of rows ?? []) await leave(r.user_id);
  }
  return new Response("ok");
});
