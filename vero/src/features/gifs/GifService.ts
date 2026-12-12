/**
 * GIF search + sending.
 *
 * Search, trending, previews and the GIF download all go through the
 * `gifs` Edge Function (privacy proxy). Sending downloads the GIF (MP4)
 * on this device, encrypts it and uploads it like any attachment, so the
 * recipient never receives the provider URL and the provider never learns
 * who received it.
 */

import { Dimensions, PixelRatio, Platform } from 'react-native';
import { supabase, SUPABASE_URL } from '../../core/network/supabase';
import { requireSession } from '../../core/session';
import type { Message } from '../../shared/models/Message';
import { useMessagesStore } from '../messages/useMessagesStore';
import { functionError, rememberWebUri, uploadEncryptedBytes } from '../stickers/extMedia';

export type GifProvider = 'klipy' | 'tenor' | 'giphy';

const PROVIDERS: GifProvider[] = ['klipy', 'tenor', 'giphy'];
const asProvider = (v: unknown): GifProvider | null => (PROVIDERS.includes(v as GifProvider) ? (v as GifProvider) : null);

export const PROVIDER_NAMES: Record<GifProvider, string> = { klipy: 'KLIPY', tenor: 'Tenor', giphy: 'GIPHY' };

export interface GifItem {
  id: string;
  title: string;
  width: number;
  height: number;
  previewUri: string;
  previewMime: string;
  sendUri: string;
  sendMime: string;
  sendWidth: number;
  sendHeight: number;
  /** KLIPY slug (share trigger). */
  slug?: string;
}

/** A sponsored KLIPY slot: self-contained HTML shown in a sandboxed frame, placed before `index`. */
export interface GifAd {
  key: string;
  index: number;
  width: number;
  height: number;
  html: string;
}

export interface GifPage {
  items: GifItem[];
  ads: GifAd[];
  next: string | null;
  provider: GifProvider | null;
}

/** Coarse device facts KLIPY uses to pick an ad that fits (no ids, nothing about the user). */
export function adContext(slotWidth: number, language: string) {
  const screen = Dimensions.get('screen');
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent ?? '' : '';
  const os =
    Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : /Windows/i.test(ua) ? 'windows' : 'web';
  const release = (Platform as any).constants?.Release ?? (Platform.OS === 'ios' ? String(Platform.Version) : undefined);
  return {
    os,
    osVersion: typeof release === 'string' && /^[0-9._]{1,12}$/.test(release) ? release : undefined,
    screenW: Math.round(screen.width),
    screenH: Math.round(screen.height),
    pixelRatio: PixelRatio.get(),
    slotMaxW: Math.max(50, Math.floor(slotWidth)),
    language: /^[a-z]{2}/i.test(language) ? language.slice(0, 2).toLowerCase() : 'en',
  };
}

export type GifKind = 'gifs' | 'stickers';

export interface GifCategory {
  name: string;
  query: string;
  previewUri: string;
}

export class GifNotConfiguredError extends Error {
  constructor() {
    super('GIF search isn’t set up on this server yet.');
  }
}

/** Parses the function's response defensively (it's our server, but still). */
export function parseGifPage(data: any): GifPage {
  const proxied = (p: unknown) =>
    typeof p === 'string' && p.startsWith('/functions/v1/gifs?') ? `${SUPABASE_URL}${p}` : null;
  const page = typeof data?.next === 'string' ? data.next : '';
  const items: GifItem[] = [];
  for (const r of Array.isArray(data?.results) ? data.results : []) {
    const previewUri = proxied(r?.preview?.path);
    const sendUri = proxied(r?.send?.path);
    if (!previewUri || !sendUri || typeof r.id !== 'string') continue;
    items.push({
      id: r.id,
      title: typeof r.title === 'string' ? r.title.slice(0, 140) : '',
      width: Number(r.width) || 1,
      height: Number(r.height) || 1,
      previewUri,
      previewMime: String(r.preview.mimeType ?? 'image/gif'),
      sendUri,
      sendMime: String(r.send.mimeType ?? 'video/mp4'),
      sendWidth: Number(r.send.width) || Number(r.width) || 0,
      sendHeight: Number(r.send.height) || Number(r.height) || 0,
      slug: typeof r.slug === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(r.slug) ? r.slug : undefined,
    });
  }
  const ads: GifAd[] = [];
  for (const [i, a] of (Array.isArray(data?.ads) ? data.ads : []).entries()) {
    const width = Number(a?.width);
    const height = Number(a?.height);
    if (typeof a?.html !== 'string' || !a.html || a.html.length > 65_536) continue;
    if (!(width >= 50 && width <= 728 && height >= 50 && height <= 250)) continue;
    ads.push({ key: `ad-${page}-${i}`, index: Math.max(0, Math.min(items.length, Number(a.index) || 0)), width, height, html: a.html });
  }
  return {
    items,
    ads,
    next: typeof data?.next === 'string' && data.next ? data.next : null,
    provider: asProvider(data?.provider),
  };
}

class GifService {
  private statusCache: { configured: boolean; provider: GifProvider | null; at: number } | null = null;

  async status(): Promise<{ configured: boolean; provider: GifProvider | null }> {
    if (this.statusCache && Date.now() - this.statusCache.at < 5 * 60_000) return this.statusCache;
    const { data, error } = await supabase.functions.invoke('gifs', { body: { action: 'status' } });
    if (error) throw new Error(await functionError(error, 'GIF search is unavailable'));
    this.statusCache = {
      configured: data?.configured === true,
      provider: asProvider(data?.provider),
      at: Date.now(),
    };
    return this.statusCache;
  }

  private categoryCache: Partial<Record<GifKind, { list: GifCategory[]; at: number }>> = {};

  /** Quick topic chips (KLIPY); empty for other providers or on failure. */
  async categories(kind: GifKind = 'gifs'): Promise<GifCategory[]> {
    const hit = this.categoryCache[kind];
    if (hit && Date.now() - hit.at < 60 * 60_000) return hit.list;
    const { data, error } = await supabase.functions.invoke('gifs', { body: { action: 'categories', kind } });
    if (error) return [];
    const list: GifCategory[] = [];
    for (const c of Array.isArray(data?.categories) ? data.categories : []) {
      const previewUri = typeof c?.preview === 'string' && c.preview.startsWith('/functions/v1/gifs?') ? `${SUPABASE_URL}${c.preview}` : null;
      if (previewUri && typeof c.name === 'string' && typeof c.query === 'string') list.push({ name: c.name.slice(0, 40), query: c.query.slice(0, 100), previewUri });
    }
    this.categoryCache[kind] = { list, at: Date.now() };
    return list;
  }

  async fetchPage(query: string, pos?: string | null, ad?: ReturnType<typeof adContext>, kind: GifKind = 'gifs'): Promise<GifPage> {
    const q = query.trim();
    const { data, error } = await supabase.functions.invoke('gifs', {
      body: { action: q ? 'search' : 'trending', q: q || undefined, pos: pos || undefined, limit: kind === 'stickers' ? 32 : 24, ad, kind },
    });
    if (error) {
      const status = (error as any)?.context?.status;
      if (status === 503) throw new GifNotConfiguredError();
      throw new Error(await functionError(error, 'GIF search failed'));
    }
    return parseGifPage(data);
  }

  async send(conversationId: string, gif: GifItem, replyTo?: Message | null, query?: string): Promise<void> {
    const session = requireSession();
    if (session.isDemo) throw new Error('GIFs need a real account so they can be encrypted and uploaded.');
    const res = await fetch(gif.sendUri);
    if (!res.ok) throw new Error('Could not download the GIF');
    const bytes = new Uint8Array(await res.arrayBuffer());
    const mimeType = /^(video\/mp4|image\/gif|image\/webp)$/.test(gif.sendMime) ? gif.sendMime : 'video/mp4';
    const media = await uploadEncryptedBytes(bytes, conversationId, {
      mimeType,
      width: gif.sendWidth || undefined,
      height: gif.sendHeight || undefined,
    });
    const localUri = await this.cacheLocally(media.mediaId, bytes, mimeType);
    await useMessagesStore
      .getState()
      .send(conversationId, { t: 'gif', media, title: gif.title || undefined }, { mediaId: media.mediaId, localUri, replyTo });
    if (gif.slug) void this.share(gif.slug, query);
  }

  /** A KLIPY sticker: downloaded through the proxy, encrypted and sent like the user's own stickers. */
  async sendSticker(conversationId: string, item: GifItem, replyTo?: Message | null, query?: string): Promise<void> {
    const session = requireSession();
    if (session.isDemo) throw new Error('Stickers from KLIPY need a real account so they can be encrypted and uploaded.');
    const res = await fetch(item.sendUri);
    if (!res.ok) throw new Error('Could not download the sticker');
    const bytes = new Uint8Array(await res.arrayBuffer());
    const mimeType = item.sendMime === 'image/png' ? 'image/png' : item.sendMime === 'image/gif' ? 'image/gif' : 'image/webp';
    const media = await uploadEncryptedBytes(bytes, conversationId, { mimeType, width: item.sendWidth || undefined, height: item.sendHeight || undefined });
    const localUri = await this.cacheLocally(media.mediaId, bytes, mimeType);
    await useMessagesStore.getState().send(conversationId, { t: 'sticker', media }, { mediaId: media.mediaId, localUri, replyTo });
    if (item.slug) void this.share(item.slug, query, 'stickers');
  }

  /** KLIPY share trigger (ranking + the user's Recents). Says only "this was picked", never where. */
  private async share(slug: string, query?: string, kind: GifKind = 'gifs'): Promise<void> {
    await supabase.functions.invoke('gifs', { body: { action: 'share', slug, q: query?.trim() || undefined, kind } }).catch(() => undefined);
  }

  /** Lets the sender show the GIF without downloading their own upload again. */
  private async cacheLocally(mediaId: string, bytes: Uint8Array, mimeType: string): Promise<string | undefined> {
    try {
      if (Platform.OS === 'web') {
        rememberWebUri(mediaId, URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType })));
        return undefined;
      }
      const { Directory, File, Paths } = await import('expo-file-system');
      const dir = new Directory(Paths.cache, 'vero-media');
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const ext = mimeType === 'video/mp4' ? 'mp4' : mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'gif';
      const file = new File(dir, `${mediaId.replace(/[^a-zA-Z0-9-]/g, '')}.${ext}`);
      file.create({ overwrite: true });
      file.write(bytes);
      return file.uri;
    } catch {
      return undefined;
    }
  }
}

export const gifService = new GifService();
