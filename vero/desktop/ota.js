// Over-the-air web updates for the desktop app.
//
// The installer ships one copy of the web app (resources/web). New releases publish
// /ota/web.json (every file + sha256) and /ota/web.sig (RSA-SHA256, signed on the release PC).
// This module checks it, verifies the signature against the bundled certificate, downloads only
// the files that changed (everything else is copied from the copy already on disk), checks every
// file's hash, and switches to the new copy. The web app's own update check then sees a new
// /version.json and shows its "Reload" pill, so updates arrive without a new installer.
//
// Safety: unsigned/altered manifests are ignored; paths are checked so a manifest can't write
// outside its folder; if a new copy fails to load, the next start falls back to the installer's.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const BASE = (process.env.VERO_OTA_URL || 'https://atherhost.online').replace(/\/+$/, '');
const CHECK_EVERY_MS = 2 * 60 * 60 * 1000;
const SAFE_PATH = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9_@+()\-. /]+$/;

function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function createOta({ bundledRoot, userDir, shellVersion, certificatePath, fetch }) {
  const dir = path.join(userDir, 'web-ota');
  const stateFile = path.join(dir, 'state.json');
  let publicKey = null;
  try {
    publicKey = new crypto.X509Certificate(fs.readFileSync(certificatePath)).publicKey;
  } catch (e) {
    console.warn('[vero-ota] no signing certificate; web updates disabled:', e?.message ?? e);
  }

  const readState = () => {
    try {
      return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    } catch {
      return {};
    }
  };
  const writeState = (s) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(stateFile + '.tmp', JSON.stringify(s));
    fs.renameSync(stateFile + '.tmp', stateFile);
  };

  // A copy that never finished loading last time is abandoned (crash / blank-screen protection).
  let state = readState();
  if (state.active && state.booting) {
    console.warn(`[vero-ota] web ${state.active} did not start last time; using the installed copy`);
    state = { ...state, bad: [...(state.bad || []), state.active].slice(-5), active: null, booting: false };
    writeState(state);
  }

  const activeDir = () => {
    if (!state.active || !SAFE_PATH.test(state.active)) return null;
    const d = path.join(dir, state.active);
    return fs.existsSync(path.join(d, 'index.html')) ? d : null;
  };

  /** Folders to serve from, newest first (older folders keep lazily loaded chunks working). */
  function roots() {
    const list = [];
    const a = activeDir();
    if (a) list.push(a);
    if (state.previous && SAFE_PATH.test(state.previous)) {
      const p = path.join(dir, state.previous);
      if (fs.existsSync(p)) list.push(p);
    }
    list.push(bundledRoot);
    return list;
  }

  function currentBuild() {
    try {
      return JSON.parse(fs.readFileSync(path.join(roots()[0], 'version.json'), 'utf8')).build || null;
    } catch {
      return null;
    }
  }

  function markBooting() {
    if (state.active) writeState((state = { ...state, booting: true }));
  }
  function markHealthy() {
    if (state.booting) writeState((state = { ...state, booting: false }));
  }

  async function getBuffer(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  let running = false;
  async function check() {
    if (running || !publicKey) return false;
    running = true;
    try {
      const [raw, sig] = await Promise.all([getBuffer(`${BASE}/ota/web.json?t=${Date.now()}`), getBuffer(`${BASE}/ota/web.sig?t=${Date.now()}`)]);
      if (!crypto.verify('sha256', raw, publicKey, Buffer.from(sig.toString('utf8').trim(), 'base64'))) {
        console.warn('[vero-ota] web.json signature is invalid; ignored');
        return false;
      }
      const m = JSON.parse(raw.toString('utf8'));
      const build = String(m.build || '');
      if (!build || !/^[\w.-]{1,80}$/.test(build) || build === currentBuild()) return false;
      if ((state.bad || []).includes(build)) return false;
      if (m.minShell && compareVersions(m.minShell, shellVersion) > 0) return false; // needs a new installer
      const entries = Object.entries(m.files || {});
      if (!entries.length || !m.files['index.html']) return false;
      for (const [rel, f] of entries) {
        if (!SAFE_PATH.test(rel) || !/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error(`unsafe entry ${rel}`);
      }

      const target = path.join(dir, build);
      const tmp = `${target}.partial`;
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      const sources = roots();
      let downloaded = 0;
      const queue = entries.slice();
      const worker = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const [rel, f] = next;
          const dest = path.join(tmp, ...rel.split('/'));
          if (!dest.startsWith(tmp + path.sep)) throw new Error(`unsafe path ${rel}`);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          // Reuse an identical file we already have.
          const have = sources.map((r) => path.join(r, ...rel.split('/'))).find((p) => {
            try {
              return fs.statSync(p).size === f.size && sha256File(p) === f.sha256;
            } catch {
              return false;
            }
          });
          if (have) {
            fs.copyFileSync(have, dest);
            continue;
          }
          const buf = await getBuffer(`${BASE}/${rel.split('/').map(encodeURIComponent).join('/')}`);
          if (crypto.createHash('sha256').update(buf).digest('hex') !== f.sha256) throw new Error(`hash mismatch for ${rel} (site changed mid-update?)`);
          fs.writeFileSync(dest, buf);
          downloaded += buf.length;
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));

      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(tmp, target);
      const previous = state.active || null;
      writeState((state = { ...state, active: build, previous, booting: false }));
      // Keep only the active and previous copies.
      for (const name of fs.readdirSync(dir)) {
        if (name !== 'state.json' && name !== build && name !== previous) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      }
      console.log(`[vero-ota] web ${build} ready (${Math.round(downloaded / 1024)} KB downloaded)`);
      return true;
    } catch (e) {
      console.warn('[vero-ota] web update failed:', e?.message ?? e);
      return false;
    } finally {
      running = false;
    }
  }

  function start() {
    setTimeout(() => void check(), 15_000);
    setInterval(() => void check(), CHECK_EVERY_MS);
  }

  return { roots, currentBuild, check, start, markBooting, markHealthy };
}

module.exports = { createOta, compareVersions, SAFE_PATH };
