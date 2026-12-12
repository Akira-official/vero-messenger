/**
 * Device-local chat list preferences. Nothing here is sent to the server.
 */

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

type Flags = Record<string, true>;

interface ChatPrefsState {
  /** Archived chats stay archived when new messages arrive. */
  keepArchived: boolean;
  setKeepArchived: (value: boolean) => void;
  /** Download photos people send you automatically. Off by default so nothing a stranger sends lands on the device unasked. */
  autoDownloadPhotos: boolean;
  setAutoDownloadPhotos: (value: boolean) => void;
  /** Chats the user starred as favourites (shown under the "Favourites" filter). */
  favorites: Flags;
  setFavorite: (conversationId: string, value: boolean) => void;
  /** Chats the user marked as unread; cleared when the chat is opened. */
  markedUnread: Flags;
  setMarkedUnread: (conversationId: string, value: boolean) => void;
}

function toggle(flags: Flags, id: string, value: boolean): Flags {
  if (value === !!flags[id]) return flags;
  const next = { ...flags };
  if (value) next[id] = true;
  else delete next[id];
  return next;
}

export const useChatPrefsStore = create<ChatPrefsState>()(
  persist(
    (set) => ({
      keepArchived: false,
      setKeepArchived: (keepArchived) => set({ keepArchived }),
      autoDownloadPhotos: false,
      setAutoDownloadPhotos: (autoDownloadPhotos) => set({ autoDownloadPhotos }),
      favorites: {},
      setFavorite: (id, value) => set((s) => ({ favorites: toggle(s.favorites, id, value) })),
      markedUnread: {},
      setMarkedUnread: (id, value) => set((s) => ({ markedUnread: toggle(s.markedUnread, id, value) })),
    }),
    {
      name: 'vero-chat-prefs',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ keepArchived, autoDownloadPhotos, favorites, markedUnread }) => ({ keepArchived, autoDownloadPhotos, favorites, markedUnread }),
    }
  )
);
