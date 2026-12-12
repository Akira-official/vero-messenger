// Settings → Themes: the free house themes, the Vero Gold collection (Vice Nights
// and friends) and theme customisation (accent, bubbles, display font).

import React from 'react';
import { ScrollView, Text, View, useColorScheme } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '../../../shared/i18n';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { Palette, dark, light } from '../../../shared/theme/theme';
import { ThemePreference, useAppearance } from '../../../shared/theme/appearance';
import {
  ACCENT_SWATCHES,
  BUBBLE_SWATCHES,
  FontStyle,
  PREMIUM_THEMES,
  RETRO_FONT,
  THEME_BY_ID,
  ThemeDef,
  VICE_GRADIENT,
  inkOn,
  isCustomised,
} from '../../../shared/theme/themes';
import { freeUntilLabel, useGold } from '../../premium/premium';
import { Eyebrow, Icon, IconButton, Pressy, Rise, ThemeGradient, notify, useLayout } from '../../../shared/ui';

// ── Pieces ──────────────────────────────────────────────────────────────────

/** A miniature chat drawn in a palette. */
function Mini({ p, tall }: { p: Palette; tall?: boolean }) {
  const h = tall ? 14 : 10;
  return (
    <View style={{ flex: 1, backgroundColor: p.bg, padding: tall ? 14 : 9, gap: tall ? 8 : 5, justifyContent: 'center' }}>
      <View style={{ alignSelf: 'flex-start', width: '62%', height: h, borderRadius: h / 2, backgroundColor: p.theirs, borderWidth: 1, borderColor: p.line }} />
      <View style={{ alignSelf: 'flex-end', width: '54%', height: h, borderRadius: h / 2, backgroundColor: p.mine }} />
      <View style={{ alignSelf: 'flex-start', width: '40%', height: h, borderRadius: h / 2, backgroundColor: p.theirs, borderWidth: 1, borderColor: p.line }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}>
        <View style={{ flex: 1, height: h - 1, borderRadius: h, backgroundColor: p.field }} />
        <View style={{ width: h - 1, height: h - 1, borderRadius: h, backgroundColor: p.accent }} />
      </View>
    </View>
  );
}

function Tag({ label, gold }: { label: string; gold?: boolean }) {
  const s = useStyles();
  if (gold) {
    return (
      <ThemeGradient colors={VICE_GRADIENT} direction="diagonal" radius={6} style={s.tag}>
        <Text style={[s.tagText, { color: '#FFFFFF' }]}>{label}</Text>
      </ThemeGradient>
    );
  }
  return (
    <View style={[s.tag, s.tagPlain]}>
      <Text style={s.tagText}>{label}</Text>
    </View>
  );
}

function ThemeCard({
  pref,
  def,
  palette,
  label,
  tagline,
  selected,
  locked,
  onPress,
  width,
}: {
  pref: ThemePreference;
  def?: ThemeDef;
  palette: Palette;
  label: string;
  tagline?: string;
  selected: boolean;
  locked: boolean;
  onPress: () => void;
  width: number | `${number}%`;
}) {
  const { c, f } = useTheme();
  const s = useStyles();
  const t = useT();
  const system = pref === 'system';
  return (
    <Pressy
      onPress={onPress}
      scaleTo={0.97}
      style={{ width, gap: 8 }}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
    >
      <View style={[s.tile, selected && { borderColor: c.accent, borderWidth: 2 }]}>
        {system ? (
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <View style={{ flex: 1, overflow: 'hidden' }}>
              <View style={{ width: '200%', height: '100%' }}>
                <Mini p={light} />
              </View>
            </View>
            <View style={{ flex: 1, overflow: 'hidden' }}>
              <View style={{ width: '200%', height: '100%', marginLeft: '-100%' }}>
                <Mini p={dark} />
              </View>
            </View>
          </View>
        ) : (
          <Mini p={palette} />
        )}
        {palette.gradient && !system ? <ThemeGradient colors={palette.gradient} style={s.tileStrip} /> : null}
        <View style={s.tileTags}>
          {def?.isNew ? <Tag label={t('themes.new', { defaultValue: 'New' })} /> : null}
          {def?.premium ? <Tag gold label={t('themes.gold', { defaultValue: 'Gold' })} /> : null}
        </View>
        {locked ? (
          <View style={s.lock}>
            <Icon name="lock" size={14} color="#FFFFFF" />
          </View>
        ) : null}
        {selected && (
          <Animated.View entering={FadeIn} style={s.tileCheck}>
            <Icon name="check" size={12} color={c.onAccent} strokeWidth={2.6} />
          </Animated.View>
        )}
      </View>
      <View style={{ gap: 1, paddingHorizontal: 2 }}>
        <Text style={[s.tileLabel, selected && { color: c.text }, palette.displayFont && f.script === 'latin' ? { fontFamily: palette.displayFont, fontSize: 15 } : null]} numberOfLines={1}>
          {label}
        </Text>
        {tagline ? (
          <Text style={s.tileTagline} numberOfLines={2}>
            {tagline}
          </Text>
        ) : null}
      </View>
    </Pressy>
  );
}

function Swatch({ color, selected, onPress, label }: { color: string | null; selected: boolean; onPress: () => void; label: string }) {
  const { c } = useTheme();
  const s = useStyles();
  return (
    <Pressy onPress={onPress} scaleTo={0.9} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={label}>
      <View style={[s.swatchRing, selected && { borderColor: c.text }]}>
        {color ? (
          <View style={[s.swatch, { backgroundColor: color }]}>
            {selected ? <Icon name="check" size={14} color={inkOn(color)} strokeWidth={2.6} /> : null}
          </View>
        ) : (
          <View style={[s.swatch, { backgroundColor: c.field, borderWidth: 1, borderColor: c.line2 }]}>
            <Icon name="refresh" size={14} color={c.muted} />
          </View>
        )}
      </View>
    </Pressy>
  );
}

function Segment<T extends string>({ value, options, onChange }: { value: T; options: { key: T; label: string; font?: string }[]; onChange: (v: T) => void }) {
  const { c } = useTheme();
  const s = useStyles();
  return (
    <View style={s.segment} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressy key={o.key} onPress={() => onChange(o.key)} scaleTo={0.96} style={[s.segItem, on && { backgroundColor: c.accent }]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={o.label}>
            <Text style={[s.segText, o.font ? { fontFamily: o.font } : null, on && { color: c.onAccent }]}>{o.label}</Text>
          </Pressy>
        );
      })}
    </View>
  );
}

/** The live preview at the top: a little chat in the current theme. */
function Preview() {
  const { c, type, f } = useTheme();
  const s = useStyles();
  const t = useT();
  const themePref = useAppearance((st) => st.theme);
  const def = themePref === 'system' ? null : THEME_BY_ID[themePref];
  return (
    <View style={s.preview}>
      {c.gradient ? <ThemeGradient direction="vertical" opacity={0.28} style={s.previewGlow} /> : null}
      <View style={s.previewHead}>
        <View style={[s.previewAvatar, { backgroundColor: c.accent }]}>
          <Text style={{ fontFamily: f.display, fontSize: 15, color: c.onAccent }}>V</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.h3, { fontSize: 17 }]} numberOfLines={1}>
            {def ? def.label : t('settings.themes.system', { defaultValue: 'System' })}
          </Text>
          <Text style={type.small}>{t('themes.previewOnline', { defaultValue: 'online' })}</Text>
        </View>
      </View>
      <View style={{ gap: 6, padding: 14, paddingTop: 4 }}>
        <View style={[s.bubble, { alignSelf: 'flex-start', backgroundColor: c.theirs, borderColor: c.line, borderWidth: 1 }]}>
          <Text style={[type.body, { fontSize: 14 }]}>{t('themes.previewThem', { defaultValue: 'Meet at the beach at sunset? 🌴' })}</Text>
        </View>
        <View style={[s.bubble, { alignSelf: 'flex-end', backgroundColor: c.mine }]}>
          <Text style={[type.body, { fontSize: 14, color: c.onMine }]}>{t('themes.previewMe', { defaultValue: "On my way. Neon's already on." })}</Text>
          <Text style={{ fontFamily: f.medium, fontSize: 10, color: c.mineMeta, alignSelf: 'flex-end', marginTop: 2 }}>9:41 ✓✓</Text>
        </View>
        <View style={s.previewComposer}>
          <Text style={[type.caption, { flex: 1, color: c.placeholder }]}>{t('themes.previewType', { defaultValue: 'Message' })}</Text>
          <View style={[s.previewSend, { backgroundColor: c.accent }]}>
            <Icon name="send" size={14} color={c.onAccent} />
          </View>
        </View>
      </View>
    </View>
  );
}

// ── Screen ──────────────────────────────────────────────────────────────────

export default function ThemesScreen() {
  const insets = useSafeAreaInsets();
  const { c, type, f } = useTheme();
  const s = useStyles();
  const t = useT();
  const { isWide, width } = useLayout();
  const system = useColorScheme();
  const gold = useGold();

  const themePref = useAppearance((st) => st.theme);
  const setTheme = useAppearance((st) => st.setTheme);
  const custom = useAppearance((st) => st.custom);
  const setCustom = useAppearance((st) => st.setCustom);
  const resetCustom = useAppearance((st) => st.resetCustom);

  const contentWidth = Math.min(width, 860) - 32;
  const cols = contentWidth > 640 ? 4 : contentWidth > 420 ? 3 : 2;
  const cardW = Math.floor((contentWidth - (cols - 1) * 12) / cols);

  const needGold = () =>
    notify(
      t('themes.goldTitle', { defaultValue: 'Vero Gold' }),
      t('themes.goldNeeded', { defaultValue: 'This is a Vero Gold perk. Gold themes are coming back soon.' })
    );

  const pick = (pref: ThemePreference) => {
    const def = pref === 'system' ? null : THEME_BY_ID[pref];
    if (def?.premium && !gold.active) return needGold();
    setTheme(pref);
  };
  const customize = (patch: Parameters<typeof setCustom>[0]) => (gold.active ? setCustom(patch) : needGold());

  const free: { pref: ThemePreference; palette: Palette; label: string; tagline: string; def?: ThemeDef }[] = [
    { pref: 'system', palette: system === 'light' ? light : dark, label: t('settings.themes.system', { defaultValue: 'System' }), tagline: t('themes.systemHint', { defaultValue: 'Follows your device' }) },
    { pref: 'dark', palette: dark, def: THEME_BY_ID.dark, label: THEME_BY_ID.dark.label, tagline: THEME_BY_ID.dark.tagline },
    { pref: 'light', palette: light, def: THEME_BY_ID.light, label: THEME_BY_ID.light.label, tagline: THEME_BY_ID.light.tagline },
  ];

  const fontOptions: { key: FontStyle; label: string; font?: string }[] = [
    { key: 'theme', label: t('themes.fontTheme', { defaultValue: 'Theme' }) },
    { key: 'classic', label: t('themes.fontClassic', { defaultValue: 'Classic' }), font: 'BricolageGrotesque_700Bold' },
    { key: 'retro', label: t('themes.fontRetro', { defaultValue: 'Retro' }), font: RETRO_FONT },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <IconButton icon="back" label={t('common.back', { defaultValue: 'Back' })} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))} />
        <Text style={[type.h3, { flex: 1 }]}>{t('themes.title', { defaultValue: 'Themes' })}</Text>
      </View>
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 40 }]}>
        <View style={{ width: '100%', maxWidth: 860, alignSelf: 'center', gap: 22 }}>
          <Rise index={0}>
            <Preview />
          </Rise>

          {/* Vero Gold banner */}
          <Rise index={1}>
            <ThemeGradient colors={VICE_GRADIENT} direction="diagonal" radius={20} style={s.banner}>
              <View style={s.sun} />
              <Text style={s.bannerEyebrow}>VERO GOLD</Text>
              <Text style={s.bannerTitle}>{t('themes.bannerTitle', { defaultValue: 'Vice Nights is here' })}</Text>
              <Text style={s.bannerBody}>
                {gold.entitled
                  ? t('themes.bannerMember', { defaultValue: 'You have Vero Gold. Every premium theme and all customisation are yours.' })
                  : gold.launchOffer
                    ? t('themes.bannerOffer', { date: freeUntilLabel(), defaultValue: 'Premium themes and customisation are free for everyone until {{date}}. Make Vero yours.' })
                    : t('themes.bannerEnded', { defaultValue: 'The free launch window has ended. Premium themes need Vero Gold.' })}
              </Text>
              {themePref !== 'vice' && gold.active ? (
                <Pressy onPress={() => setTheme('vice')} scaleTo={0.96} style={s.bannerBtn} accessibilityLabel={t('themes.tryVice', { defaultValue: 'Try Vice Nights' })}>
                  <Text style={s.bannerBtnText}>{t('themes.tryVice', { defaultValue: 'Try Vice Nights' })}</Text>
                </Pressy>
              ) : null}
            </ThemeGradient>
          </Rise>

          <Rise index={2} style={{ gap: 10 }}>
            <Eyebrow style={{ paddingHorizontal: 4 }}>{t('themes.standard', { defaultValue: 'Standard' })}</Eyebrow>
            <View style={s.grid} accessibilityRole="radiogroup">
              {free.map((x) => (
                <ThemeCard key={x.pref} pref={x.pref} def={x.def} palette={x.palette} label={x.label} tagline={x.tagline} selected={themePref === x.pref} locked={false} onPress={() => pick(x.pref)} width={cardW} />
              ))}
            </View>
          </Rise>

          <Rise index={3} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
              <Eyebrow>{t('themes.premium', { defaultValue: 'Vero Gold themes' })}</Eyebrow>
              <Tag gold label={t('themes.gold', { defaultValue: 'Gold' })} />
            </View>
            <View style={s.grid} accessibilityRole="radiogroup">
              {PREMIUM_THEMES.map((d) => (
                <ThemeCard key={d.id} pref={d.id} def={d} palette={d.palette} label={d.label} tagline={d.tagline} selected={themePref === d.id} locked={!gold.active} onPress={() => pick(d.id)} width={cardW} />
              ))}
            </View>
          </Rise>

          <Rise index={4} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
              <Eyebrow>{t('themes.customize', { defaultValue: 'Customize' })}</Eyebrow>
              <Tag gold label={t('themes.gold', { defaultValue: 'Gold' })} />
              <View style={{ flex: 1 }} />
              {isCustomised(custom) ? (
                <Pressy onPress={resetCustom} scaleTo={0.95} accessibilityLabel={t('themes.reset', { defaultValue: 'Reset' })}>
                  <Text style={[type.label, { color: c.accentText }]}>{t('themes.reset', { defaultValue: 'Reset' })}</Text>
                </Pressy>
              ) : null}
            </View>
            <View style={s.card}>
              <Text style={s.cardLabel}>{t('themes.accent', { defaultValue: 'Accent colour' })}</Text>
              <Text style={type.caption}>{t('themes.accentHint', { defaultValue: 'Buttons, links, highlights and the send button.' })}</Text>
              <View style={s.swatches}>
                <Swatch color={null} selected={!custom.accent} onPress={() => customize({ accent: null })} label={t('themes.themeDefault', { defaultValue: 'Theme default' })} />
                {ACCENT_SWATCHES.map((col) => (
                  <Swatch key={col} color={col} selected={custom.accent === col} onPress={() => customize({ accent: col })} label={col} />
                ))}
              </View>

              <View style={s.sep} />
              <Text style={s.cardLabel}>{t('themes.bubble', { defaultValue: 'Your message bubbles' })}</Text>
              <View style={s.swatches}>
                <Swatch color={null} selected={!custom.bubble} onPress={() => customize({ bubble: null })} label={t('themes.themeDefault', { defaultValue: 'Theme default' })} />
                {BUBBLE_SWATCHES.map((col) => (
                  <Swatch key={col} color={col} selected={custom.bubble === col} onPress={() => customize({ bubble: col })} label={col} />
                ))}
              </View>

              <View style={s.sep} />
              <Text style={s.cardLabel}>{t('themes.font', { defaultValue: 'Heading font' })}</Text>
              {f.script !== 'latin' ? <Text style={type.caption}>{t('themes.fontLatinOnly', { defaultValue: 'Theme fonts apply to English text.' })}</Text> : null}
              <Segment value={custom.font} options={fontOptions} onChange={(v) => customize({ font: v })} />
            </View>
          </Rise>
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c, t, f) => ({
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.line, backgroundColor: c.bg },
  body: { padding: 16, gap: 22 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { height: 112, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: c.line2, backgroundColor: c.panel },
  tileStrip: { position: 'absolute', left: 0, right: 0, top: 0, height: 4 },
  tileTags: { position: 'absolute', left: 8, top: 10, flexDirection: 'row', gap: 4 },
  tileCheck: { position: 'absolute', right: 8, top: 10, width: 22, height: 22, borderRadius: 11, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  lock: { position: 'absolute', right: 8, bottom: 8, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  tileLabel: { fontFamily: f.semibold, fontSize: 14, color: c.muted },
  tileTagline: { fontFamily: f.body, fontSize: 12, lineHeight: 16, color: c.faint },
  tag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  tagPlain: { backgroundColor: c.text },
  tagText: { fontFamily: f.bold, fontSize: 9.5, letterSpacing: 0.6, color: c.bg, textTransform: 'uppercase' },
  card: { backgroundColor: c.panel, borderRadius: 18, borderWidth: 1, borderColor: c.line, padding: 16, gap: 10 },
  cardLabel: { fontFamily: f.semibold, fontSize: 15, color: c.text },
  sep: { height: 1, backgroundColor: c.line, marginVertical: 6 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatchRing: { padding: 2, borderRadius: 22, borderWidth: 2, borderColor: 'transparent' },
  swatch: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  segment: { flexDirection: 'row', backgroundColor: c.field, borderRadius: 12, padding: 4, gap: 4 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9 },
  segText: { fontFamily: f.semibold, fontSize: 14, color: c.muted },
  preview: { borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: c.line2, backgroundColor: c.bg },
  previewGlow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '70%' },
  previewHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderBottomWidth: 1, borderBottomColor: c.line, backgroundColor: c.panel },
  previewAvatar: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '78%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  previewComposer: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, paddingLeft: 14, paddingRight: 5, height: 40, borderRadius: 20, backgroundColor: c.field },
  previewSend: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  banner: { padding: 20, gap: 6, minHeight: 150, justifyContent: 'flex-end' },
  sun: { position: 'absolute', right: -30, top: -40, width: 160, height: 160, borderRadius: 80, backgroundColor: 'rgba(255,230,160,0.35)' },
  bannerEyebrow: { fontFamily: RETRO_FONT, fontSize: 13, letterSpacing: 3, color: 'rgba(255,255,255,0.9)' },
  bannerTitle: { fontFamily: RETRO_FONT, fontSize: 30, lineHeight: 36, color: '#FFFFFF', textShadowColor: 'rgba(80,0,60,0.45)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 8 },
  bannerBody: { fontFamily: f.medium, fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.95)', maxWidth: 520 },
  bannerBtn: { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, backgroundColor: '#13081F' },
  bannerBtnText: { fontFamily: f.semibold, fontSize: 14, color: '#FFFFFF' },
}));
