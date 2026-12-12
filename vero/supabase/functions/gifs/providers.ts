// KLIPY / Tenor v2 / GIPHY adapters -> one normalised result shape.

export interface GifResult {
  id: string;
  title: string;
  width: number;
  height: number;
  preview: { url: string; mimeType: string };
  send: { url: string; mimeType: string; width: number; height: number; size?: number };
  /** KLIPY: needed for the share trigger. */
  slug?: string;
}

/** A sponsored slot (KLIPY): self-contained HTML shown in a sandboxed frame at `index` in the grid. */
export interface GifAd {
  index: number;
  width: number;
  height: number;
  html: string;
}

export interface GifPage {
  results: GifResult[];
  next: string | null;
  ads?: GifAd[];
}

export type Provider = "klipy" | "tenor" | "giphy";

const MAX_SEND_BYTES = 6 * 1024 * 1024;

function mimeOf(url: string): string {
  if (/\.mp4(\?|$)/i.test(url)) return "video/mp4";
  if (/\.webp(\?|$)/i.test(url)) return "image/webp";
  return "image/gif";
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// ── KLIPY ─────────────────────────────────────────────────────────────────────

/** Ad targeting the app may share: coarse device facts only (no ids, no IP, no age/gender). */
export interface AdContext {
  os: "android" | "ios" | "web" | "windows";
  osVersion?: string;
  screenW: number;
  screenH: number;
  pixelRatio: number;
  slotMaxW: number;
  language: string;
}

const MAX_AD_HTML = 64 * 1024;

interface KlipyFile {
  url?: string;
  width?: number;
  height?: number;
  size?: number;
}

function adUserAgent(ad: AdContext): string {
  switch (ad.os) {
    case "android":
      return `Mozilla/5.0 (Linux; Android ${ad.osVersion || "14"}; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36`;
    case "ios":
      return `Mozilla/5.0 (iPhone; CPU iPhone OS ${(ad.osVersion || "17_0").replace(/\./g, "_")} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`;
    default:
      return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
  }
}

export type KlipyKind = "gifs" | "stickers";

export async function klipy(
  key: string,
  opts: { q?: string; pos?: string; limit: number; customerId: string; locale?: string; ad?: AdContext | null; kind?: KlipyKind },
): Promise<GifPage> {
  const kind = opts.kind ?? "gifs";
  const page = Math.max(1, Math.min(200, parseInt(opts.pos ?? "1", 10) || 1));
  const params = new URLSearchParams({
    page: String(page),
    per_page: String(opts.limit),
    customer_id: opts.customerId,
    locale: opts.locale ?? "in",
    content_filter: "medium",
  });
  if (opts.q) params.set("q", opts.q);
  const headers: Record<string, string> = { Accept: "application/json" };
  const ad = opts.ad;
  if (ad) {
    const maxW = Math.max(50, Math.min(728, Math.floor(ad.slotMaxW)));
    params.set("ad-min-width", "50");
    params.set("ad-max-width", String(maxW));
    params.set("ad-min-height", "50");
    params.set("ad-max-height", "250");
    params.set("ad-os", ad.os === "windows" ? "windows" : ad.os);
    if (ad.osVersion) params.set("ad-osv", ad.osVersion);
    params.set("ad-device-w", String(ad.screenW));
    params.set("ad-device-h", String(ad.screenH));
    params.set("ad-pxratio", String(ad.pixelRatio));
    params.set("ad-language", ad.language.toUpperCase());
    headers["User-Agent"] = adUserAgent(ad);
  }
  const base = `https://api.klipy.com/api/v1/${encodeURIComponent(key)}/${kind}`;
  const res = await fetch(`${base}/${opts.q ? "search" : "trending"}?${params}`, { headers });
  if (!res.ok) throw new Error(`klipy ${res.status}`);
  const body = await res.json();
  const data = body?.data ?? {};
  const results: GifResult[] = [];
  const ads: GifAd[] = [];
  for (const r of Array.isArray(data.data) ? data.data : []) {
    if (r?.type === "ad") {
      const html = typeof r.content === "string" ? r.content : "";
      const w = num(r.width);
      const h = num(r.height);
      if (ad && html && html.length <= MAX_AD_HTML && w >= 50 && w <= 728 && h >= 50 && h <= 250) {
        ads.push({ index: results.length, width: w, height: h, html });
      }
      continue;
    }
    const f: Record<string, Record<string, KlipyFile | undefined> | undefined> = r?.file ?? {};
    const preview = f.xs?.webp ?? f.sm?.webp ?? f.xs?.gif ?? f.sm?.gif;
    // Stickers keep their transparency: send animated WebP; GIFs go as MP4 (much smaller).
    const send = kind === "stickers"
      ? [f.sm?.webp, f.md?.webp, f.xs?.webp].find((x) => x?.url && (x.size ?? 0) <= 2 * 1024 * 1024)
      : [f.md?.mp4, f.sm?.mp4, f.hd?.mp4].find((x) => x?.url && (x.size ?? 0) <= MAX_SEND_BYTES);
    if (!preview?.url || !send?.url) continue;
    results.push({
      id: String(r.id),
      slug: typeof r.slug === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(r.slug) ? r.slug : undefined,
      title: String(r.title ?? "").slice(0, 140),
      width: num(send.width),
      height: num(send.height),
      preview: { url: preview.url, mimeType: mimeOf(preview.url) },
      send: { url: send.url, mimeType: kind === "stickers" ? "image/webp" : "video/mp4", width: num(send.width), height: num(send.height), size: send.size },
    });
  }
  return { results, ads, next: data.has_next ? String(page + 1) : null };
}

export interface GifCategory {
  name: string;
  query: string;
  preview: string;
}

/** KLIPY categories ("hello", "lol", …) for the picker's quick chips. */
export async function klipyCategories(key: string, kind: KlipyKind, locale = "in"): Promise<GifCategory[]> {
  const res = await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(key)}/${kind}/categories?locale=${locale}`);
  if (!res.ok) throw new Error(`klipy ${res.status}`);
  const body = await res.json();
  const list = Array.isArray(body?.data?.categories) ? body.data.categories : [];
  return list
    .filter((c: any) => typeof c?.category === "string" && typeof c?.query === "string" && typeof c?.preview_url === "string")
    .slice(0, 40)
    .map((c: any) => ({ name: c.category.slice(0, 40), query: c.query.slice(0, 100), preview: c.preview_url }));
}

/** KLIPY share trigger: the item was sent (feeds KLIPY's ranking and the user's Recents). Best effort. */
export async function klipyShare(key: string, slug: string, customerId: string, q?: string, kind: KlipyKind = "gifs"): Promise<void> {
  await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(key)}/${kind}/share/${encodeURIComponent(slug)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer_id: customerId, ...(q ? { q } : {}) }),
  }).then((r) => r.body?.cancel(), () => undefined);
}

// ── Tenor v2 ──────────────────────────────────────────────────────────────────

interface TenorFormat {
  url: string;
  dims?: number[];
  size?: number;
}

export async function tenor(
  key: string,
  opts: { q?: string; pos?: string; limit: number; locale?: string },
): Promise<GifPage> {
  const params = new URLSearchParams({
    key,
    client_key: "vero",
    limit: String(opts.limit),
    contentfilter: "medium",
    media_filter: "tinywebp,tinygif,nanogif,mp4,tinymp4",
    country: "IN",
    locale: opts.locale ?? "en_IN",
  });
  if (opts.pos) params.set("pos", opts.pos);
  let endpoint = "featured";
  if (opts.q) {
    endpoint = "search";
    params.set("q", opts.q);
  }
  const res = await fetch(`https://tenor.googleapis.com/v2/${endpoint}?${params}`);
  if (!res.ok) throw new Error(`tenor ${res.status}`);
  const body = await res.json();
  const results: GifResult[] = [];
  for (const r of body?.results ?? []) {
    const f: Record<string, TenorFormat | undefined> = r?.media_formats ?? {};
    const preview = f.tinywebp ?? f.tinygif ?? f.nanogif;
    const send = [f.mp4, f.tinymp4].find((x) => x?.url && (x.size ?? 0) <= MAX_SEND_BYTES);
    if (!preview?.url || !send?.url) continue;
    const [w, h] = send.dims ?? preview.dims ?? [0, 0];
    results.push({
      id: String(r.id),
      title: String(r.content_description ?? r.title ?? "").slice(0, 140),
      width: num(w),
      height: num(h),
      preview: { url: preview.url, mimeType: mimeOf(preview.url) },
      send: { url: send.url, mimeType: "video/mp4", width: num(w), height: num(h), size: send.size },
    });
  }
  return { results, next: typeof body?.next === "string" && body.next ? body.next : null };
}

// ── GIPHY ─────────────────────────────────────────────────────────────────────

export async function giphy(
  key: string,
  opts: { q?: string; pos?: string; limit: number },
): Promise<GifPage> {
  const offset = Math.max(0, Math.min(4999, parseInt(opts.pos ?? "0", 10) || 0));
  const params = new URLSearchParams({
    api_key: key,
    limit: String(opts.limit),
    offset: String(offset),
    rating: "pg-13",
    bundle: "messaging_non_clips",
  });
  let endpoint = "trending";
  if (opts.q) {
    endpoint = "search";
    params.set("q", opts.q);
    params.set("lang", "en");
  }
  const res = await fetch(`https://api.giphy.com/v1/gifs/${endpoint}?${params}`);
  if (!res.ok) throw new Error(`giphy ${res.status}`);
  const body = await res.json();
  const results: GifResult[] = [];
  for (const r of body?.data ?? []) {
    const img = r?.images ?? {};
    const small = img.fixed_width_small ?? {};
    const fixed = img.fixed_width ?? {};
    const original = img.original ?? {};
    const previewUrl: string | undefined = small.webp || fixed.webp || small.url || fixed.url;
    const useOriginal = original.mp4 && num(original.mp4_size) > 0 && num(original.mp4_size) <= 3 * 1024 * 1024;
    const sendRef = useOriginal ? original : fixed;
    const sendUrl: string | undefined = sendRef.mp4;
    if (!previewUrl || !sendUrl) continue;
    results.push({
      id: String(r.id),
      title: String(r.title ?? "").slice(0, 140),
      width: num(sendRef.width),
      height: num(sendRef.height),
      preview: { url: previewUrl, mimeType: mimeOf(previewUrl) },
      send: {
        url: sendUrl,
        mimeType: "video/mp4",
        width: num(sendRef.width),
        height: num(sendRef.height),
        size: num(sendRef.mp4_size) || undefined,
      },
    });
  }
  const total = num(body?.pagination?.total_count);
  const count = num(body?.pagination?.count);
  const nextOffset = offset + count;
  return { results, next: count > 0 && nextOffset < Math.min(total, 5000) ? String(nextOffset) : null };
}

/** Only provider CDNs may be proxied. */
export function isAllowedMediaUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  return /^(static\.klipy\.com|media\d*\.tenor\.com|c\.tenor\.com|media\d*\.giphy\.com|i\.giphy\.com)$/.test(u.hostname);
}
