// Copies the built installers into the web export's /downloads folder and
// writes the update manifests the installed apps poll (see
// src/features/updates/downloads.ts and desktop/updater.js).
//
//   node scripts/publish-downloads.mjs [--notes "What's new"]
//
// Inputs (after `npx expo export --platform web --output-dir dist`, the Android
// release build and `electron-builder --win`):
//   android/app/build/outputs/apk/release/app-release.apk
//   desktop/release/latest.yml (+ the Vero-Setup-<version>.exe it names, + .blockmap)
// Output: dist/downloads/{Vero-<v>.apk, vero-update.json, Vero-Setup-<v>.exe(.blockmap), latest.yml}
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([a-z]:)/i, '$1')), '..');
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
const version = app.expo.version;
const webUrl = (process.env.EXPO_PUBLIC_WEB_URL || readEnv('EXPO_PUBLIC_WEB_URL') || 'https://atherhost.online').replace(/\/+$/, '');
const notesIdx = process.argv.indexOf('--notes');
const notes = notesIdx > 0 ? process.argv[notesIdx + 1] : `Vero ${version}`;

const out = path.join(root, 'dist', 'downloads');
if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) throw new Error('Run the web export first (dist/ is missing).');
fs.mkdirSync(out, { recursive: true });

function readEnv(key) {
  try {
    const line = fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
    return line ? line.slice(key.length + 1).trim() : '';
  } catch {
    return '';
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// Android: universal APK (older apps, the download page) + per-ABI split APKs for in-app updates.
const apkDir = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release');
const universalSrc = path.join(apkDir, 'app-universal-release.apk');
const apkSrc = fs.existsSync(universalSrc) ? universalSrc : path.join(apkDir, 'app-release.apk');
const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'];
if (fs.existsSync(apkSrc)) {
  const apkName = `Vero-${version}.apk`;
  fs.copyFileSync(apkSrc, path.join(out, apkName));
  const manifest = {
    version,
    notes,
    releaseUrl: `${webUrl}/downloads/`,
    android: { url: `${webUrl}/downloads/${apkName}`, sha256: sha256(apkSrc), size: fs.statSync(apkSrc).size },
  };
  for (const abi of ABIS) {
    const src = path.join(apkDir, `app-${abi}-release.apk`);
    if (!fs.existsSync(src)) continue;
    const name = `Vero-${version}-${abi}.apk`;
    fs.copyFileSync(src, path.join(out, name));
    (manifest.apks ??= {})[abi] = { url: `${webUrl}/downloads/${name}`, sha256: sha256(src), size: fs.statSync(src).size };
    console.log(`[downloads] Android ${abi}: ${name} (${Math.round(manifest.apks[abi].size / 1048576)} MB)`);
  }
  fs.writeFileSync(path.join(out, 'vero-update.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`[downloads] Android ${version}: ${apkName} (${Math.round(manifest.android.size / 1048576)} MB)`);
} else {
  console.warn('[downloads] no Android APK found; skipped');
}

// Windows (electron-updater generic feed)
const winDir = path.join(root, 'desktop', 'release');
const yml = path.join(winDir, 'latest.yml');
if (fs.existsSync(yml)) {
  const text = fs.readFileSync(yml, 'utf8');
  const exe = (/^path:\s*(.+?)\s*$/m.exec(text) || [])[1];
  if (!exe || !fs.existsSync(path.join(winDir, exe))) throw new Error(`latest.yml names ${exe}, which is missing`);
  for (const f of [exe, `${exe}.blockmap`]) {
    if (fs.existsSync(path.join(winDir, f))) fs.copyFileSync(path.join(winDir, f), path.join(out, f));
  }
  fs.copyFileSync(yml, path.join(out, 'latest.yml'));
  console.log(`[downloads] Windows: ${exe}`);
} else {
  console.warn('[downloads] no desktop/release/latest.yml; skipped Windows');
}
