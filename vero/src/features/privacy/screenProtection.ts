/**
 * Per-chat "Screenshot protection".
 *
 * Either person in a chat can turn it on; the choice travels to the other side as an end-to-end
 * encrypted `{ t: 'screen' }` message (like the disappearing-messages timer), so it applies to both.
 * While the chat is open:
 *   - Android: the window is marked secure — screenshots and screen-recording apps capture black.
 *   - Windows / macOS desktop app: the window is hidden from screen capture.
 *   - Browsers cannot block screenshots; the chat says so instead of pretending.
 * Nothing can stop someone photographing the screen with another device.
 */

import { useEffect } from 'react';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ScreenCapture from 'expo-screen-capture';

interface ScreenProtectionState {
  chats: Record<string, true>;
  set: (conversationId: string, on: boolean) => void;
}

export const useScreenProtectionStore = create<ScreenProtectionState>()(
  persist(
    (set) => ({
      chats: {},
      set: (id, on) =>
        set((s) => {
          if (on === !!s.chats[id]) return s;
          const chats = { ...s.chats };
          if (on) chats[id] = true;
          else delete chats[id];
          return { chats };
        }),
    }),
    { name: 'vero-screen-protection', storage: createJSONStorage(() => AsyncStorage) }
  )
);

type DesktopBridge = { setScreenProtection?: (on: boolean) => void };
const desktop = (): DesktopBridge | undefined => (globalThis as any).veroDesktop;

/** Where protection really works. */
export function screenProtectionSupported(): boolean {
  if (Platform.OS === 'android' || Platform.OS === 'ios') return true;
  return typeof desktop()?.setScreenProtection === 'function';
}

/** Applies protection while `active` (and the calling screen is mounted). */
export function useScreenProtection(conversationId: string | undefined, active: boolean): void {
  useEffect(() => {
    if (!conversationId || !active) return;
    const key = `chat-${conversationId}`;
    if (Platform.OS === 'android' || Platform.OS === 'ios') {
      void ScreenCapture.preventScreenCaptureAsync(key).catch(() => {});
      return () => void ScreenCapture.allowScreenCaptureAsync(key).catch(() => {});
    }
    const bridge = desktop();
    if (typeof bridge?.setScreenProtection === 'function') {
      bridge.setScreenProtection(true);
      return () => bridge.setScreenProtection?.(false);
    }
    return undefined;
  }, [conversationId, active]);
}
