/**
 * Device-local Spaces preferences (the "Spaces" category in settings).
 * Modelled on Discord's User Settings, limited to options Vero actually honours.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type MessageDisplay = 'cozy' | 'compact';
export type RoleColorMode = 'names' | 'dot' | 'off';
export type InputMode = 'voice' | 'ptt';
export type DefaultNotify = 'all' | 'mentions' | 'nothing';
export type TimeFormat = '12h' | '24h';

export interface SpacesPrefs {
  // Appearance
  messageDisplay: MessageDisplay;
  fontSize: number;
  timeFormat: TimeFormat;
  showMemberList: boolean;
  // Accessibility
  reduceMotion: boolean;
  roleColors: RoleColorMode;
  revealSpoilers: boolean;
  // Voice
  inputMode: InputMode;
  pttKey: string;
  pttKeyLabel: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  inputDeviceId: string;
  outputDeviceId: string;
  joinMuted: boolean;
  // Text & media
  enterToSend: boolean;
  convertEmoticons: boolean;
  sendTyping: boolean;
  inlineImages: boolean;
  // Notifications
  defaultNotify: DefaultNotify;
  suppressEveryone: boolean;
  suppressRoles: boolean;
  // Advanced
  developerMode: boolean;
}

export const PREF_DEFAULTS: SpacesPrefs = {
  messageDisplay: 'cozy',
  fontSize: 15,
  timeFormat: '12h',
  showMemberList: true,
  reduceMotion: false,
  roleColors: 'names',
  revealSpoilers: false,
  inputMode: 'voice',
  pttKey: '`',
  pttKeyLabel: '`',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  inputDeviceId: 'default',
  outputDeviceId: 'default',
  joinMuted: false,
  enterToSend: true,
  convertEmoticons: true,
  sendTyping: true,
  inlineImages: true,
  defaultNotify: 'all',
  suppressEveryone: false,
  suppressRoles: false,
  developerMode: false,
};

interface PrefsState extends SpacesPrefs {
  set: <K extends keyof SpacesPrefs>(key: K, value: SpacesPrefs[K]) => void;
  reset: () => void;
}

export const useSpacesPrefs = create<PrefsState>()(
  persist(
    (set) => ({
      ...PREF_DEFAULTS,
      set: (key, value) => set({ [key]: value } as Partial<PrefsState>),
      reset: () => set({ ...PREF_DEFAULTS }),
    }),
    {
      name: 'vero-spaces-prefs',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => {
        const out: Partial<SpacesPrefs> = {};
        (Object.keys(PREF_DEFAULTS) as (keyof SpacesPrefs)[]).forEach((k) => ((out as any)[k] = s[k]));
        return out;
      },
    },
  ),
);

export const getPrefs = () => useSpacesPrefs.getState();

/** Classic text emoticons → emoji, applied on send when enabled. */
const EMOTICONS: [RegExp, string][] = [
  [/(^|\s):-?\)(?=\s|$)/g, '$1🙂'],
  [/(^|\s):-?D(?=\s|$)/g, '$1😄'],
  [/(^|\s):-?\((?=\s|$)/g, '$1🙁'],
  [/(^|\s);-?\)(?=\s|$)/g, '$1😉'],
  [/(^|\s):-?[pP](?=\s|$)/g, '$1😛'],
  [/(^|\s):-?[oO](?=\s|$)/g, '$1😮'],
  [/(^|\s):'\((?=\s|$)/g, '$1😢'],
  [/(^|\s)<3(?=\s|$)/g, '$1❤️'],
  [/(^|\s)xD(?=\s|$)/g, '$1😆'],
];

export function convertEmoticons(text: string): string {
  if (/```|`/.test(text)) return text; // leave code alone
  return EMOTICONS.reduce((t, [re, rep]) => t.replace(re, rep), text);
}
