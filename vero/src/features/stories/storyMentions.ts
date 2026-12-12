/**
 * Story @mentions: after posting, each mentioned contact gets a normal end-to-end encrypted
 * message in your direct chat ("mentioned you in their story"), like Instagram. Only people you
 * already have a direct chat with can be mentioned (they're the story audience anyway).
 */

import i18n from '../../shared/i18n';
import { useChatsStore } from '../chats/useChatsStore';
import { useMessagesStore } from '../messages/useMessagesStore';

export async function notifyStoryMentions(userIds: string[]): Promise<void> {
  const wanted = new Set(userIds);
  const chats = useChatsStore.getState().conversations.filter((c) => c.conversationType === 'direct' && c.otherUser && wanted.has(c.otherUser.id));
  const body = i18n.t('stories.mentionMessage');
  for (const chat of chats) {
    try {
      await useMessagesStore.getState().send(chat.id, { t: 'text', body });
    } catch {
      // Best effort: the story itself is already posted.
    }
  }
}
