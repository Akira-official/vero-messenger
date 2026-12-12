// Pure helpers for update checks (unit-tested).

export interface ApkFile {
  url: string;
  sha256?: string;
  size?: number;
}

/** Android ABIs we publish split APKs for (smallest download per phone). */
export const APK_ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'] as const;
export type ApkAbi = (typeof APK_ABIS)[number];

export interface UpdateManifest {
  version: string;
  notes?: string;
  releaseUrl?: string;
  /** Universal APK (works everywhere; what older app versions download). */
  android?: ApkFile;
  /** Per-ABI APKs, about a third of the universal size. */
  apks?: Partial<Record<ApkAbi, ApkFile>>;
}

/** The smallest APK this device can install: its preferred ABI first, then the universal one. */
export function pickApk(manifest: UpdateManifest, deviceAbis: readonly string[] | null | undefined): ApkFile | null {
  for (const abi of deviceAbis ?? []) {
    const f = manifest.apks?.[abi as ApkAbi];
    if (f) return f;
  }
  return manifest.android ?? null;
}

/** Compares dotted versions ("1.2.10" > "1.2.9"); a leading "v" and pre-release tags are ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/i, '').split(/[-+]/)[0].split('.').map((n) => parseInt(n, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * Validates a downloaded manifest; returns null if it isn't usable. APK URLs
 * must be https GitHub release downloads or sit under one of `apkUrlPrefixes`
 * (Vero's own downloads folder).
 */
export function parseManifest(json: unknown, apkUrlPrefixes: string[] = []): UpdateManifest | null {
  if (!json || typeof json !== 'object') return null;
  const m = json as Record<string, any>;
  if (typeof m.version !== 'string' || !/^v?\d+(\.\d+){0,3}([-+].*)?$/.test(m.version)) return null;
  const out: UpdateManifest = { version: m.version.replace(/^v/i, '') };
  if (typeof m.notes === 'string') out.notes = m.notes.slice(0, 2000);
  const trusted = (url: string) =>
    apkUrlPrefixes.some((p) => /^https:\/\/[^/]+\/./.test(p) && url.startsWith(p) && !url.slice(p.length).includes('..'));
  if (typeof m.releaseUrl === 'string' && (/^https:\/\/github\.com\//.test(m.releaseUrl) || trusted(m.releaseUrl))) out.releaseUrl = m.releaseUrl;
  const githubApk = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/[^?#]+\.apk$/;
  const apk = (a: any): ApkFile | null => {
    if (!a || typeof a.url !== 'string' || !(githubApk.test(a.url) || (trusted(a.url) && /^[^?#]+\.apk$/.test(a.url)))) return null;
    const f: ApkFile = { url: a.url };
    if (typeof a.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(a.sha256)) f.sha256 = a.sha256.toLowerCase();
    if (typeof a.size === 'number' && a.size > 0) f.size = a.size;
    return f;
  };
  const universal = apk(m.android);
  if (universal) out.android = universal;
  if (m.apks && typeof m.apks === 'object') {
    for (const abi of APK_ABIS) {
      const f = apk(m.apks[abi]);
      if (f) (out.apks ??= {})[abi] = f;
    }
  }
  return out;
}

/** Android versionCode derived from a semver: 1.2.3 -> 10203 (must grow with every release). */
export function versionCode(version: string): number {
  const [maj = 0, min = 0, pat = 0] = version.replace(/^v/i, '').split(/[-+]/)[0].split('.').map((n) => parseInt(n, 10) || 0);
  return maj * 10000 + min * 100 + pat;
}
