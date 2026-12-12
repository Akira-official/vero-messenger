/**
 * Google Drive storage for encrypted backups.
 *
 * Files live in the user's own Drive, in the hidden per-app `appDataFolder`
 * (scope drive.appdata: Vero can't see the rest of their Drive, and the user
 * can't accidentally edit the file). Only ciphertext is uploaded - the same
 * encrypted file that would otherwise go to the `vero-backups` bucket.
 *
 * Tokens come from "Continue with Google" / "Connect Google Drive"
 * (googleAuth.ts) and stay in this device's keystore. Expired access tokens
 * are renewed through the `google-token` Edge Function.
 */

import { supabase } from '../../core/network/supabase';
import { secureStorage } from '../../core/storage/secureStorage';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const DRIVE_BACKUP_NAME = 'vero-backup.bin';

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
}

export class DriveNotConnectedError extends Error {
  constructor(message = 'Google Drive is not connected. Connect it in Settings -> Chat backup.') {
    super(message);
    this.name = 'DriveNotConnectedError';
  }
}

const tokenKey = (userId: string) => `vero.gdrive.v1.${userId}`;

export async function saveGoogleTokens(userId: string, tokens: GoogleTokens): Promise<void> {
  const prev = await loadTokens(userId);
  // Google only returns a refresh token on consent; keep the old one otherwise.
  const merged = { ...tokens, refreshToken: tokens.refreshToken || prev?.refreshToken || null };
  await secureStorage.set(tokenKey(userId), JSON.stringify(merged));
}

async function loadTokens(userId: string): Promise<GoogleTokens | null> {
  try {
    const raw = await secureStorage.get(tokenKey(userId));
    return raw ? (JSON.parse(raw) as GoogleTokens) : null;
  } catch {
    return null;
  }
}

export async function isDriveConnected(userId: string): Promise<boolean> {
  const t = await loadTokens(userId);
  return !!t && (!!t.refreshToken || t.expiresAt > Date.now());
}

export async function disconnectDrive(userId: string): Promise<void> {
  await secureStorage.remove(tokenKey(userId));
}

async function accessToken(userId: string): Promise<string> {
  const t = await loadTokens(userId);
  if (!t) throw new DriveNotConnectedError();
  if (t.expiresAt > Date.now()) return t.accessToken;
  if (!t.refreshToken) throw new DriveNotConnectedError('Your Google Drive session expired. Connect Google Drive again.');

  const { data, error } = await supabase.functions.invoke('google-token', { body: { refresh_token: t.refreshToken } });
  if (error || !data?.access_token) {
    const msg = (await (error as any)?.context?.json?.().catch(() => null))?.error;
    if (msg === 'reconnect') {
      await disconnectDrive(userId);
      throw new DriveNotConnectedError('Google Drive access was removed. Connect Google Drive again.');
    }
    throw new Error(msg || 'Could not reach Google Drive. Try again later.');
  }
  const next: GoogleTokens = {
    accessToken: data.access_token,
    refreshToken: t.refreshToken,
    expiresAt: Date.now() + Math.min(Number(data.expires_in) || 3600, 3600) * 1000 - 120_000,
  };
  await secureStorage.set(tokenKey(userId), JSON.stringify(next));
  return next.accessToken;
}

async function driveFetch(userId: string, url: string, init: RequestInit = {}): Promise<Response> {
  const doFetch = async (token: string) =>
    fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
  let res = await doFetch(await accessToken(userId));
  if (res.status === 401) {
    // Token revoked early: force one refresh.
    const t = await loadTokens(userId);
    if (t) await secureStorage.set(tokenKey(userId), JSON.stringify({ ...t, expiresAt: 0 }));
    res = await doFetch(await accessToken(userId));
  }
  if (res.status === 401 || res.status === 403) {
    throw new DriveNotConnectedError('Vero is not allowed to use your Google Drive. Connect Google Drive again.');
  }
  return res;
}

interface DriveFile {
  id: string;
  size?: string;
  modifiedTime?: string;
}

async function findFile(userId: string, name: string): Promise<DriveFile | null> {
  const q = encodeURIComponent(`name = '${name}' and trashed = false`);
  const res = await driveFetch(userId, `${API}/files?spaces=appDataFolder&q=${q}&fields=files(id,size,modifiedTime)&pageSize=5`);
  if (!res.ok) throw new Error(`Google Drive error (${res.status})`);
  const body = await res.json();
  return (body.files?.[0] as DriveFile | undefined) ?? null;
}

export async function driveFileInfo(userId: string, name = DRIVE_BACKUP_NAME): Promise<{ updatedAt: string | null; size: number | null } | null> {
  const f = await findFile(userId, name);
  if (!f) return null;
  return { updatedAt: f.modifiedTime ?? null, size: f.size ? Number(f.size) : null };
}

export async function driveUpload(userId: string, bytes: Uint8Array, name = DRIVE_BACKUP_NAME): Promise<void> {
  let file = await findFile(userId, name);
  if (!file) {
    const res = await driveFetch(userId, `${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/octet-stream' }),
    });
    if (!res.ok) throw new Error(`Google Drive error (${res.status})`);
    file = (await res.json()) as DriveFile;
  }
  const res = await driveFetch(userId, `${UPLOAD}/files/${file.id}?uploadType=media`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) throw new Error(`Upload to Google Drive failed (${res.status})`);
}

export async function driveDownload(userId: string, name = DRIVE_BACKUP_NAME): Promise<Uint8Array> {
  const file = await findFile(userId, name);
  if (!file) throw new Error('No backup found in your Google Drive.');
  const res = await driveFetch(userId, `${API}/files/${file.id}?alt=media`, { cache: 'no-store' } as RequestInit);
  if (!res.ok) throw new Error(`Download from Google Drive failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function driveDelete(userId: string, name = DRIVE_BACKUP_NAME): Promise<void> {
  const file = await findFile(userId, name);
  if (!file) return;
  const res = await driveFetch(userId, `${API}/files/${file.id}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`Google Drive error (${res.status})`);
}
