/**
 * SpaceCryptoManager — end-to-end encryption for private Spaces (v1: shared Space key).
 *
 *  - Each private Space has a random 256-bit key per `key_version`.
 *  - The key is wrapped for every member DEVICE with a libsodium sealed box to that device's
 *    X25519 identity key (devices.identity_public_key), stored in space_key_envelopes.
 *    The raw key never leaves devices; the server only stores sealed envelopes.
 *  - Messages are sealed with XSalsa20-Poly1305 (secretbox) using the Space key.
 *  - Removing a member bumps key_version server-side; the next member online generates a
 *    fresh key for the remaining devices, so removed members can't read new messages.
 *
 * Roadmap: per-channel MLS groups (CHANNELS_PLAN.md §3.1). Keep this interface stable.
 */
import { supabase } from '../../../core/network/supabase';
import { cryptoManager } from '../../../core/crypto/CryptoManager';
import { getSodium } from '../../../core/crypto/sodium';
import { secureStorage } from '../../../core/storage/secureStorage';

const cacheKey = (userId: string, spaceId: string, version: number) => `vero.${userId}.spacekey.${spaceId}.${version}`;

class SpaceCryptoManager {
  private keys = new Map<string, Uint8Array>();
  private userId: string | null = null;

  setUser(userId: string | null) {
    if (userId !== this.userId) this.keys.clear();
    this.userId = userId;
  }

  private async cached(spaceId: string, version: number): Promise<Uint8Array | null> {
    const k = `${spaceId}:${version}`;
    if (this.keys.has(k)) return this.keys.get(k)!;
    if (!this.userId) return null;
    try {
      const b64 = await secureStorage.get(cacheKey(this.userId, spaceId, version));
      if (b64) {
        const s: any = await getSodium();
        const key = s.from_base64(b64);
        this.keys.set(k, key);
        return key;
      }
    } catch {}
    return null;
  }

  private async remember(spaceId: string, version: number, key: Uint8Array) {
    this.keys.set(`${spaceId}:${version}`, key);
    if (!this.userId) return;
    const s: any = await getSodium();
    try {
      await secureStorage.set(cacheKey(this.userId, spaceId, version), s.to_base64(key));
    } catch {}
  }

  /** The Space key for a version: cache, else unwrap our device's envelope. */
  async getKey(spaceId: string, version: number, deviceId: string | null): Promise<Uint8Array | null> {
    const hit = await this.cached(spaceId, version);
    if (hit) return hit;
    if (!deviceId || !this.userId) return null;
    const { data } = await supabase
      .from('space_key_envelopes')
      .select('envelope')
      .eq('space_id', spaceId)
      .eq('device_id', deviceId)
      .eq('key_version', version)
      .maybeSingle();
    const sealed = (data?.envelope as any)?.sealed as string | undefined;
    if (!sealed) return null;
    try {
      const myPk = await cryptoManager.getIdentityPublicKey(this.userId);
      if (!myPk) return null;
      const key = await cryptoManager.withIdentitySecretKey(this.userId, (sodium: any, sk: string) =>
        sodium.crypto_box_seal_open(sodium.from_base64(sealed), sodium.from_base64(myPk), sodium.from_base64(sk)) as Uint8Array,
      );
      if (!key) return null;
      await this.remember(spaceId, version, key);
      return key;
    } catch (e) {
      console.warn('[SpaceCrypto] could not unwrap the Space key', e);
      return null;
    }
  }

  /** Ensure the current key exists and every member device has an envelope. Safe to call often. */
  async ensureKeys(spaceId: string, version: number, deviceId: string | null): Promise<Uint8Array | null> {
    let key = await this.getKey(spaceId, version, deviceId);
    const { data: devices } = await supabase.rpc('space_member_devices', { p_space: spaceId });
    const list = (devices ?? []) as Array<{ user_id: string; device_id: string; identity_public_key: string; has_key: boolean }>;
    const s: any = await getSodium();
    if (!key) {
      // Someone already holds this version: wait for them to wrap it for us.
      if (list.some((d) => d.has_key)) return null;
      key = s.randombytes_buf(32) as Uint8Array;
      await this.remember(spaceId, version, key);
    }
    const missing = list.filter((d) => !d.has_key && d.identity_public_key);
    if (missing.length) {
      const k = key;
      const envelopes = missing.map((d) => ({
        deviceId: d.device_id,
        envelope: { v: 1, sealed: s.to_base64(s.crypto_box_seal(k, s.from_base64(d.identity_public_key))) },
      }));
      await supabase.rpc('space_put_key_envelopes', { p_space: spaceId, p_key_version: version, p_envelopes: envelopes });
    }
    return key;
  }

  async seal(spaceId: string, version: number, plaintext: string, deviceId: string | null): Promise<string> {
    const key = await this.getKey(spaceId, version, deviceId);
    if (!key) throw new Error('🔒 Waiting for another member to share this Space’s key with your device. Try again in a moment.');
    const s: any = await getSodium();
    const nonce = s.randombytes_buf(s.crypto_secretbox_NONCEBYTES);
    const ct = s.crypto_secretbox_easy(s.from_string(plaintext), nonce, key);
    return JSON.stringify({ v: 1, n: s.to_base64(nonce), c: s.to_base64(ct) });
  }

  async open(spaceId: string, version: number, sealed: string, deviceId: string | null): Promise<string | null> {
    if (!sealed) return '';
    const key = await this.getKey(spaceId, version, deviceId);
    if (!key) return null;
    try {
      const s: any = await getSodium();
      const { n, c } = JSON.parse(sealed);
      const pt = s.crypto_secretbox_open_easy(s.from_base64(c), s.from_base64(n), key);
      return pt ? s.to_string(pt) : null;
    } catch {
      return null;
    }
  }
}

export const spaceCrypto = new SpaceCryptoManager();
