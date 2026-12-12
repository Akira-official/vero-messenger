import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, useColorScheme } from 'react-native';
import { FONT_SETS, FontSet, Palette, TypeSet, buildType, dark, legacyColors, light } from './theme';
import { useAppearance } from './appearance';
import { THEME_BY_ID, applyCustom } from './themes';
import { useGold } from '../../features/premium/premium';
import { LanguageCode, applyLanguage, loadScriptFonts, resolveLanguage, scriptFor, scriptFontsLoaded } from '../i18n';

export interface Theme {
  c: Palette;
  f: FontSet;
  type: TypeSet;
  isDark: boolean;
  language: LanguageCode;
  key: string;
}

function makeTheme(c: Palette, base: FontSet, language: LanguageCode): Theme {
  // Theme display fonts (e.g. the retro face in Vice Nights) are Latin-only; Indic scripts keep Noto.
  const f = c.displayFont && base.script === 'latin' ? { ...base, display: c.displayFont, displayHeavy: c.displayFont } : base;
  return { c, f, type: buildType(c, f), isDark: c.name === 'dark', language, key: `${c.id}-${f.script}` };
}

const ThemeContext = createContext<Theme>(makeTheme(dark, FONT_SETS.latin, 'en'));

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const themePref = useAppearance((s) => s.theme);
  const langPref = useAppearance((s) => s.language);

  const language = resolveLanguage(langPref);
  const script = scriptFor(language);
  const [fontsReady, setFontsReady] = useState(() => scriptFontsLoaded(script));

  useEffect(() => {
    applyLanguage(language);
    if (scriptFontsLoaded(script)) {
      setFontsReady(true);
      return;
    }
    setFontsReady(false);
    let live = true;
    loadScriptFonts(script).then((ok) => live && setFontsReady(ok));
    return () => {
      live = false;
    };
  }, [language, script]);

  const custom = useAppearance((s) => s.custom);
  const gold = useGold().active;

  // Premium themes and customisation need Vero Gold; without it the choice falls back to System.
  const def = themePref === 'system' ? null : THEME_BY_ID[themePref];
  const usable = def && (!def.premium || gold) ? def : null;
  const basePalette = usable ? usable.palette : system === 'light' ? light : dark;
  // Until a script's fonts arrive, Latin fonts render (the OS falls back for the glyphs).
  const f = fontsReady ? FONT_SETS[script] : FONT_SETS.latin;

  const palette = useMemo(() => (gold ? applyCustom(basePalette, custom) : basePalette), [basePalette, custom, gold]);
  const value = useMemo(() => makeTheme(palette, f, language), [palette, f, language]);

  // Web: paint the page behind the app and the browser chrome in the theme's colours.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.style.backgroundColor = palette.bg;
    document.body.style.backgroundColor = palette.bg;
    document.documentElement.style.colorScheme = palette.name;
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', palette.bg);
  }, [palette.bg, palette.name]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/**
 * Theme-aware StyleSheet: `const useStyles = makeStyles((c, t, f) => ({...}))`,
 * then `const s = useStyles()` in the component. Cached per theme + script.
 */
export function makeStyles<T extends StyleSheet.NamedStyles<T>>(build: (c: Palette, t: TypeSet, f: FontSet) => T) {
  const cache = new Map<string, T>();
  return function useStyles(): T {
    const theme = useTheme();
    let styles = cache.get(theme.key);
    if (!styles) {
      styles = StyleSheet.create(build(theme.c, theme.type, theme.f)) as T;
      cache.set(theme.key, styles);
    }
    return styles;
  };
}

/** Legacy color names (Colors.textPrimary, …) for the current palette. */
export function useLegacyColors() {
  const { c } = useTheme();
  return useMemo(() => legacyColors(c), [c]);
}
