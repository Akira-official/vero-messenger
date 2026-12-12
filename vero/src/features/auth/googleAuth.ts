/**
 * Sign in with Google (Supabase OAuth) and Google Drive access.
 *
 *   Android / iOS : in-app browser session (expo-web-browser) that returns to
 *                   vero://auth-callback; the tokens are read from that URL.
 *   Desktop       : the system browser opens Google; Google -> Supabase ->
 *                   vero://auth-callback, which Windows/macOS/Linux hand back
 *                   to the running app (desktop/main.js -> /auth-callback).
 *   Web           : full-page redirect to <origin>/auth-callback.
 *
 * Scopes: basic profile + `drive.appdata` (a hidden, app-only folder in the
 * user's own Drive, used for encrypted backups). Google's tokens are kept on
 * this device only (googleDrive.ts); Supabase never refreshes them, so the
 * refresh token is exchanged through the `google-token` Edge Function.
 *
 * Supabase setup: Auth -> Providers -> Google (Web client id + secret), and
 * Auth -> URL Configuration -> Redirect URLs: vero://auth-callback and
 * <web origin>/auth-callback. "Connect Google Drive" for e-mail accounts uses
 * linkIdentity, which needs Auth -> "Allow manual linking".
 */

import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from '../../core/network/supabase';
import { saveGoogleTokens } from '../backup/googleDrive';

export const GOOGLE_SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.appdata';
const NATIVE_REDIRECT = 'vero://auth-callback';

const isDesktop = () => Platform.OS === 'web' && typeof window !== 'undefined' && !!(window as any).veroDesktop?.isDesktop;

function redirectUrl(): string {
  if (Platform.OS !== 'web' || isDesktop()) return NATIVE_REDIRECT;
  return `${window.location.origin}/auth-callback`;
}

const OAUTH_QUERY = { access_type: 'offline', prompt: 'consent select_account' };

if (Platform.OS !== 'web') WebBrowser.maybeCompleteAuthSession();

/** Reads OAuth results from both the query string and the #fragment. */
export function parseAuthUrl(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const [beforeHash, hash = ''] = url.split('#');
  const query = beforeHash.includes('?') ? beforeHash.slice(beforeHash.indexOf('?') + 1) : '';
  for (const part of [query, hash]) {
    for (const [k, v] of new URLSearchParams(part)) out[k] = v;
  }
  return out;
}

export function isAuthCallbackUrl(url: string): boolean {
  const p = parseAuthUrl(url);
  return !!(p.access_token || p.code || p.error || p.error_description);
}

/**
 * Finishes an OAuth sign-in from the callback URL: creates the Supabase
 * session and keeps Google's tokens for Drive. Returns the signed-in user id.
 */
export async function completeOAuthFromUrl(url: string): Promise<string> {
  const p = parseAuthUrl(url);
  if (p.error || p.error_description) {
    throw new Error((p.error_description || p.error).replace(/\+/g, ' '));
  }
  let userId: string | undefined;
  let providerToken: string | undefined = p.provider_token;
  let providerRefresh: string | undefined = p.provider_refresh_token;
  let expiresIn = Number(p.expires_in) || 3600;

  if (p.code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(p.code);
    if (error) throw error;
    userId = data.user?.id;
    providerToken = providerToken || data.session?.provider_token || undefined;
    providerRefresh = providerRefresh || data.session?.provider_refresh_token || undefined;
    expiresIn = data.session?.expires_in ?? expiresIn;
  } else if (p.access_token && p.refresh_token) {
    const { data, error } = await supabase.auth.setSession({ access_token: p.access_token, refresh_token: p.refresh_token });
    if (error) throw error;
    userId = data.user?.id;
  } else {
    throw new Error('Google sign-in was cancelled.');
  }
  if (!userId) throw new Error('Google sign-in failed.');

  if (providerToken) {
    await saveGoogleTokens(userId, {
      accessToken: providerToken,
      refreshToken: providerRefresh || null,
      // Google access tokens last ~1 h; renew a little early.
      expiresAt: Date.now() + Math.min(expiresIn, 3600) * 1000 - 120_000,
    });
  }
  return userId;
}

const RETURN_KEY = 'vero.oauth.return';

/** Where /auth-callback should go after a web/desktop redirect (read once). */
export function takeOAuthReturnPath(): string | null {
  try {
    const v = localStorage.getItem(RETURN_KEY);
    localStorage.removeItem(RETURN_KEY);
    return v && v.startsWith('/') ? v : null;
  } catch {
    return null;
  }
}

async function runOAuth(getUrl: (redirectTo: string) => Promise<string>, returnPath?: string): Promise<string | null> {
  const redirectTo = redirectUrl();
  const url = await getUrl(redirectTo);

  if (Platform.OS === 'web') {
    try {
      if (returnPath) localStorage.setItem(RETURN_KEY, returnPath);
      else localStorage.removeItem(RETURN_KEY);
    } catch {
      // ignore
    }
    if (isDesktop()) {
      // Opens in the system browser (desktop/main.js); the result comes back
      // as a vero:// deep link that loads /auth-callback.
      window.open(url, '_blank');
    } else {
      window.location.assign(url);
    }
    return null;
  }

  const result = await WebBrowser.openAuthSessionAsync(url, redirectTo);
  if (result.type !== 'success') return null;
  return completeOAuthFromUrl(result.url);
}

/**
 * Starts "Continue with Google". On phones it resolves with the user id once
 * signed in (null if cancelled); on web/desktop it resolves null and the
 * /auth-callback screen finishes the sign-in.
 */
export function signInWithGoogle(): Promise<string | null> {
  return runOAuth(async (redirectTo) => {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, scopes: GOOGLE_SCOPES, queryParams: OAUTH_QUERY, skipBrowserRedirect: true },
    });
    if (error || !data?.url) throw error ?? new Error('Google sign-in is not available.');
    return data.url;
  });
}

/** Connects Google Drive to an account that signed up with e-mail. */
export function connectGoogleDrive(): Promise<string | null> {
  return runOAuth(async (redirectTo) => {
    const { data: s } = await supabase.auth.getSession();
    const hasGoogle = s.session?.user?.identities?.some((i) => i.provider === 'google');
    // Already linked: sign in with Google again just to get fresh Drive tokens.
    const { data, error } = hasGoogle
      ? await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo, scopes: GOOGLE_SCOPES, queryParams: OAUTH_QUERY, skipBrowserRedirect: true },
        })
      : await supabase.auth.linkIdentity({
          provider: 'google',
          options: { redirectTo, scopes: GOOGLE_SCOPES, queryParams: OAUTH_QUERY, skipBrowserRedirect: true },
        });
    if (error || !data?.url) throw error ?? new Error('Google is not available.');
    return data.url;
  }, '/backup');
}
