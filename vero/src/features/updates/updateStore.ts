/**
 * App-wide update controller (one instance, started from the root layout).
 *
 * Android
 *   check → pick the smallest APK for this phone's CPU (split per ABI) → download it quietly in
 *   the background → "ready" → the UI shows one popup; if that's dismissed, a small pill stays at
 *   the top until the user installs.
 *   The download resumes where it stopped (HTTP Range, resume data saved every few seconds), so
 *   closing the app or losing the network never restarts it from zero. Failed attempts retry
 *   with backoff. Downloaded files of versions that are already installed are cleaned up.
 * Web
 *   A new deploy → "web" → a small "Reload" pill at the top (no popup).
 * Over the air (Android, desktop)
 *   JS/UI-only releases arrive without a new APK or installer. Android: expo-updates fetches the
 *   signed update from atherhost.online (server.js /api/ota/manifest), then the same "Reload" pill
 *   applies it. Desktop: the shell swaps in the new web files (desktop/ota.js) and /version.json
 *   changes, so the web check above shows the pill.
 */

import { AppState, Platform } from 'react-native';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Device from 'expo-device';
import * as Updates from 'expo-updates';
import { checkForUpdate, installedVersion, openApkInstaller } from './UpdateService';
import { compareVersions, pickApk, type ApkFile, type UpdateManifest } from './version';

type Phase = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error' | 'web';

interface SavedDownload {
  version: string;
  url: string;
  size?: number;
  path: string;
  resumeData?: string;
}

interface UpdateState {
  phase: Phase;
  version: string | null;
  notes: string | null;
  size: number | null;
  progress: number;
  error: string | null;
  /** The ready popup was closed for this version (the top pill remains). */
  promptClosed: boolean;
  autoDownload: boolean;
  lastChecked: number;
}

const STATE_KEY = 'vero.update.download';
const AUTO_KEY = 'vero.update.auto';
const RECHECK_MS = 3 * 60 * 60 * 1000;
const SAVE_EVERY_MS = 3000;
const RETRY_MS = [15_000, 60_000, 5 * 60_000, 20 * 60_000];
const DIR = `${FileSystem.documentDirectory ?? ''}updates/`;

export const useUpdateStore = create<UpdateState>(() => ({
  phase: 'idle',
  version: null,
  notes: null,
  size: null,
  progress: 0,
  error: null,
  promptClosed: false,
  autoDownload: true,
  lastChecked: 0,
}));

const set = useUpdateStore.setState;
const get = useUpdateStore.getState;

let manifest: UpdateManifest | null = null;
let apk: ApkFile | null = null;
let task: FileSystem.DownloadResumable | null = null;
let saved: SavedDownload | null = null;
let lastSave = 0;
let retries = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;

async function readSaved(): Promise<SavedDownload | null> {
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    const s = raw ? (JSON.parse(raw) as SavedDownload) : null;
    return s && typeof s.version === 'string' && typeof s.path === 'string' && s.path.startsWith(DIR) ? s : null;
  } catch {
    return null;
  }
}

async function writeSaved(s: SavedDownload | null): Promise<void> {
  saved = s;
  try {
    if (s) await AsyncStorage.setItem(STATE_KEY, JSON.stringify(s));
    else await AsyncStorage.removeItem(STATE_KEY);
  } catch {
    // best effort
  }
}

/** Deletes downloaded APKs that aren't the pending update (e.g. after it was installed). */
async function cleanup(keepPath?: string): Promise<void> {
  try {
    const info = await FileSystem.getInfoAsync(DIR);
    if (!info.exists) return;
    for (const name of await FileSystem.readDirectoryAsync(DIR)) {
      if (`${DIR}${name}` !== keepPath) await FileSystem.deleteAsync(`${DIR}${name}`, { idempotent: true });
    }
  } catch {
    // best effort
  }
}

async function fileSize(path: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(path);
  return info.exists && !info.isDirectory ? (info.size ?? 0) : 0;
}

async function persistProgress(force = false): Promise<void> {
  if (!task || !saved || (!force && Date.now() - lastSave < SAVE_EVERY_MS)) return;
  lastSave = Date.now();
  try {
    const snapshot = task.savable();
    await writeSaved({ ...saved, resumeData: snapshot.resumeData });
  } catch {
    // best effort
  }
}

function scheduleRetry(message: string): void {
  const delay = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)];
  retries++;
  set({ phase: retries > RETRY_MS.length ? 'error' : 'downloading', error: message });
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void download(), delay);
}

/** Starts or resumes the background download of the pending APK. */
export async function download(): Promise<void> {
  if (Platform.OS !== 'android' || !manifest || !apk || task) return;
  if (retryTimer) clearTimeout(retryTimer);
  const version = manifest.version;
  const path = `${DIR}Vero-${version}.apk`;
  await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);

  const prev = saved && saved.version === version && saved.url === apk.url ? saved : null;
  if (!prev) {
    await cleanup();
    await writeSaved({ version, url: apk.url, size: apk.size, path });
  }
  set({ phase: 'downloading', error: null });

  const total = apk.size ?? 0;
  task = FileSystem.createDownloadResumable(
    apk.url,
    path,
    {},
    (p) => {
      const expected = p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : total;
      if (expected > 0) set({ progress: Math.min(1, p.totalBytesWritten / expected) });
      void persistProgress();
    },
    prev?.resumeData
  );
  try {
    const result = prev?.resumeData ? await task.resumeAsync() : await task.downloadAsync();
    task = null;
    if (!result) return; // paused
    if (result.status !== 200 && result.status !== 206) throw new Error(`Download failed (${result.status})`);
    if (total && (await fileSize(path)) !== total) {
      // Corrupt or mismatched resume: start over cleanly next time.
      await FileSystem.deleteAsync(path, { idempotent: true });
      await writeSaved({ version, url: apk.url, size: apk.size, path });
      throw new Error('Download was incomplete');
    }
    retries = 0;
    await writeSaved({ version, url: apk.url, size: apk.size, path });
    set({ phase: 'ready', progress: 1, error: null });
  } catch (e) {
    task = null;
    scheduleRetry((e as Error)?.message ?? 'Download failed');
  }
}

/** Opens Android's installer for the downloaded APK. */
export async function installUpdate(): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.location.reload();
    return;
  }
  if (get().phase === 'web') {
    // A downloaded over-the-air update: restart the JS with it.
    await Updates.reloadAsync().catch((e) => set({ error: (e as Error)?.message ?? 'Could not restart' }));
    return;
  }
  if (get().phase !== 'ready' || !saved) return void download();
  try {
    await openApkInstaller(saved.path);
  } catch (e) {
    set({ error: (e as Error)?.message ?? 'Could not open the installer' });
  }
}

export function closePrompt(): void {
  set({ promptClosed: true });
}

export async function setAutoDownload(on: boolean): Promise<void> {
  set({ autoDownload: on });
  await AsyncStorage.setItem(AUTO_KEY, on ? '1' : '0').catch(() => undefined);
  if (on && get().phase === 'available') void download();
}

/** Android over-the-air update (no new APK needed): download it and offer "Reload". */
async function fetchOtaUpdate(): Promise<boolean> {
  if (Platform.OS !== 'android' || !Updates.isEnabled || __DEV__) return false;
  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return false;
    const res = await Updates.fetchUpdateAsync();
    if (!res.isNew) return false;
    const meta = (res.manifest as { metadata?: { version?: string } } | undefined)?.metadata;
    set({ phase: 'web', version: meta?.version ?? null, error: null });
    return true;
  } catch (e) {
    console.warn('[updates] over-the-air check failed', e);
    return false;
  }
}

/** Checks for a new version (throttled unless forced). */
export async function checkNow(force = false): Promise<void> {
  const st = get();
  if (st.phase === 'checking' || task) return;
  if (!force && Date.now() - st.lastChecked < RECHECK_MS) return;
  set({ phase: st.phase === 'ready' ? 'ready' : 'checking', lastChecked: Date.now(), error: null });
  try {
    const result = await checkForUpdate();
    if (result.kind === 'web') {
      set({ phase: 'web', version: result.version || null });
      return;
    }
    if (result.kind !== 'android') {
      manifest = null;
      apk = null;
      await writeSaved(null);
      await cleanup();
      if (await fetchOtaUpdate()) return;
      set({ phase: 'idle', version: null, notes: null, size: null, progress: 0 });
      return;
    }
    manifest = result.manifest;
    apk = pickApk(result.manifest, Device.supportedCpuArchitectures);
    if (!apk) {
      set({ phase: 'idle' });
      return;
    }
    const isNewVersion = get().version !== manifest.version;
    set({
      version: manifest.version,
      notes: manifest.notes ?? null,
      size: apk.size ?? null,
      ...(isNewVersion ? { promptClosed: false } : {}),
    });

    // Already downloaded (e.g. the user closed the app before installing)?
    if (saved && saved.version === manifest.version && saved.url === apk.url && apk.size && (await fileSize(saved.path)) === apk.size) {
      set({ phase: 'ready', progress: 1 });
      return;
    }
    if (saved?.version === manifest.version && apk.size) {
      set({ progress: Math.min(0.99, (await fileSize(saved.path)) / apk.size) });
    }
    set({ phase: 'available' });
    if (get().autoDownload) void download();
  } catch (e) {
    set({ phase: get().phase === 'checking' ? 'idle' : get().phase, error: (e as Error)?.message ?? null });
  }
}

/** Starts the controller once: restores saved state, checks now, rechecks when the app returns. */
export function startUpdates(): () => void {
  if (started) return () => undefined;
  started = true;
  void (async () => {
    if (Platform.OS === 'android') {
      const auto = await AsyncStorage.getItem(AUTO_KEY).catch(() => null);
      set({ autoDownload: auto !== '0' });
      saved = await readSaved();
      // The pending update is installed (or older than what's installed): drop it.
      if (saved && compareVersions(saved.version, installedVersion()) <= 0) {
        await writeSaved(null);
        await cleanup();
      }
    }
    await checkNow(true);
  })();
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') void checkNow();
    else void persistProgress(true);
  });
  return () => {
    sub.remove();
    started = false;
  };
}
