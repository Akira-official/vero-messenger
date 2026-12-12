/** Device-local favorites + recents for the Spaces media picker (nothing leaves the device). */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SpaceMedia } from './spaceMedia';
import { mediaToken } from './spaceMedia';

export type ShelfItem = SpaceMedia;

interface Shelf {
  favorites: ShelfItem[];
  recentMedia: ShelfItem[];
  recentEmoji: string[];
  toggleFavorite: (m: ShelfItem) => void;
  isFavorite: (m: ShelfItem) => boolean;
  addRecent: (m: ShelfItem) => void;
  addRecentEmoji: (e: string) => void;
}

const same = (a: ShelfItem, b: ShelfItem) => mediaToken(a) === mediaToken(b);

export const useMediaShelf = create<Shelf>()(
  persist(
    (set, get) => ({
      favorites: [],
      recentMedia: [],
      recentEmoji: [],
      toggleFavorite: (m) =>
        set((s) => ({ favorites: s.favorites.some((f) => same(f, m)) ? s.favorites.filter((f) => !same(f, m)) : [m, ...s.favorites].slice(0, 200) })),
      isFavorite: (m) => get().favorites.some((f) => same(f, m)),
      addRecent: (m) => set((s) => ({ recentMedia: [m, ...s.recentMedia.filter((r) => !same(r, m))].slice(0, 30) })),
      addRecentEmoji: (e) => set((s) => ({ recentEmoji: [e, ...s.recentEmoji.filter((r) => r !== e)].slice(0, 32) })),
    }),
    {
      name: 'vero-spaces-media-shelf',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ favorites: s.favorites, recentMedia: s.recentMedia, recentEmoji: s.recentEmoji }),
    },
  ),
);
