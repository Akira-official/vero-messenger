/**
 * Chat shortcuts (Android / iOS): your favourite and pinned chats appear when you long-press the
 * Vero app icon. On Android you can drag one onto the home screen to open that chat in one tap.
 * Only chat names leave the app (to the system launcher) — never message content.
 */

import { useEffect } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import * as QuickActions from 'expo-quick-actions';
import { useQuickActionCallback } from 'expo-quick-actions/hooks';
import { conversationTitle } from '../../shared/models/Message';
import { useAuthStore } from '../auth/useAuthStore';
import { useChatPrefsStore } from './useChatPrefsStore';
import { useChatsStore } from './useChatsStore';

const MAX_SHORTCUTS = 4;
const native = Platform.OS === 'android' || Platform.OS === 'ios';

function NativeChatShortcuts() {
  const userId = useAuthStore((st) => st.user?.id);
  const isDemo = useAuthStore((st) => st.isDemo);
  const conversations = useChatsStore((st) => st.conversations);
  const favorites = useChatPrefsStore((st) => st.favorites);

  useEffect(() => {
    const chosen = !userId || isDemo
      ? []
      : [
          ...conversations.filter((c) => favorites[c.id] && !c.archivedAt),
          ...conversations.filter((c) => !favorites[c.id] && c.pinnedAt && !c.archivedAt),
        ].slice(0, MAX_SHORTCUTS);
    void QuickActions.setItems(
      chosen.map((c) => ({ id: `chat:${c.id}`, title: conversationTitle(c), icon: Platform.OS === 'ios' ? 'message' : 'chat_shortcut', params: { href: `/chat/${c.id}` } }))
    ).catch(() => {});
  }, [userId, isDemo, conversations, favorites]);

  useQuickActionCallback((action) => {
    const href = action?.params?.href;
    if (typeof href === 'string' && /^\/chat\/[0-9a-f-]{36}$/i.test(href)) router.push(href as any);
  });
  return null;
}

/** Mount once inside the app layout. Renders nothing; does nothing on web/desktop. */
export function ChatShortcuts() {
  return native ? <NativeChatShortcuts /> : null;
}
