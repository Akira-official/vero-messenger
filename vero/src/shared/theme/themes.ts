// Vero themes: the two free house palettes (Ink & Brass, Paper & Brass) plus the
// Vero Gold collection. Every theme is a full Palette, so every screen that reads
// useTheme() follows it with no per-screen work.
//
// "Vice Nights" is the headline theme: an 80s coastal-city night (deep violet sky,
// hot-pink neon, sunset orange, lagoon teal) with a retro display face. It's an
// original palette made for Vero, not a copy of any game's or app's artwork.

import { Palette, dark, light } from './theme';

export const RETRO_FONT = 'Righteous_400Regular';

export type ThemeId = 'dark' | 'light' | 'vice' | 'oceanDrive' | 'midnight' | 'sakura' | 'aurora' | 'ember';

export interface ThemeDef {
  id: ThemeId;
  label: string;
  tagline: string;
  premium: boolean;
  isNew?: boolean;
  palette: Palette;
}

// ── Colour helpers ───────────────────────────────────────────────────────────

function parseHex(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${a})`;
}

const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');

/** Mix two hex colours: t=0 → a, t=1 → b. */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  return `#${toHex(r1 + (r2 - r1) * t)}${toHex(g1 + (g2 - g1) * t)}${toHex(b1 + (b2 - b1) * t)}`;
}

function luminance(hex: string): number {
  const ch = parseHex(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Readable text colour (from two candidates) on a fill. */
export function inkOn(fill: string, darkInk = '#14070F', lightInk = '#FFFFFF'): string {
  return contrast(fill, darkInk) >= contrast(fill, lightInk) ? darkInk : lightInk;
}

// ── Palette factory ──────────────────────────────────────────────────────────

interface Spec {
  id: string;
  mode: 'dark' | 'light';
  bg: string;
  panel: string;
  raised: string;
  field: string;
  text: string;
  muted: string;
  faint: string;
  accent: string;
  accentText?: string;
  mine: string;
  success: string;
  danger: string;
  stage?: string;
  gradient?: readonly string[];
  displayFont?: string;
  notice?: string;
}

function build(sp: Spec): Palette {
  const d = sp.mode === 'dark';
  const accentText = sp.accentText ?? sp.accent;
  const onMine = inkOn(sp.mine, '#14070F', d ? sp.text : '#FFFFFF');
  return {
    name: sp.mode,
    id: sp.id,
    gradient: sp.gradient,
    displayFont: sp.displayFont,
    bg: sp.bg,
    panel: sp.panel,
    raised: sp.raised,
    field: sp.field,
    text: sp.text,
    muted: sp.muted,
    faint: sp.faint,
    accent: sp.accent,
    accentHover: mix(sp.accent, d ? '#FFFFFF' : '#FFFFFF', 0.18),
    onAccent: inkOn(sp.accent),
    accentText,
    accentTint: rgba(sp.accent, d ? 0.12 : 0.14),
    accentTint2: rgba(sp.accent, d ? 0.22 : 0.24),
    accentLine: rgba(accentText, 0.4),
    mine: sp.mine,
    onMine,
    mineMeta: rgba(onMine, 0.65),
    theirs: sp.raised,
    success: sp.success,
    successTint: rgba(sp.success, 0.12),
    successLine: rgba(sp.success, 0.4),
    successInk: d ? mix(sp.success, sp.text, 0.35) : mix(sp.success, '#000000', 0.2),
    danger: sp.danger,
    dangerFill: d ? mix(sp.danger, '#000000', 0.2) : sp.danger,
    onDanger: '#FFF6F2',
    dangerTint: rgba(sp.danger, 0.12),
    wall: mix(sp.bg, sp.panel, 0.4),
    wallDot: rgba(sp.text, d ? 0.06 : 0.07),
    line: rgba(sp.text, d ? 0.09 : 0.1),
    line2: rgba(sp.text, d ? 0.15 : 0.16),
    line3: rgba(sp.text, d ? 0.26 : 0.28),
    tint: rgba(sp.text, 0.04),
    tint2: rgba(sp.text, d ? 0.08 : 0.07),
    overlay: d ? rgba(mix(sp.bg, '#000000', 0.5), 0.74) : 'rgba(20,16,22,0.45)',
    notice: sp.notice ?? (d ? mix(sp.accent, sp.text, 0.55) : mix(sp.accent, '#000000', 0.45)),
    grain: sp.text,
    grainOpacity: d ? 0.06 : 0.04,
    hatch: rgba(sp.accent, 0.05),
    placeholder: mix(sp.faint, sp.bg, 0.15),
    stage: sp.stage ?? (d ? mix(sp.bg, sp.mine, 0.35) : '#14231E'),
    black: d ? mix(sp.bg, '#000000', 0.6) : '#070808',
    onStage: d ? sp.text : '#EDE7D9',
    onStageMuted: d ? sp.muted : '#D9D2C1',
    avatarText: '#FFF8F2',
  };
}

// ── The collection ───────────────────────────────────────────────────────────

export const VICE_GRADIENT = ['#FFB547', '#FF6A5C', '#FF3D8B', '#B03BD6', '#4B2BCF'] as const;

const vice = build({
  id: 'vice',
  mode: 'dark',
  bg: '#13081F',
  panel: '#1B0C2C',
  raised: '#261339',
  field: '#331A4B',
  text: '#FFF0F7',
  muted: '#CDAAD9',
  faint: '#A084B3',
  accent: '#FF3D8B',
  accentText: '#FF74AE',
  mine: '#7E1D66',
  success: '#2FE6CB',
  danger: '#FF6247',
  stage: '#1F0B36',
  gradient: VICE_GRADIENT,
  displayFont: RETRO_FONT,
  notice: '#FFC2DD',
});

const oceanDrive = build({
  id: 'oceanDrive',
  mode: 'light',
  bg: '#FFF3EA',
  panel: '#FFF9F4',
  raised: '#FFFFFF',
  field: '#FBE1D3',
  text: '#2A1530',
  muted: '#6C5266',
  faint: '#836C7D',
  accent: '#E5306E',
  accentText: '#B91F59',
  mine: '#0C857E',
  success: '#0C857E',
  danger: '#C8372A',
  gradient: ['#FFC38A', '#FF8FB1', '#9B7BFF', '#5FDDD0'],
  displayFont: RETRO_FONT,
});

const midnight = build({
  id: 'midnight',
  mode: 'dark',
  bg: '#000000',
  panel: '#0A0A0D',
  raised: '#141419',
  field: '#1E1E25',
  text: '#F1F3F8',
  muted: '#A4A9B6',
  faint: '#7F8492',
  accent: '#8DB6FF',
  mine: '#1D2B4A',
  success: '#6FD6A9',
  danger: '#FF6B6B',
  gradient: ['#8DB6FF', '#B9A4FF', '#F0B8FF'],
});

const sakura = build({
  id: 'sakura',
  mode: 'light',
  bg: '#FFF4F6',
  panel: '#FFFAFB',
  raised: '#FFFFFF',
  field: '#FAE1E8',
  text: '#2B1922',
  muted: '#6A5360',
  faint: '#836E79',
  accent: '#D53F76',
  accentText: '#AE2D5C',
  mine: '#7A3A5D',
  success: '#2F8457',
  danger: '#C2412D',
  gradient: ['#FFD1DD', '#F791B4', '#C76A9A'],
});

const aurora = build({
  id: 'aurora',
  mode: 'dark',
  bg: '#061118',
  panel: '#0A1921',
  raised: '#10222C',
  field: '#172F3E',
  text: '#E5F4F1',
  muted: '#9BB7B5',
  faint: '#7A9695',
  accent: '#4DE3A3',
  mine: '#2C3272',
  success: '#4DE3A3',
  danger: '#FF7B72',
  gradient: ['#4DE3A3', '#36B9E8', '#8E6CF0'],
});

const ember = build({
  id: 'ember',
  mode: 'dark',
  bg: '#120B09',
  panel: '#1A110D',
  raised: '#251812',
  field: '#31211A',
  text: '#F8EAE1',
  muted: '#C3A898',
  faint: '#9D8677',
  accent: '#FF7A2F',
  accentText: '#FF9150',
  mine: '#6B2418',
  success: '#8CCB7E',
  danger: '#FF4D6A',
  gradient: ['#FFD147', '#FF7A2F', '#D62F3A'],
});

export const THEMES: ThemeDef[] = [
  { id: 'dark', label: 'Ink & Brass', tagline: 'The Vero classic, after dark', premium: false, palette: dark },
  { id: 'light', label: 'Paper & Brass', tagline: 'Warm paper, brass details', premium: false, palette: light },
  { id: 'vice', label: 'Vice Nights', tagline: 'Neon, palm trees and a sunset that never ends', premium: true, isNew: true, palette: vice },
  { id: 'oceanDrive', label: 'Ocean Drive', tagline: 'Art-deco pastels at high noon', premium: true, isNew: true, palette: oceanDrive },
  { id: 'midnight', label: 'Midnight', tagline: 'True black for OLED, ice-blue glow', premium: true, palette: midnight },
  { id: 'aurora', label: 'Aurora', tagline: 'Northern lights over a cold sea', premium: true, palette: aurora },
  { id: 'ember', label: 'Ember', tagline: 'Charcoal and firelight', premium: true, palette: ember },
  { id: 'sakura', label: 'Sakura', tagline: 'Cherry blossom, soft and bright', premium: true, palette: sakura },
];

export const THEME_BY_ID: Record<string, ThemeDef> = Object.fromEntries(THEMES.map((t) => [t.id, t]));

export const PREMIUM_THEMES = THEMES.filter((t) => t.premium);

// ── Customisation ────────────────────────────────────────────────────────────

export type FontStyle = 'theme' | 'classic' | 'retro';

export interface ThemeCustom {
  accent: string | null;
  bubble: string | null;
  font: FontStyle;
}

export const DEFAULT_CUSTOM: ThemeCustom = { accent: null, bubble: null, font: 'theme' };

export const ACCENT_SWATCHES = ['#D6A657', '#FF3D8B', '#FF7A2F', '#FFB547', '#2FE6CB', '#4DE3A3', '#36B9E8', '#8DB6FF', '#8E6CF0', '#B03BD6', '#E5306E', '#C2412D'];
export const BUBBLE_SWATCHES = ['#1F4E40', '#7E1D66', '#0C857E', '#1D2B4A', '#2C3272', '#6B2418', '#7A3A5D', '#4B2BCF', '#3A3F47', '#8A5F1E'];

export function isCustomised(c: ThemeCustom): boolean {
  return !!c.accent || !!c.bubble || c.font !== 'theme';
}

/** A palette with the user's accent / bubble / font choices applied. */
export function applyCustom(p: Palette, c: ThemeCustom): Palette {
  if (!isCustomised(c)) return p;
  const d = p.name === 'dark';
  const out: Palette = { ...p, id: `${p.id}~${c.accent ?? ''}~${c.bubble ?? ''}~${c.font}` };
  if (c.accent) {
    const accentText = d
      ? contrast(c.accent, p.bg) >= 4.5 ? c.accent : mix(c.accent, '#FFFFFF', 0.35)
      : contrast(c.accent, p.bg) >= 4.5 ? c.accent : mix(c.accent, '#000000', 0.35);
    Object.assign(out, {
      accent: c.accent,
      accentHover: mix(c.accent, '#FFFFFF', 0.18),
      onAccent: inkOn(c.accent),
      accentText,
      accentTint: rgba(c.accent, d ? 0.12 : 0.14),
      accentTint2: rgba(c.accent, d ? 0.22 : 0.24),
      accentLine: rgba(accentText, 0.4),
      hatch: rgba(c.accent, 0.05),
      notice: d ? mix(c.accent, p.text, 0.55) : mix(c.accent, '#000000', 0.45),
    });
  }
  if (c.bubble) {
    const onMine = inkOn(c.bubble, '#14070F', '#FFFFFF');
    Object.assign(out, { mine: c.bubble, onMine, mineMeta: rgba(onMine, 0.65) });
  }
  if (c.font === 'retro') out.displayFont = RETRO_FONT;
  if (c.font === 'classic') out.displayFont = undefined;
  return out;
}
