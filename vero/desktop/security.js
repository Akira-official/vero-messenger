// Pure helpers for the Electron main process (unit-tested in test/security.test.js).
'use strict';

const path = require('node:path');

const APP_ORIGIN = 'app://vero';

/**
 * Content-Security-Policy for the bundled web app.
 * - scripts: only our own files (+ WebAssembly for libsodium / SQLite / QR decoding)
 * - network: Supabase (REST + realtime websockets), plus extra origins from
 *   VERO_CSP_CONNECT (space separated) for self-hosted backends, plus the CDN
 *   the web barcode scanner loads its WebAssembly decoder from.
 */
function contentSecurityPolicy(extraConnect = '') {
  const connect = [
    "'self'",
    'https://*.supabase.co',
    'wss://*.supabase.co',
    'https://fastly.jsdelivr.net',
    // Google Drive backups (drive.appdata) - the user's own Drive.
    'https://www.googleapis.com',
    ...extraConnect.split(/\s+/).filter((s) => /^(https|wss):\/\/[a-z0-9.*:-]+$/i.test(s)),
  ];
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    `connect-src ${connect.join(' ')}`,
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: mediastream:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    // Only our own isolated ad page (KLIPY sponsored GIF slots, see AD_FRAME_CSP).
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/** The one page allowed to run third-party ad HTML (inside a sandboxed iframe, opaque origin). */
const AD_FRAME_PATH = '/ad-frame.html';
const AD_FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https:",
  "style-src 'unsafe-inline' https:",
  'img-src https: data:',
  'media-src https:',
  'font-src https: data:',
  'connect-src https:',
  'frame-src https:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * Maps a request path of app://vero/<path> to a file inside `root`.
 * Unknown paths (client-side routes) fall back to index.html. Never escapes root.
 */
function resolveAppFile(root, urlPath, exists) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return path.join(root, 'index.html');
  }
  const rel = path.posix.normalize('/' + decoded).replace(/^\/+/, '');
  const candidate = path.join(root, rel);
  if (!candidate.startsWith(path.resolve(root) + path.sep) && candidate !== path.resolve(root)) {
    return path.join(root, 'index.html');
  }
  if (rel && exists(candidate)) return candidate;
  return path.join(root, 'index.html');
}

/**
 * vero://u/<username>[?fp=...] -> /u/<username>
 * vero://auth-callback[?...][#...] -> /auth-callback?<params> (Google sign-in)
 * Anything else -> null.
 */
function deepLinkToRoute(url) {
  const raw = String(url || '').trim();
  const auth = /^vero:\/\/auth-callback\/?([?#].*)?$/i.exec(raw);
  if (auth) {
    const params = new URLSearchParams();
    for (const part of (auth[1] || '').replace(/^[?#]/, '').split(/[?#&]/)) {
      if (!part) continue;
      const i = part.indexOf('=');
      let k;
      let v;
      try {
        k = decodeURIComponent((i < 0 ? part : part.slice(0, i)).replace(/\+/g, ' '));
        v = i < 0 ? '' : decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' '));
      } catch {
        continue;
      }
      if (/^[a-z_]{1,40}$/i.test(k) && v.length <= 4096) params.set(k, v);
    }
    const q = params.toString();
    return `/auth-callback${q ? `?${q}` : ''}`;
  }
  const m = /^vero:\/\/u\/([a-z0-9_]{3,30})\/?(?:\?fp=(\d{30}))?$/i.exec(raw);
  if (!m) return null;
  return `/u/${m[1].toLowerCase()}${m[2] ? `?fp=${m[2]}` : ''}`;
}

function isAppUrl(url) {
  return typeof url === 'string' && (url === APP_ORIGIN || url.startsWith(APP_ORIGIN + '/'));
}

module.exports = { APP_ORIGIN, AD_FRAME_PATH, AD_FRAME_CSP, contentSecurityPolicy, resolveAppFile, deepLinkToRoute, isAppUrl };
