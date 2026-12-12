/**
 * Device-local appearance preferences: colour theme, theme customisation and app language.
 * Theme and language default to following the system.
 */

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ThemeId, ThemeCustom } from './themes';

/** 'system' follows the device; anything else is a theme id from themes.ts. */
export type ThemePreference = 'system' | ThemeId;
export type LanguagePreference = 'system' | 'en' | 'hi' | 'bn' | 'ta' | 'te' | 'mr';

const NO_CUSTOM: ThemeCustom = { accent: null, bubble: null, font: 'theme' };

interface AppearanceState {
  theme: ThemePreference;
  custom: ThemeCustom;
  language: LanguagePreference;
  hydrated: boolean;
  setTheme: (theme: ThemePreference) => void;
  setCustom: (patch: Partial<ThemeCustom>) => void;
  resetCustom: () => void;
  setLanguage: (language: LanguagePreference) => void;
}

export const useAppearance = create<AppearanceState>()(
  persist(
    (set) => ({
      theme: 'system',
      custom: NO_CUSTOM,
      language: 'system',
      hydrated: false,
      setTheme: (theme) => set({ theme }),
      setCustom: (patch) => set((s) => ({ custom: { ...s.custom, ...patch } })),
      resetCustom: () => set({ custom: NO_CUSTOM }),
      setLanguage: (language) => set({ language }),
    }),
    {
      name: 'vero-appearance',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ theme, custom, language }) => ({ theme, custom, language }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppearanceState>;
        return { ...current, ...p, custom: { ...NO_CUSTOM, ...(p.custom ?? {}) } };
      },
      onRehydrateStorage: () => () => useAppearance.setState({ hydrated: true }),
    }
  )
);
