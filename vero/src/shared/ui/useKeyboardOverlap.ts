import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardEvent, Platform, View } from 'react-native';

/**
 * Android only: how many pixels of `ref`'s view are hidden behind the on-screen keyboard.
 *
 * With edge-to-edge (Expo SDK 53+) Android no longer resizes the window for the keyboard, so the
 * chat composer ended up underneath it. Instead of guessing the window mode, we measure: after the
 * keyboard opens, compare the view's bottom edge with the keyboard's top edge and pad by the
 * difference. If the system did resize the window, the overlap is 0 and nothing changes.
 * iOS keeps using KeyboardAvoidingView; web resizes via `interactive-widget=resizes-content`.
 */
export function useKeyboardOverlap(ref: React.RefObject<View | null>): number {
  const [overlap, setOverlap] = useState(0);
  const current = useRef(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = (e: KeyboardEvent) => {
      const keyboardTop = e.endCoordinates.screenY;
      // Let any window resize settle before measuring.
      clearTimeout(timer);
      timer = setTimeout(() => {
        ref.current?.measureInWindow((_x, y, _w, h) => {
          const bottomWithoutPad = y + h - current.current;
          const next = Math.max(0, Math.round(bottomWithoutPad - keyboardTop));
          current.current = next;
          setOverlap(next);
        });
      }, 60);
    };
    const show = Keyboard.addListener('keyboardDidShow', measure);
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      clearTimeout(timer);
      current.current = 0;
      setOverlap(0);
    });
    return () => {
      clearTimeout(timer);
      show.remove();
      hide.remove();
    };
  }, [ref]);

  return overlap;
}
