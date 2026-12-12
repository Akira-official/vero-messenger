/**
 * Text / announcement / thread channel: header, inverted message list with grouping,
 * "new" divider, message actions, threads, pins, edit.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardOverlap } from '../../../shared/ui/useKeyboardOverlap';
import { useSpacesPrefs } from '../stores/useSpacesPrefs';
import { mediaLabel } from '../media/spaceMedia';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useChannel, useChannelPerms, useMyId, useSpace, useSpaceData, useThreads } from '../stores/selectors';
import { has, P } from '../permissions/bits';
import type { Channel, ChannelMessage } from '../models';
import { isThread } from '../models';
import { Backdrop, Button, ChannelIcon, EmptyState, Field, Hoverable, Ico, MenuItem, Sheet, ToggleRow, glass, spacesStyles, useLayout, useS } from './ui';
import { MessageItem, formatTime } from './Message';
import { Composer } from './Composer';
import { EmojiPicker } from './EmojiPicker';
import * as Clipboard from './clipboard';
import { ChannelHeader } from './ChannelHeader';
import { CreateChannelSheet, InviteSheet } from './sheets';
import { router } from 'expo-router';

const EMPTY: ChannelMessage[] = [];

export function TextChannelView({
  spaceId, channelId, onBack, onOpenThread, onToggleMembers, membersOpen, onPressUser, onSelectChannel, compactHeader,
}: {
  spaceId: string;
  channelId: string;
  onBack?: () => void;
  onOpenThread: (threadId: string) => void;
  onToggleMembers?: () => void;
  membersOpen?: boolean;
  onPressUser: (userId: string) => void;
  onSelectChannel?: (channelId: string) => void;
  compactHeader?: boolean;
}) {
  const S = useS();
  const styles = useStyles();
  const channel = useChannel(spaceId, channelId);
  const space = useSpace(spaceId);
  const perms = useChannelPerms(spaceId, channelId);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const window = useSpacesStore((s) => s.messages[channelId]);
  const loadMessages = useSpacesStore((s) => s.loadMessages);
  const loadOlder = useSpacesStore((s) => s.loadOlder);
  const ack = useSpacesStore((s) => s.ack);
  const devMode = useSpacesPrefs((p) => p.developerMode);
  const run = useSpacesStore((s) => s.run);
  const retry = useSpacesStore((s) => s.retryMessage);
  const toast = useSpacesStore((s) => s.toast);
  const me = useMyId();
  const { isWide } = useLayout();
  const threadsList = useThreads(spaceId, channelId);
  const listRef = useRef<FlatList<ChannelMessage>>(null);
  const bodyRef = useRef<View>(null);
  const keyboardOverlap = useKeyboardOverlap(bodyRef);
  const insets = useSafeAreaInsets();

  const [replyTo, setReplyTo] = useState<ChannelMessage | null>(null);
  const [actionsFor, setActionsFor] = useState<ChannelMessage | null>(null);
  const [reactFor, setReactFor] = useState<ChannelMessage | null>(null);
  const [editing, setEditing] = useState<ChannelMessage | null>(null);
  const [threadFrom, setThreadFrom] = useState<ChannelMessage | null>(null);
  const [panel, setPanel] = useState<null | 'pins' | 'threads'>(null);

  // "NEW" divider anchored to the read state at the moment the channel opened
  const firstUnreadRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    firstUnreadRef.current = undefined;
    setReplyTo(null);
    loadMessages(channelId);
  }, [channelId]);

  const items = window?.items ?? EMPTY;
  useEffect(() => {
    if (firstUnreadRef.current === undefined && window?.loaded) {
      const lastRead = useSpacesStore.getState().readStates[channelId]?.lastReadMessageId;
      const idx = lastRead ? items.findIndex((m) => m.id === lastRead) : -1;
      firstUnreadRef.current = idx >= 0 && idx < items.length - 1 ? items[idx + 1].id : null;
    }
    if (items.length) ack(channelId);
  }, [items.length, window?.loaded, channelId]);

  const threads = useMemo(() => {
    const map: Record<string, Channel> = {};
    for (const t of threadsList) map[t.id] = t;
    return map;
  }, [threadsList]);

  const reversed = useMemo(() => [...items].reverse(), [items]);

  const onReact = useCallback((m: ChannelMessage, emoji: string) => {
    run((b) => b.toggleReaction(m.id, m.channelId, emoji));
  }, [run]);

  const jumpTo = useCallback((id: string) => {
    const idx = reversed.findIndex((m) => m.id === id);
    if (idx >= 0) listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
  }, [reversed]);

  const canReact = has(perms, P.ADD_REACTIONS);
  const canManage = has(perms, P.MANAGE_MESSAGES);
  const canPin = canManage || has(perms, P.PIN_MESSAGES);
  const canThread = has(perms, P.CREATE_PUBLIC_THREADS) && !isThread(channel?.type ?? 'text');

  if (!channel || !space) {
    return <EmptyState icon="chatbox-ellipses-outline" title="Channel not found" text="It may have been deleted, or you no longer have access." />;
  }

  const pins = items.filter((m) => m.pinned);
  const parent = isThread(channel.type) ? data.channels.find((c) => c.id === channel.parentId) : undefined;

  const renderItem = ({ item, index }: { item: ChannelMessage; index: number }) => (
    <MessageItem
      message={item}
      prev={reversed[index + 1]}
      spaceId={spaceId}
      threads={threads}
      onReply={setReplyTo}
      onActions={setActionsFor}
      onReact={onReact}
      onPickReaction={setReactFor}
      onOpenThread={onOpenThread}
      onCreateThread={setThreadFrom}
      onPressUser={onPressUser}
      onPressChannel={(id) => onSelectChannel?.(id)}
      onJumpTo={jumpTo}
      onRetry={(m) => retry(channelId, m.id)}
      highlightNew={firstUnreadRef.current === item.id}
      canReact={canReact}
      wide={isWide}
    />
  );

  const canManageSpace = has(perms, P.MANAGE_CHANNELS);
  const showSetup = !isThread(channel.type) && canManageSpace && data.members.length <= 3 && channel.id === (space.systemChannelId ?? channel.id);
  const Welcome = (
    <View style={styles.welcome}>
      <View style={styles.welcomeIcon}>
        <ChannelIcon type={channel.type} size={32} color={S.accentLight} />
      </View>
      <Text style={styles.welcomeTitle}>{isThread(channel.type) ? channel.name : `Welcome to #${channel.name}!`}</Text>
      <Text style={styles.welcomeText}>
        {isThread(channel.type) ? `Thread started in #${parent?.name ?? 'channel'}.` : `This is the start of the #${channel.name} channel.`}
        {channel.topic ? ` ${channel.topic}` : ''}
      </Text>
      {space.mode === 'private' && (
        <View style={styles.e2ee}>
          <Ico name="lock-closed" size={13} color={S.success} />
          <Text style={styles.e2eeText}>Messages in this Space are end-to-end encrypted.</Text>
        </View>
      )}
      {showSetup && <SpaceSetupCard spaceId={spaceId} channelId={channelId} hasMessages={items.some((m) => m.authorId === me && m.kind !== 'system')} />}
    </View>
  );

  return (
    <View style={styles.wrap}>
      <ChannelHeader
        spaceId={spaceId}
        channel={channel}
        onBack={onBack}
        compact={compactHeader}
        right={
          <>
            {!isThread(channel.type) && <HeaderBtn icon="git-branch-outline" label="Threads" onPress={() => setPanel('threads')} badge={threadsList.length} />}
            <HeaderBtn icon="pin-outline" label="Pinned messages" onPress={() => setPanel('pins')} badge={pins.length} />
            {onToggleMembers && <HeaderBtn icon="people" label="Member list" onPress={onToggleMembers} active={membersOpen} />}
          </>
        }
      />
      <View ref={bodyRef} collapsable={Platform.OS === 'web' ? undefined : false} style={{ flex: 1, paddingBottom: keyboardOverlap }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Backdrop intensity={0.8} />
      {!window?.loaded ? (
        <View style={styles.loading}>
          <ActivityIndicator color={S.accent} />
          <Text style={styles.loadingText}>{space.mode === 'private' ? 'Decrypting messages…' : 'Loading messages…'}</Text>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={reversed}
          inverted
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          onEndReached={() => loadOlder(channelId)}
          onEndReachedThreshold={0.4}
          ListFooterComponent={window.hasMore ? <ActivityIndicator style={{ margin: 16 }} color={S.text3} /> : Welcome}
          contentContainerStyle={{ paddingVertical: 10 }}
          keyboardShouldPersistTaps="handled"
          onScrollToIndexFailed={() => {}}
          initialNumToRender={20}
          windowSize={11}
          removeClippedSubviews={Platform.OS === 'android'}
        />
      )}
      <View style={{ paddingBottom: isWide || keyboardOverlap > 0 ? 8 : Math.max(insets.bottom, 8) }}>
        <Composer channel={channel} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} />
      </View>
      </KeyboardAvoidingView>
      </View>

      {/* Message actions */}
      <Sheet visible={!!actionsFor} onClose={() => setActionsFor(null)}>
        {actionsFor && (
          <>
            {canReact && (
              <View style={styles.quickReacts}>
                {['👍', '😂', '🔥', '❤️', '😮', '😭'].map((e) => (
                  <Hoverable key={e} onPress={() => { onReact(actionsFor, e); setActionsFor(null); }} style={styles.quickReact} accessibilityLabel={`React ${e}`}>
                    <Text style={{ fontSize: 24 }}>{e}</Text>
                  </Hoverable>
                ))}
                <Hoverable onPress={() => { setReactFor(actionsFor); setActionsFor(null); }} style={styles.quickReact} accessibilityLabel="More reactions">
                  <Ico name="happy-outline" size={24} color={S.text2} />
                </Hoverable>
              </View>
            )}
            <View>
              <MenuItem icon="arrow-undo-outline" label="Reply" onPress={() => { setReplyTo(actionsFor); setActionsFor(null); }} />
              {canThread && !actionsFor.threadId && <MenuItem icon="git-branch-outline" label="Create Thread" onPress={() => { setThreadFrom(actionsFor); setActionsFor(null); }} />}
              {actionsFor.authorId === me && !actionsFor.pending && !mediaLabel(actionsFor.content) && <MenuItem icon="create-outline" label="Edit Message" onPress={() => { setEditing(actionsFor); setActionsFor(null); }} />}
              {canPin && <MenuItem icon="pin-outline" label={actionsFor.pinned ? 'Unpin Message' : 'Pin Message'} onPress={() => { run((b) => b.setPinned(actionsFor.id, channelId, !actionsFor.pinned), actionsFor.pinned ? 'Unpinned' : 'Pinned'); setActionsFor(null); }} />}
              {!mediaLabel(actionsFor.content) && <MenuItem icon="copy-outline" label="Copy Text" onPress={async () => { await Clipboard.setString(actionsFor.content); toast('Copied', 'success'); setActionsFor(null); }} />}
              {devMode && <MenuItem icon="copy-outline" label="Copy Message ID" onPress={async () => { await Clipboard.setString(actionsFor.id); toast('Message ID copied', 'success'); setActionsFor(null); }} />}
              <MenuItem icon="mail-unread-outline" label="Mark Unread" onPress={() => {
                const idx = items.findIndex((m) => m.id === actionsFor.id);
                const prevId = idx > 0 ? items[idx - 1].id : null;
                useSpacesStore.setState((s) => ({ readStates: { ...s.readStates, [channelId]: { channelId, lastReadMessageId: prevId, mentionCount: 0 } } }));
                setActionsFor(null);
              }} />
              {(actionsFor.authorId === me || canManage) && <MenuItem icon="trash-outline" label="Delete Message" danger onPress={() => { run((b) => b.deleteMessage(actionsFor.id, channelId)); setActionsFor(null); }} />}
            </View>
          </>
        )}
      </Sheet>

      <EmojiPicker visible={!!reactFor} onClose={() => setReactFor(null)} onPick={(e) => { if (reactFor) onReact(reactFor, e); setReactFor(null); }} />
      <EditSheet message={editing} onClose={() => setEditing(null)} />
      <CreateThreadSheet channel={channel} from={threadFrom} onClose={() => setThreadFrom(null)} onCreated={onOpenThread} />

      <Sheet visible={panel === 'pins'} onClose={() => setPanel(null)} title={`Pinned in #${channel.name}`}>
        {pins.length === 0 ? <Text style={styles.muted}>No pinned messages yet. Long-press a message and choose “Pin”.</Text> : null}
        {pins.map((m) => (
          <Hoverable key={m.id} onPress={() => { setPanel(null); setTimeout(() => jumpTo(m.id), 200); }} style={styles.pinCard} accessibilityLabel="Jump to pinned message">
            <Text style={styles.pinAuthor}>{memberDisplay(m.authorId, data, users).name} <Text style={styles.muted}>{formatTime(m.createdAt, true)}</Text></Text>
            <Text style={styles.pinText} numberOfLines={4}>{mediaLabel(m.content) ?? m.content}</Text>
          </Hoverable>
        ))}
      </Sheet>

      <Sheet visible={panel === 'threads'} onClose={() => setPanel(null)} title="Threads">
        {threadsList.length === 0 ? <Text style={styles.muted}>No threads yet. Hover or long-press a message → Create Thread.</Text> : null}
        {threadsList.map((t) => (
          <Hoverable key={t.id} onPress={() => { setPanel(null); onOpenThread(t.id); }} style={styles.pinCard} accessibilityLabel={`Open thread ${t.name}`}>
            <Text style={styles.pinAuthor}><Ico name="git-branch-outline" size={13} /> {t.name}</Text>
            <Text style={styles.muted}>{t.messageCount ?? 0} messages · {t.archived ? 'archived' : 'active'}</Text>
          </Hoverable>
        ))}
        {canThread && <Button title="Create Thread" icon="add" kind="secondary" onPress={() => { setPanel(null); setThreadFrom({ id: '', content: '' } as any); }} />}
      </Sheet>
    </View>
  );
}

export function HeaderBtn({ icon, label, onPress, active, badge }: { icon: string; label: string; onPress?: () => void; active?: boolean; badge?: number }) {
  const S = useS();
  const styles = useStyles();
  return (
    <Hoverable onPress={onPress} style={[styles.hBtn, active && { backgroundColor: S.active, borderColor: S.activeBorder }]} hoverStyle={{ backgroundColor: S.active, borderColor: S.activeBorder }} accessibilityLabel={label}>
      <Ico name={icon} size={19} color={active ? S.accentLight : S.text} />
      {badge ? <Text style={styles.hBadge}>{badge}</Text> : null}
    </Hoverable>
  );
}

function EditSheet({ message, onClose }: { message: ChannelMessage | null; onClose: () => void }) {
  const S = useS();
  const styles = useStyles();
  const [text, setText] = useState('');
  const run = useSpacesStore((s) => s.run);
  useEffect(() => setText(message?.content ?? ''), [message]);
  return (
    <Sheet
      visible={!!message}
      onClose={onClose}
      title="Edit Message"
      footer={
        <>
          <Button title="Cancel" kind="ghost" small onPress={onClose} />
          <Button title="Save" small disabled={!text.trim()} onPress={async () => { if (message) await run((b) => b.editMessage(message.id, message.channelId, text)); onClose(); }} />
        </>
      }
    >
      <Field value={text} onChangeText={setText} multiline autoFocus maxLength={4000} />
    </Sheet>
  );
}

function CreateThreadSheet({ channel, from, onClose, onCreated }: { channel: Channel; from: ChannelMessage | null; onClose: () => void; onCreated: (id: string) => void }) {
  const S = useS();
  const styles = useStyles();
  const [name, setName] = useState('');
  const [priv, setPriv] = useState(false);
  const [first, setFirst] = useState('');
  const run = useSpacesStore((s) => s.run);
  const perms = useChannelPerms(channel.spaceId, channel.id);
  useEffect(() => {
    if (from) {
      setName(from.content ? from.content.replace(/<[@#&]+[\w-]+>/g, '').slice(0, 40).trim() : '');
      setPriv(false);
      setFirst('');
    }
  }, [from]);
  const submit = async () => {
    const t = await run((b) => b.createThread({ parentChannelId: channel.id, name, fromMessageId: from?.id || null, isPrivate: priv, content: first }));
    if (t) {
      onClose();
      onCreated(t.id);
    }
  };
  return (
    <Sheet
      visible={!!from}
      onClose={onClose}
      title="Create Thread"
      footer={
        <>
          <Button title="Cancel" kind="ghost" small onPress={onClose} />
          <Button title="Create" small disabled={!name.trim()} onPress={submit} />
        </>
      }
    >
      <Field label="Thread name" value={name} onChangeText={setName} autoFocus maxLength={100} placeholder="New thread" />
      <Field label="Starter message" value={first} onChangeText={setFirst} placeholder="Optional" multiline />
      {has(perms, P.CREATE_PRIVATE_THREADS) && <ToggleRow title="Private Thread" description="Only people you invite and moderators can see it." value={priv} onChange={setPriv} />}
    </Sheet>
  );
}

const useStyles = spacesStyles((S) => ({
  wrap: { flex: 1, backgroundColor: S.bg2 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: S.text2, fontSize: 13, letterSpacing: 0.4 },
  setup: { marginTop: 14, padding: 16, borderRadius: 18, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, gap: 12, maxWidth: 720 },
  setupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  setupTitle: { color: S.text, fontSize: 17, fontWeight: '700' },
  setupCount: { color: S.text3, fontSize: 12, fontFamily: S.font.mono },
  setupTrack: { height: 4, borderRadius: 2, backgroundColor: S.field, overflow: 'hidden' },
  setupFill: { height: 4, borderRadius: 2, backgroundColor: S.accent },
  setupGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  setupItem: { flexGrow: 1, flexBasis: 220, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: S.bg2, borderWidth: 1, borderColor: S.border },
  setupItemDone: { opacity: 0.75 },
  setupIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: S.active, borderWidth: 1, borderColor: S.activeBorder },
  setupItemText: { flex: 1, color: S.text, fontSize: 14, fontWeight: '600' },
  welcome: { paddingHorizontal: 18, paddingTop: 30, paddingBottom: 16, gap: 8 },
  welcomeIcon: { width: 72, height: 72, borderRadius: 22, backgroundColor: S.active, borderWidth: 1, borderColor: S.activeBorder, alignItems: 'center', justifyContent: 'center', ...(glass.glow(S.accent, 18, 0.3) as any) },
  welcomeTitle: { color: S.text, fontSize: 26, fontWeight: '800', letterSpacing: 0.2 },
  welcomeText: { color: S.text2, fontSize: 15 },
  e2ee: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: S.successTint, borderWidth: 1, borderColor: S.successLine },
  e2eeText: { color: S.success, fontSize: 12.5, fontWeight: '700' },
  hBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  hBadge: { position: 'absolute', right: -3, top: -3, minWidth: 16, textAlign: 'center', color: S.onAccent, fontSize: 9.5, fontWeight: '900', backgroundColor: S.accent, borderRadius: 8, paddingHorizontal: 4, overflow: 'hidden' },
  quickReacts: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: S.hover, borderRadius: 18, padding: 6, borderWidth: 1, borderColor: S.border },
  quickReact: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  muted: { color: S.text3, fontSize: 13 },
  pinCard: { padding: 13, borderRadius: 16, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, gap: 4 },
  pinAuthor: { color: S.text, fontWeight: '700', fontSize: 14 },
  pinText: { color: S.text2, fontSize: 14 },
}));


/** "Get your Space ready" — Discord-style onboarding checklist for brand-new Spaces. */
function SpaceSetupCard({ spaceId, channelId, hasMessages }: { spaceId: string; channelId: string; hasMessages: boolean }) {
  const S = useS();
  const styles = useStyles();
  const space = useSpace(spaceId);
  const data = useSpaceData(spaceId);
  const [sheet, setSheet] = useState<null | 'invite' | 'channel'>(null);
  if (!space) return null;
  const steps = [
    { key: 'invite', icon: 'person-add', title: 'Invite your friends', done: data.members.length > 1, onPress: () => setSheet('invite') },
    { key: 'style', icon: 'create-outline', title: 'Personalize your Space', done: !!space.description || !!space.iconUrl, onPress: () => router.push(`/space/${spaceId}/settings` as any) },
    { key: 'channel', icon: 'add', title: 'Add a channel for your topics', done: data.channels.filter((c) => c.type !== 'category' && !c.type.includes('thread')).length > 4, onPress: () => setSheet('channel') },
    { key: 'say', icon: 'send', title: 'Send your first message', done: hasMessages, onPress: undefined },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  return (
    <View style={styles.setup}>
      <View style={styles.setupHead}>
        <Text style={styles.setupTitle}>Get your Space ready</Text>
        <Text style={styles.setupCount}>{doneCount}/{steps.length}</Text>
      </View>
      <View style={styles.setupTrack}><View style={[styles.setupFill, { width: `${(doneCount / steps.length) * 100}%` }]} /></View>
      <View style={styles.setupGrid}>
        {steps.map((st) => (
          <Hoverable key={st.key} onPress={st.onPress} disabled={!st.onPress && !st.done} style={[styles.setupItem, st.done && styles.setupItemDone]} hoverStyle={{ borderColor: S.activeBorder }} accessibilityLabel={st.title}>
            <View style={[styles.setupIcon, st.done && { backgroundColor: S.successTint, borderColor: S.successLine }]}>
              <Ico name={st.done ? 'checkmark' : st.icon} size={18} color={st.done ? S.success : S.accentLight} />
            </View>
            <Text style={[styles.setupItemText, st.done && { color: S.text3, textDecorationLine: 'line-through' }]} numberOfLines={2}>{st.title}</Text>
            {!st.done && st.onPress ? <Ico name="chevron-forward" size={16} color={S.text3} /> : null}
          </Hoverable>
        ))}
      </View>
      <InviteSheet visible={sheet === 'invite'} onClose={() => setSheet(null)} spaceId={spaceId} channelId={channelId} />
      <CreateChannelSheet visible={sheet === 'channel'} onClose={() => setSheet(null)} spaceId={spaceId} />
    </View>
  );
}
