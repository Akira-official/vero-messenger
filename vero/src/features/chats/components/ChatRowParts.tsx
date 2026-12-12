/**
 * Chat list pieces shared by the Chats tab and the Archived screen: the row,
 * status ticks, pin/mute/favourite markers, and the per-chat action sheet
 * (favourite / pin / archive / mark read or unread / export / clear / delete).
 */

import React from 'react';
import { Platform, Text, View } from 'react-native';
import { Conversation, MessageStatus, conversationTitle } from '../../../shared/models/Message';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import i18n, { useT } from '../../../shared/i18n';
import { conversationPreview, listTime } from '../../../shared/i18n/format';
import { Avatar, Badge, Icon, Pressy, Rise, confirmAction } from '../../../shared/ui';
import { friendlyError } from '../../../core/network/supabase';
import { ActionSheet, notify, SheetOption } from '../../groups/components/ui';
import { useMessagesStore } from '../../messages/useMessagesStore';
import { isMuted } from '../chatList';
import { useChatsStore } from '../useChatsStore';
import { useMuteStore } from '../../notifications/useMuteStore';
import { useChatPrefsStore } from '../useChatPrefsStore';
import { exportChat } from '../chatExport';

export function StatusTicks({ status }: { status?: MessageStatus }) {
  const { c } = useTheme();
  switch (status) {
    case 'sending':
      return <Icon name="clock" size={14} color={c.faint} />;
    case 'failed':
      return <Icon name="info" size={14} color={c.danger} />;
    case 'delivered':
      return <Icon name="checks" size={15} color={c.faint} />;
    case 'read':
      return <Icon name="checks" size={15} color={c.success} />;
    case 'sent':
      return <Icon name="check" size={15} color={c.faint} />;
    default:
      return null;
  }
}

/** Mute and pin markers next to the chat name. */
export function ChatMarkers({ conversation }: { conversation: Conversation }) {
  const { c } = useTheme();
  const t = useT();
  // Mute state lives in the notifications feature; the row's own column is a fallback.
  const mutedUntil = useMuteStore((s) => s.mutes[conversation.id] ?? null);
  const favorite = useChatPrefsStore((s) => !!s.favorites[conversation.id]);
  return (
    <>
      {favorite && (
        <View accessibilityLabel={t('chats.favorite')}>
          <Icon name="star" size={14} color={c.accentText} />
        </View>
      )}
      {isMuted({ mutedUntil: mutedUntil ?? conversation.mutedUntil }) && (
        <View accessibilityLabel={t('mute.muted')}>
          <Icon name="bellOff" size={14} color={c.faint} />
        </View>
      )}
      {!!conversation.pinnedAt && (
        <View accessibilityLabel={t('chats.pinned')}>
          <Icon name="pin" size={14} color={c.accentText} />
        </View>
      )}
    </>
  );
}

/** One chat in a list: avatar, name with markers, time, preview, unread badge. */
export function ChatListRow({
  conversation: conv,
  index = 0,
  selected = false,
  onPress,
  onLongPress,
}: {
  conversation: Conversation;
  index?: number;
  selected?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const { c } = useTheme();
  const s = useStyles();
  const t = useT();
  const name = conversationTitle(conv);
  const markedUnread = useChatPrefsStore((st) => !!st.markedUnread[conv.id]);
  const unread = conv.unreadCount || 0;
  const pv = conversationPreview(t, conv);
  const group = conv.conversationType === 'group';

  return (
    <Rise index={index}>
      <Pressy
        onPress={onPress}
        onLongPress={onLongPress}
        scaleTo={0.98}
        accessibilityLabel={unread ? t('chats.unreadA11y', { name, count: unread }) : name}
        accessibilityHint={onLongPress ? t('chats.longPressHint') : undefined}
        accessibilityState={{ selected }}
        hoverStyle={!selected ? { backgroundColor: c.tint } : undefined}
        style={[s.row, selected && s.rowSelected]}
      >
        <Avatar name={name} size={52} square={group} icon={group ? 'users' : undefined} />
        <View style={s.main}>
          <View style={s.top}>
            <Text style={[s.name, (unread > 0 || markedUnread) && s.nameUnread]} numberOfLines={1}>
              {name}
            </Text>
            <ChatMarkers conversation={conv} />
            <Text style={[s.time, unread > 0 && { color: c.accentText }]}>{listTime(t, conv.lastMessage?.createdAt)}</Text>
          </View>
          <View style={s.bottom}>
            {conv.lastMessage?.isOwn && <StatusTicks status={conv.lastMessage.status ?? 'sent'} />}
            {pv.icon && <Icon name={pv.icon} size={15} color={unread ? c.text : c.faint} />}
            <Text style={[s.preview, unread > 0 && { color: c.text }]} numberOfLines={1}>
              {pv.text}
            </Text>
            {unread > 0 && !selected && <Badge count={unread} />}
            {unread === 0 && markedUnread && !selected && <View style={[s.unreadDot, { backgroundColor: c.accent }]} accessibilityLabel={t('chats.markedUnread')} />}
          </View>
        </View>
      </Pressy>
    </Rise>
  );
}

/** "Archived" entry at the top of the chat list. */
export function ArchivedEntry({ count, unread, onPress }: { count: number; unread: number; onPress: () => void }) {
  const { c } = useTheme();
  const s = useStyles();
  const t = useT();
  if (count === 0) return null;
  return (
    <Pressy onPress={onPress} scaleTo={0.98} hoverStyle={{ backgroundColor: c.tint }} style={[s.row, { marginTop: 10 }]} accessibilityLabel={t('chats.archived')}>
      <View style={s.archivedIcon}>
        <Icon name="archive" size={20} color={c.accentText} />
      </View>
      <Text style={[s.name, { flex: 1 }]}>{t('chats.archived')}</Text>
      {unread > 0 ? <Badge count={unread} /> : <Text style={s.time}>{count}</Text>}
    </Pressy>
  );
}

export function chatActionOptions(conversation: Conversation): SheetOption[] {
  const store = useChatsStore.getState();
  const run = (fn: () => Promise<void>, title: string) => () => void fn().catch((e) => notify(title, friendlyError(e)));
  const prefs = useChatPrefsStore.getState();
  const title = conversationTitle(conversation);
  const options: SheetOption[] = [];
  const favorite = !!prefs.favorites[conversation.id];
  options.push({
    label: favorite ? i18n.t('chats.unfavorite') : i18n.t('chats.addFavorite'),
    icon: 'star',
    onPress: () => {
      prefs.setFavorite(conversation.id, !favorite);
      // Favourites also become app-icon shortcuts on phones (see chatShortcuts.tsx).
      if (!favorite && Platform.OS !== 'web') notify(i18n.t('chats.shortcutHintTitle'), i18n.t('chats.shortcutHint'));
    },
  });
  if (!conversation.archivedAt) {
    options.push({
      label: conversation.pinnedAt ? i18n.t('chats.unpin') : i18n.t('chats.pin'),
      icon: 'pin',
      onPress: run(() => store.setPinned(conversation.id, !conversation.pinnedAt), i18n.t('chats.pinFailed')),
    });
  }
  options.push({
    label: conversation.archivedAt ? i18n.t('chats.unarchive') : i18n.t('chats.archive'),
    icon: 'archive',
    onPress: run(() => store.setArchived(conversation.id, !conversation.archivedAt), i18n.t('chats.archiveFailed')),
  });
  if (conversation.unreadCount > 0 || prefs.markedUnread[conversation.id]) {
    options.push({
      label: i18n.t('chats.markRead'),
      icon: 'checks',
      onPress: () => {
        prefs.setMarkedUnread(conversation.id, false);
        if (conversation.unreadCount > 0) run(() => useMessagesStore.getState().markConversationRead(conversation.id), i18n.t('chats.markReadFailed'))();
      },
    });
  } else {
    options.push({ label: i18n.t('chats.markUnread'), icon: 'chat', onPress: () => prefs.setMarkedUnread(conversation.id, true) });
  }
  options.push({
    label: i18n.t('chats.export'),
    icon: 'download',
    onPress: run(() => exportChat(conversation.id, title), i18n.t('chats.exportFailed')),
  });
  options.push({
    label: i18n.t('thread.clear'),
    icon: 'trash',
    onPress: () =>
      confirmAction({
        title: i18n.t('thread.clearTitle'),
        message: i18n.t('thread.clearBody'),
        confirmLabel: i18n.t('thread.clearConfirm'),
        destructive: true,
        onConfirm: () => void useMessagesStore.getState().clearLocalHistory(conversation.id),
      }),
  });
  options.push({
    label: i18n.t('chats.delete'),
    icon: 'trash',
    onPress: () =>
      confirmAction({
        title: i18n.t('chats.deleteTitle', { name: title }),
        message: i18n.t('chats.deleteBody'),
        confirmLabel: i18n.t('chats.delete'),
        destructive: true,
        onConfirm: async () => {
          prefs.setFavorite(conversation.id, false);
          prefs.setMarkedUnread(conversation.id, false);
          await useMessagesStore.getState().clearLocalHistory(conversation.id);
          if (!conversation.archivedAt) await store.setArchived(conversation.id, true).catch((e) => notify(i18n.t('chats.archiveFailed'), friendlyError(e)));
        },
      }),
  });
  return options;
}

export function ChatActionSheet({ conversation, onClose }: { conversation: Conversation | null; onClose: () => void }) {
  return (
    <ActionSheet
      visible={conversation !== null}
      title={conversation ? conversationTitle(conversation) : undefined}
      options={conversation ? chatActionOptions(conversation) : []}
      onClose={onClose}
    />
  );
}

const useStyles = makeStyles((c, t, f) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, marginHorizontal: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 18 },
  rowSelected: { backgroundColor: c.raised, borderWidth: 1, borderColor: c.line },
  main: { flex: 1, minWidth: 0, gap: 4 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flex: 1, fontFamily: f.semibold, fontSize: 16, color: c.text },
  nameUnread: { fontFamily: f.bold },
  time: { fontFamily: f.body, fontSize: 12, color: c.faint, marginLeft: 2 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 22 },
  preview: { flex: 1, fontFamily: f.body, fontSize: 14, color: c.muted },
  unreadDot: { width: 12, height: 12, borderRadius: 6, marginLeft: 4 },
  archivedIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: c.accentTint, borderWidth: 1, borderColor: c.accentTint2, alignItems: 'center', justifyContent: 'center' },
}));
