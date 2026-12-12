// In-app updates.
//   Android: vero-update.json is published with the APK in the web host's
//   /downloads folder (downloads.ts). We compare it with the installed version,
//   download the APK and hand it to Android's package installer (same signing
//   key required).
//   Web: the build ships /version.json; a different build id means "reload".
//   iOS: updates come from the App Store / TestFlight, so nothing to do here.
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import { compareVersions, parseManifest, type UpdateManifest } from './version';
import { ANDROID_MANIFEST_URL, DOWNLOADS_PAGE_URL, DOWNLOADS_URL } from './downloads';

export const MANIFEST_URL = ANDROID_MANIFEST_URL;
export const RELEASES_URL = DOWNLOADS_PAGE_URL;

export type UpdateCheck =
  | { kind: 'none' }
  | { kind: 'android'; manifest: UpdateManifest }
  | { kind: 'web'; version: string };

export function installedVersion(): string {
  return Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0';
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: 'no-store' } as RequestInit);
  if (!res.ok) throw new Error(`Update check failed (${res.status})`);
  return res.json();
}

export async function checkForUpdate(): Promise<UpdateCheck> {
  if (Platform.OS === 'web') {
    const build = process.env.EXPO_PUBLIC_BUILD_ID;
    if (!build || typeof window === 'undefined') return { kind: 'none' };
    const data = (await fetchJson(`/version.json?t=${Date.now()}`)) as { build?: string; version?: string };
    return data?.build && data.build !== build ? { kind: 'web', version: data.version ?? '' } : { kind: 'none' };
  }
  if (Platform.OS !== 'android') return { kind: 'none' };
  const manifest = parseManifest(await fetchJson(`${MANIFEST_URL}?t=${Date.now()}`), [`${DOWNLOADS_URL}/`]);
  if (!manifest?.android) return { kind: 'none' };
  return compareVersions(manifest.version, installedVersion()) > 0 ? { kind: 'android', manifest } : { kind: 'none' };
}

/** Hands a downloaded APK to Android's package installer (same signing key required). */
export async function openApkInstaller(path: string): Promise<void> {
  if (Platform.OS !== 'android') throw new Error('Not on Android');
  const IntentLauncher = await import('expo-intent-launcher');
  const contentUri = await FileSystem.getContentUriAsync(path);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
    type: 'application/vnd.android.package-archive',
  });
}

export function reloadWeb(): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.reload();
}
