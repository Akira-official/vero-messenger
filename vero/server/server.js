// Vero web server: serves the Expo web export (../dist or ./dist) with an SPA
// fallback, so /join/<token>, /u/<name> and /auth-callback all load the app.
// No dependencies - runs on any Node.js 18+ host (Hostinger, Render, a VPS...).
//
//   PORT=3000 node server.js
//
// Realtime chat uses Supabase WebSockets straight from the browser
// (wss://<project>.supabase.co), so this server only serves static files.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = [process.env.VERO_WEB_ROOT, path.join(__dirname, 'dist'), path.join(__dirname, '..', 'dist')]
  .filter(Boolean)
  .map((p) => path.resolve(p))
  .find((p) => fs.existsSync(path.join(p, 'index.html')));

if (!ROOT) {
  console.error('[vero] No web build found. Run `npx expo export --platform web --output-dir dist` first.');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.blockmap': 'application/octet-stream',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.dmg': 'application/x-apple-diskimage',
  '.appimage': 'application/octet-stream',
  '.deb': 'application/vnd.debian.binary-package',
};
const DOWNLOADS = path.join(ROOT, 'downloads');
const INSTALLER = /\.(apk|exe|dmg|appimage|deb)$/i;
// Manifests the installed apps poll for updates: always revalidate.
const NO_CACHE = new Set(['version.json', 'vero-update.json', 'latest.yml', 'latest-mac.yml', 'latest-linux.yml', 'web.json', 'web.sig']);
const COMPRESSIBLE = /^(text\/|application\/(javascript|json|manifest\+json|wasm)|image\/svg)/;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(self), display-capture=(self), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000',
};

function resolveFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const rel = path.posix.normalize('/' + decoded).replace(/^\/+/, '');
  const candidate = path.join(ROOT, rel);
  if (candidate !== ROOT && !candidate.startsWith(ROOT + path.sep)) return null;
  for (const p of [candidate, candidate + '.html', path.join(candidate, 'index.html')]) {
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch {
      // try next
    }
  }
  return null;
}

/**
 * /downloads/Vero.apk and /downloads/Vero-Setup.exe always point at the newest
 * versioned installer named in vero-update.json / latest.yml.
 */
function latestInstaller(urlPath) {
  try {
    if (urlPath === '/downloads/Vero.apk') {
      const m = JSON.parse(fs.readFileSync(path.join(DOWNLOADS, 'vero-update.json'), 'utf8'));
      const name = path.posix.basename(new URL(m.android.url).pathname);
      return /^[\w.-]+\.apk$/.test(name) ? `/downloads/${name}` : null;
    }
    if (urlPath === '/downloads/Vero-Setup.exe') {
      const yml = fs.readFileSync(path.join(DOWNLOADS, 'latest.yml'), 'utf8');
      const name = (/^path:\s*(.+?)\s*$/m.exec(yml) || [])[1];
      return name && /^[\w.-]+\.exe$/.test(name) ? `/downloads/${name}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

function send(req, res, file, status = 200) {
  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  const base = path.basename(file);
  // Hashed bundles and versioned installers are immutable; html and update manifests must revalidate.
  const immutable =
    /[.-][0-9a-f]{8,}\./i.test(base) || file.includes(`${path.sep}_expo${path.sep}`) || (INSTALLER.test(base) && /\d+\.\d+\.\d+/.test(base));
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': type,
    'Cache-Control': ext === '.html' || NO_CACHE.has(base) ? 'no-cache' : immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
  };
  if (INSTALLER.test(base)) {
    // Big binaries: downloadable, resumable (Range), never gzipped.
    headers['Content-Disposition'] = `attachment; filename="${base}"`;
    headers['Accept-Ranges'] = 'bytes';
    const size = fs.statSync(file).size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      if (start < 0) start = 0;
      if (start >= size || end < start) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        return res.end();
      }
      end = Math.min(end, size - 1);
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    }
    res.writeHead(status, { ...headers, 'Content-Length': size });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }
  const gzip = COMPRESSIBLE.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (gzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
  }
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  (gzip ? stream.pipe(zlib.createGzip()) : stream).pipe(res);
}

/**
 * Expo Updates protocol v1 (Android over-the-air updates). The manifest and its signature are
 * made and signed on the release PC (scripts/build-ota.mjs); this only serves them, so the
 * private key never lives on the server. No update for this platform/runtime → 204.
 */
function otaManifest(req, res) {
  const platform = String(req.headers['expo-platform'] || '');
  const runtime = String(req.headers['expo-runtime-version'] || '');
  const base = { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'Cache-Control': 'private, max-age=0' };
  if (platform !== 'android' || !/^[\w.-]{1,64}$/.test(runtime)) {
    res.writeHead(204, base);
    return res.end();
  }
  let manifest;
  let sig;
  try {
    const dir = path.join(ROOT, 'ota', 'android', runtime);
    manifest = fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8');
    sig = fs.readFileSync(path.join(dir, 'manifest.sig'), 'utf8').trim();
  } catch {
    res.writeHead(204, base);
    return res.end();
  }
  const CRLF = '\r\n';
  const boundary = 'vero-ota-' + Date.now().toString(36);
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="manifest"',
    'Content-Type: application/json; charset=utf-8',
    `expo-signature: sig="${sig}", keyid="main"`,
    '',
    manifest,
    `--${boundary}`,
    'Content-Disposition: form-data; name="extensions"',
    'Content-Type: application/json',
    '',
    JSON.stringify({ assetRequestHeaders: {} }),
    `--${boundary}--`,
    '',
  ].join(CRLF);
  res.writeHead(200, { ...base, 'Content-Type': `multipart/mixed; boundary=${boundary}`, 'Content-Length': Buffer.byteLength(body) });
  return res.end(req.method === 'HEAD' ? undefined : body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  const urlPath = (req.url || '/').split('?')[0].split('#')[0];
  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (urlPath === '/api/ota/manifest') return otaManifest(req, res);
  // The signed manifests are only served through /api/ota/manifest.
  if (/^\/ota\/android\/[^/]+\/manifest\.(json|sig)$/.test(urlPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  const latest = latestInstaller(urlPath);
  if (latest) {
    res.writeHead(302, { Location: latest, 'Cache-Control': 'no-cache' });
    return res.end();
  }
  const file = resolveFile(urlPath);
  if (file) return send(req, res, file);
  // Missing static assets are real 404s; everything else is a client route.
  if (/\.[a-z0-9]{1,8}$/i.test(urlPath) && !urlPath.startsWith('/.well-known/')) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  return send(req, res, path.join(ROOT, 'index.html'));
});

server.listen(PORT, () => console.log(`[vero] serving ${ROOT} on http://localhost:${PORT}`));
