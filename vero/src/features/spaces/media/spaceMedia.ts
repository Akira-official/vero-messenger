/**
 * GIFs and stickers in Spaces.
 *
 * A GIF/sticker message is a single token inside the (possibly end-to-end encrypted) message content:
 *   <gif:WxH:https://static.klipy.com/…>      KLIPY GIF
 *   <sticker:WxH:https://static.klipy.com/…>  KLIPY sticker
 *   <sticker:vero/<pack>/<id>>                 sticker bundled with the app
 * Nobody's device talks to KLIPY directly: viewers ask the `gifs` proxy for short-lived signed
 * paths ("sign" action, batched + cached here) and load the media through it, the same way
 * Vero's DM GIF picker does. The server only ever sees the URL list, never which message.
 */
import { useEffect, useState } from 'react';
import { supabase, SUPABASE_URL } from '../../../core/network/supabase';

export type SpaceMedia =
  | { kind: 'gif' | 'sticker'; url: string; width: number; height: number }
  | { kind: 'vero-sticker'; pack: string; id: string };

const RE_REMOTE = /^<(gif|sticker):(\d{1,4})x(\d{1,4}):(https:\/\/[^\s<>]{8,2000})>$/;
const RE_VERO = /^<sticker:vero\/([a-z0-9-]{1,40})\/([a-z0-9-]{1,40})>$/;

export function parseSpaceMedia(content: string): SpaceMedia | null {
  const c = content.trim();
  if (c.length < 12 || c[0] !== '<') return null;
  const v = RE_VERO.exec(c);
  if (v) return { kind: 'vero-sticker', pack: v[1], id: v[2] };
  const m = RE_REMOTE.exec(c);
  if (!m || !isProviderUrl(m[4])) return null;
  return { kind: m[1] as 'gif' | 'sticker', width: Number(m[2]) || 1, height: Number(m[3]) || 1, url: m[4] };
}

export function mediaToken(m: SpaceMedia): string {
  if (m.kind === 'vero-sticker') return `<sticker:vero/${m.pack}/${m.id}>`;
  return `<${m.kind}:${Math.round(m.width) || 1}x${Math.round(m.height) || 1}:${m.url}>`;
}

/** Short text for previews, replies and notifications ("GIF", "Sticker"). */
export function mediaLabel(content: string): string | null {
  const m = parseSpaceMedia(content);
  if (!m) return null;
  return m.kind === 'gif' ? 'GIF' : 'Sticker';
}

export function isProviderUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    return /^(static\.klipy\.com|media\d*\.tenor\.com|c\.tenor\.com|media\d*\.giphy\.com|i\.giphy\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

function fromB64url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** The provider URL inside a proxy path (`…/functions/v1/gifs?m=<b64url(url)>&e=…&s=…`). */
export function originalUrl(proxyUri: string): string | null {
  const m = /[?&]m=([A-Za-z0-9_-]{1,2800})/.exec(proxyUri);
  if (!m) return null;
  try {
    const url = fromB64url(m[1]);
    return isProviderUrl(url) ? url : null;
  } catch {
    return null;
  }
}

// ── batched signing ─────────────────────────────────────────────────────────────

const TTL_MS = 100 * 60_000; // server links live 2h
const cache = new Map<string, { uri: string | null; at: number }>();
const waiters = new Map<string, Array<(uri: string | null) => void>>();
let queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** Lets the picker pre-fill the cache with links it already has, so the sender's own GIF shows at once. */
export function rememberSigned(url: string, proxyUri: string) {
  cache.set(url, { uri: proxyUri, at: Date.now() });
}

async function flush() {
  timer = null;
  const urls = [...queue].slice(0, 60);
  urls.forEach((u) => queue.delete(u));
  if (queue.size) timer = setTimeout(flush, 0);
  let paths: Array<string | null> = [];
  try {
    const { data } = await supabase.functions.invoke('gifs', { body: { action: 'sign', urls } });
    paths = Array.isArray(data?.paths) ? data.paths : [];
  } catch {
    paths = [];
  }
  urls.forEach((u, i) => {
    const p = paths[i];
    const uri = typeof p === 'string' && p.startsWith('/functions/v1/gifs?') ? `${SUPABASE_URL}${p}` : null;
    // failures are cached briefly so a broken link isn't retried on every render
    cache.set(u, { uri, at: uri ? Date.now() : Date.now() - TTL_MS + 30_000 });
    (waiters.get(u) ?? []).forEach((fn) => fn(uri));
    waiters.delete(u);
  });
}

export function signedMediaUri(url: string): Promise<string | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.uri);
  return new Promise((resolve) => {
    waiters.set(url, [...(waiters.get(url) ?? []), resolve]);
    queue.add(url);
    timer ??= setTimeout(flush, 25);
  });
}

/** undefined = loading, null = unavailable. */
export function useSignedMedia(url: string | null): string | null | undefined {
  const [uri, setUri] = useState<string | null | undefined>(() => {
    if (!url) return null;
    const hit = cache.get(url);
    return hit && Date.now() - hit.at < TTL_MS ? hit.uri : undefined;
  });
  useEffect(() => {
    if (!url) return;
    let alive = true;
    signedMediaUri(url).then((u) => alive && setUri(u));
    return () => {
      alive = false;
    };
  }, [url]);
  return uri;
}
