// google-token: refreshes a user's Google access token for Google Drive backups.
//
// POST (Authorization: Bearer <user JWT>) { "refresh_token": "<Google refresh token>" }
//   -> { access_token, expires_in }
//
// Supabase hands the app Google's provider_refresh_token once at sign-in but
// never refreshes it; doing so needs the OAuth client secret, which must not
// ship in the app. The refresh token is kept only on the user's device and is
// not stored or logged here.
//
// Configuration (Edge Function secret, Vault secret or app_config row):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  (the Web client used by Supabase Auth)

import { adminClient, corsHeaders, errorResponse, getCaller, json } from "../_shared/http.ts";
import { configValue } from "../_shared/appConfig.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  const admin = adminClient();
  const caller = await getCaller(req, admin);
  if (!caller) return errorResponse("Not signed in", 401);

  let refreshToken = "";
  try {
    const body = await req.json();
    refreshToken = typeof body?.refresh_token === "string" ? body.refresh_token.trim() : "";
  } catch {
    // fall through
  }
  if (!refreshToken || refreshToken.length > 2048) return errorResponse("refresh_token required", 400);

  const clientId = await configValue(admin, "GOOGLE_CLIENT_ID");
  const clientSecret = await configValue(admin, "GOOGLE_CLIENT_SECRET");
  if (!clientId || !clientSecret) return errorResponse("Google Drive isn't set up on this server yet.", 503);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.access_token !== "string") {
    // invalid_grant = revoked / expired: the app asks the user to reconnect Drive.
    return errorResponse(data.error === "invalid_grant" ? "reconnect" : "Google token refresh failed", 400);
  }
  return json({ access_token: data.access_token, expires_in: data.expires_in ?? 3600 });
});
