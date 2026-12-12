/**
 * Desktop/web keyboard shortcuts for Spaces (listed in Spaces settings → Keybinds),
 * plus the push-to-talk key, which works anywhere in Vero while you're in voice.
 */
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSpacesStore } from '../stores/useSpacesStore';
import { getPrefs } from '../stores/useSpacesPrefs';
import { isThread } from '../models';
import type { Channel } from '../models';

export function useSpacesShortcuts(opts: { channelOrder: Channel[]; selectedId?: string; onSelect: (c: Channel) => void }) {
  const focused = useRef(false);
  const latest = useRef(opts);
  latest.current = opts;

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
      };
    }, []),
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const st = () => useSpacesStore.getState();

    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };

    const onDown = (e: KeyboardEvent) => {
      const p = getPrefs();
      // Push to talk: global while connected, ignored while typing in a field.
      if (p.inputMode === 'ptt' && e.code === p.pttKey && !isTyping(e)) {
        if (!e.repeat) st().setPushToTalk(true);
        e.preventDefault();
        return;
      }
      if (!focused.current) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const { channelOrder, selectedId, onSelect } = latest.current;

      if (e.altKey && !ctrl && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const list = channelOrder.filter((c) => c.type !== 'category' && !isThread(c.type));
        if (!list.length) return;
        const i = Math.max(0, list.findIndex((c) => c.id === selectedId));
        const next = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
        e.preventDefault();
        onSelect(next);
        return;
      }
      if (e.altKey && ctrl && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const { spaceOrder, activeSpaceId, openSpace } = st();
        if (!spaceOrder.length) return;
        const i = Math.max(0, spaceOrder.indexOf(activeSpaceId ?? ''));
        e.preventDefault();
        openSpace(spaceOrder[(i + (e.key === 'ArrowDown' ? 1 : -1) + spaceOrder.length) % spaceOrder.length]);
        return;
      }
      if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'k') {
        const sid = st().activeSpaceId;
        if (sid) {
          e.preventDefault();
          router.push(`/space/${sid}/search` as any);
        }
        return;
      }
      if (ctrl && e.key === ',') {
        e.preventDefault();
        router.push('/space/preferences' as any);
        return;
      }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        st().toggleMute();
        return;
      }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        st().toggleDeafen();
        return;
      }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        router.navigate('/(tabs)/chats' as any);
        return;
      }
      if (e.key === 'Escape' && !isTyping(e) && selectedId) {
        st().ack(selectedId);
      }
    };

    const onUp = (e: KeyboardEvent) => {
      const p = getPrefs();
      if (p.inputMode === 'ptt' && e.code === p.pttKey) st().setPushToTalk(false);
    };
    const onBlur = () => st().setPushToTalk(false);

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
}
