// Builds the signed over-the-air (OTA) updates that installed apps pick up without a reinstall.
//   node scripts/build-ota.mjs            (after `expo export --platform web --output-dir dist`)
//
// Writes into dist/ota/ (deployed with the website):
//   web.json + web.sig        desktop app: list of every web file with its sha256; the desktop
//                             shell downloads only the files that changed (desktop/ota.js).
//   android/<runtime>/        Android app: an expo-updates update (JS bundle + assets) and its
//                             manifest.json + manifest.sig, served by server.js at /api/ota/manifest.
//
// Both manifests are signed here with the private key on this PC (VERO_OTA_KEY, default
// ~/.vero/ota-private-key.pem). The apps carry the matching certificate (certs/) and
// refuse anything unsigned or altered, so the web host alone can't push code into the apps.
//
// Native changes (new native modules, permissions, Expo SDK) need a new APK/installer: bump
// RUNTIME below and in app.json + AndroidManifest.xml, and MIN_SHELL for desktop.
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const DIST = path.join(ROOT, 'dist');
const OTA = path.join(DIST, 'ota');
const ORIGIN = (process.env.VERO_WEB_URL || 'https://atherhost.online').replace(/\/+$/, '');
const KEY_PATH = process.env.VERO_OTA_KEY || path.join(os.homedir(), '.vero', 'ota-private-key.pem');
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo;
const RUNTIME = app.runtimeVersion;
const MIN_SHELL = '1.6.0'; // first desktop installer with OTA support
const skipAndroid = process.argv.includes('--web-only');

if (typeof RUNTIME !== 'string') throw new Error('app.json expo.runtimeVersion must be a fixed string');
if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('dist/ has no web build; run expo export first');
const privateKey = fs.readFileSync(KEY_PATH, 'utf8');
const sign = (text) => crypto.createSign('RSA-SHA256').update(text, 'utf8').sign(privateKey, 'base64');
const sha256 = (buf, enc = 'hex') => crypto.createHash('sha256').update(buf).digest(enc);

fs.rmSync(OTA, { recursive: true, force: true });
fs.mkdirSync(OTA, { recursive: true });

// ── Web (desktop shell) ──────────────────────────────────────────────────────
const build = JSON.parse(fs.readFileSync(path.join(DIST, 'version.json'), 'utf8'));
const files = {};
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    const rel = path.relative(DIST, abs).split(path.sep).join('/');
    if (rel === 'downloads' || rel === 'ota' || rel.startsWith('downloads/') || rel.startsWith('ota/')) continue;
    if (ent.isDirectory()) walk(abs);
    else {
      const buf = fs.readFileSync(abs);
      files[rel] = { sha256: sha256(buf), size: buf.length };
    }
  }
})(DIST);
const web = JSON.stringify({ version: build.version, build: build.build, minShell: MIN_SHELL, createdAt: new Date().toISOString(), files });
fs.writeFileSync(path.join(OTA, 'web.json'), web);
fs.writeFileSync(path.join(OTA, 'web.sig'), sign(web));
const total = Object.values(files).reduce((n, f) => n + f.size, 0);
console.log(`[ota] web ${build.build}: ${Object.keys(files).length} files, ${Math.round(total / 1048576)} MB`);

// ── Android (expo-updates) ───────────────────────────────────────────────────
if (!skipAndroid) {
  const tmp = path.join(process.env.TMP || ROOT, `vero-ota-android-${Date.now()}`);
  execSync(`npx expo export --platform android --output-dir "${tmp}"`, { cwd: ROOT, stdio: 'inherit', env: process.env });
  const meta = JSON.parse(fs.readFileSync(path.join(tmp, 'metadata.json'), 'utf8')).fileMetadata.android;
  const expoClient = JSON.parse(execSync('npx expo config --json --type public', { cwd: ROOT, env: process.env }).toString());
  const out = path.join(OTA, 'android', RUNTIME);
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', json: 'application/json', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', wasm: 'application/wasm' };
  const asset = (rel, ext, contentType) => {
    const buf = fs.readFileSync(path.join(tmp, rel));
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.copyFileSync(path.join(tmp, rel), path.join(out, rel));
    return {
      hash: sha256(buf, 'base64url'),
      key: crypto.createHash('md5').update(buf).digest('hex'),
      fileExtension: `.${ext}`,
      contentType,
      url: `${ORIGIN}/ota/android/${encodeURIComponent(RUNTIME)}/${rel.split(path.sep).join('/')}`,
    };
  };
  const launchAsset = asset(meta.bundle, 'bundle', 'application/javascript');
  const assets = meta.assets.map((a) => asset(a.path, a.ext, MIME[a.ext] || 'application/octet-stream'));
  // Deterministic id from the content: same code → same id (no pointless re-downloads).
  const h = sha256([launchAsset.hash, ...assets.map((a) => a.hash)].join(':'));
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
  const manifest = JSON.stringify({
    id,
    createdAt: new Date().toISOString(),
    runtimeVersion: RUNTIME,
    launchAsset,
    assets,
    metadata: { version: build.version, build: build.build },
    extra: { expoClient },
  });
  fs.writeFileSync(path.join(out, 'manifest.json'), manifest);
  fs.writeFileSync(path.join(out, 'manifest.sig'), sign(manifest));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`[ota] android ${RUNTIME}: update ${id}, ${assets.length} assets`);
}
