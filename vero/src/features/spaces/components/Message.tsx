/**
 * Message rendering: markdown-lite content with mentions/spoilers/code, grouped messages,
 * replies, attachments, reactions, thread pills and a hover toolbar on desktop.
 */
import React, { memo, useState } from 'react';
import { Image, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import dayjs from 'dayjs';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useMyId, useSpaceData } from '../stores/selectors';
import type { Channel, ChannelMessage } from '../models';
import { roleColorHex } from '../models';
import { tokenize, plainPreview } from '../utils/mentions';
import { Avatar, Hoverable, Ico, spacesStyles, useS } from './ui';
import { getPrefs, useSpacesPrefs } from '../stores/useSpacesPrefs';
import { parseSpaceMedia } from '../media/spaceMedia';
import { SpaceMediaView } from '../media/SpaceMediaView';


export function formatTime(iso: string, long = false): string {
  const d = dayjs(iso);
  const now = dayjs();
  const hm = getPrefs().timeFormat === '24h' ? 'HH:mm' : 'h:mm A';
  if (!long) return d.format(hm);
  if (d.isSame(now, 'day')) return `Today at ${d.format(hm)}`;
  if (d.isSame(now.subtract(1, 'day'), 'day')) return `Yesterday at ${d.format(hm)}`;
  return d.format(`DD/MM/YYYY ${hm}`);
}

function Spoiler({ text }: { text: string }) {
  const S = useS();
  const styles = useStyles();
  const reveal = useSpacesPrefs((p) => p.revealSpoilers);
  const [opened, setOpen] = useState(false);
  const open = opened || reveal;
  return (
    <Text onPress={() => setOpen(true)} style={[styles.spoiler, open && styles.spoilerOpen]}>
      {open ? text : text.replace(/./g, '█')}
    </Text>
  );
}

export const MessageContent = memo(function MessageContent({ content, spaceId, onPressUser, onPressChannel, edited, large }: {
  content: string;
  spaceId: string;
  onPressUser?: (id: string) => void;
  onPressChannel?: (id: string) => void;
  edited?: boolean;
  large?: boolean;
}) {
  const S = useS();
  const styles = useStyles();
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const me = useMyId();
  const fs = useSpacesPrefs((p) => p.fontSize);
  const media = parseSpaceMedia(content);
  if (media) return <View style={{ marginTop: 4, alignSelf: 'flex-start' }}><SpaceMediaView media={media} /></View>;
  const segs = tokenize(content);
  const blocks: React.ReactNode[] = [];
  let inline: React.ReactNode[] = [];
  const flush = (key: string) => {
    if (inline.length) {
      blocks.push(
        <Text key={key} style={[styles.content, { fontSize: fs, lineHeight: Math.round(fs * 1.45) }, large && { fontSize: fs + 2 }]} selectable>
          {inline}
          {edited && blocks.length === 0 ? <Text style={styles.edited}> (edited)</Text> : null}
        </Text>,
      );
      inline = [];
    }
  };
  // emoji-only messages render big
  const emojiOnly = /^(\p{Extended_Pictographic}|\s|‍|️){1,12}$/u.test(content.trim()) && content.trim().length <= 24;
  segs.forEach((s, i) => {
    const k = String(i);
    switch (s.t) {
      case 'text':
        inline.push(<Text key={k} style={emojiOnly ? { fontSize: 38, lineHeight: 46 } : undefined}>{s.v}</Text>);
        break;
      case 'bold':
        inline.push(<Text key={k} style={{ fontWeight: '800' }}>{s.v}</Text>);
        break;
      case 'italic':
        inline.push(<Text key={k} style={{ fontStyle: 'italic' }}>{s.v}</Text>);
        break;
      case 'strike':
        inline.push(<Text key={k} style={{ textDecorationLine: 'line-through' }}>{s.v}</Text>);
        break;
      case 'code':
        inline.push(<Text key={k} style={styles.code}>{s.v}</Text>);
        break;
      case 'spoiler':
        inline.push(<Spoiler key={k} text={s.v} />);
        break;
      case 'link':
        inline.push(<Text key={k} style={styles.link} onPress={() => Linking.openURL(s.v)}>{s.v}</Text>);
        break;
      case 'everyone':
        inline.push(<Text key={k} style={styles.mention}>{s.v}</Text>);
        break;
      case 'user': {
        const d = memberDisplay(s.id, data, users);
        inline.push(<Text key={k} onPress={() => onPressUser?.(s.id)} style={[styles.mention, s.id === me && styles.mentionMe]}>@{d.name}</Text>);
        break;
      }
      case 'role': {
        const r = data.roles.find((x) => x.id === s.id);
        const c = roleColorHex(r?.color ?? 0) ?? S.accentLight;
        inline.push(<Text key={k} style={[styles.mention, { color: c, backgroundColor: c + '22' }]}>@{r?.name ?? 'deleted-role'}</Text>);
        break;
      }
      case 'channel': {
        const c = data.channels.find((x) => x.id === s.id);
        inline.push(<Text key={k} onPress={() => c && onPressChannel?.(c.id)} style={styles.mention}>#{c?.name ?? 'unknown'}</Text>);
        break;
      }
      case 'codeblock':
        flush(k + 'f');
        blocks.push(
          <View key={k} style={styles.codeBlock}>
            <Text style={styles.codeBlockText} selectable>{s.v.replace(/\n$/, '')}</Text>
          </View>,
        );
        break;
    }
  });
  flush('end');
  if (edited && blocks.length > 1) blocks.push(<Text key="ed" style={styles.edited}>(edited)</Text>);
  return <View style={{ gap: 4 }}>{blocks}</View>;
});

export interface MessageItemProps {
  message: ChannelMessage;
  prev?: ChannelMessage;
  spaceId: string;
  threads: Record<string, Channel>;
  onReply: (m: ChannelMessage) => void;
  onActions: (m: ChannelMessage) => void;
  onReact: (m: ChannelMessage, emoji: string) => void;
  onPickReaction: (m: ChannelMessage) => void;
  onOpenThread: (threadId: string) => void;
  onCreateThread: (m: ChannelMessage) => void;
  onPressUser: (userId: string) => void;
  onPressChannel: (channelId: string) => void;
  onJumpTo?: (messageId: string) => void;
  onRetry?: (m: ChannelMessage) => void;
  highlightNew?: boolean;
  canReact: boolean;
  wide: boolean;
}

const QUICK = ['👍', '😂', '🔥', '❤️'];

export const MessageItem = memo(function MessageItem(p: MessageItemProps) {
  const S = useS();
  const styles = useStyles();
  const { message: m, prev, spaceId } = p;
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const me = useMyId();
  const author = users[m.authorId];
  const d = memberDisplay(m.authorId, data, users);
  const grouped =
    !!prev && prev.authorId === m.authorId && prev.kind !== 'join' && prev.kind !== 'system' && !m.replyToId &&
    new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
  const prefs = useSpacesPrefs();
  const compact = prefs.messageDisplay === 'compact';
  const mentionsMe =
    m.authorId !== me &&
    (m.mentions.includes(me) ||
      (m.mentionEveryone && !prefs.suppressEveryone) ||
      (!prefs.suppressRoles && m.mentionRoles.some((r) => data.members.find((x) => x.userId === me)?.roleIds.includes(r))));
  const nameColor = prefs.roleColors === 'names' ? d.color : undefined;
  const roleDot = prefs.roleColors === 'dot' && d.color ? <View style={[styles.roleDot, { backgroundColor: d.color }]} /> : null;
  const showDay = !prev || !dayjs(prev.createdAt).isSame(m.createdAt, 'day');

  if (m.kind === 'join') {
    return (
      <View>
        {showDay && <DayDivider iso={m.createdAt} />}
        <View style={styles.systemRow}>
          <Ico name="arrow-forward" size={16} color={S.success} />
          <Text style={styles.systemText}>
            <Text style={{ color: S.text, fontWeight: '700' }} onPress={() => p.onPressUser(m.authorId)}>{d.name}</Text> just joined the Space. Say hi! 👋
          </Text>
          <Text style={styles.time}>{formatTime(m.createdAt, true)}</Text>
        </View>
      </View>
    );
  }

  const reply = m.replyToId ? useSpacesStore.getState().messages[m.channelId]?.items.find((x) => x.id === m.replyToId) : undefined;
  const thread = m.threadId ? p.threads[m.threadId] : undefined;

  return (
    <View>
      {showDay && <DayDivider iso={m.createdAt} />}
      {p.highlightNew && (
        <View style={styles.newDivider}>
          <View style={styles.newLine} />
          <Text style={styles.newText}>NEW</Text>
        </View>
      )}
      <Hoverable
        container
        onLongPress={() => p.onActions(m)}
        delayLongPress={300}
        style={[styles.msg, grouped && styles.msgGrouped, compact && styles.msgCompact, mentionsMe && styles.msgMention, m.kind === 'system' && styles.msgSystem]}
        hoverStyle={{ backgroundColor: mentionsMe ? S.mention : S.active }}
        accessibilityLabel={`${d.name}: ${m.content}`}
      >
        {({ hovered }: any) => (
          <>
            {reply && (
              <Hoverable onPress={() => p.onJumpTo?.(reply.id)} style={styles.replyRow} accessibilityLabel="Jump to replied message">
                <View style={styles.replyCurve} />
                <Avatar id={reply.authorId} name={memberDisplay(reply.authorId, data, users).name} size={16} url={users[reply.authorId]?.avatarUrl} />
                <Text style={[styles.replyName, { color: (prefs.roleColors === 'names' && memberDisplay(reply.authorId, data, users).color) || S.text2 }]}>@{memberDisplay(reply.authorId, data, users).name}</Text>
                <Text numberOfLines={1} style={styles.replyText}>
                  {plainPreview(reply.content, { user: (id) => memberDisplay(id, data, users).name, role: (id) => data.roles.find((r) => r.id === id)?.name ?? 'role', channel: (id) => data.channels.find((c) => c.id === id)?.name ?? 'channel' })}
                </Text>
              </Hoverable>
            )}
            <View style={styles.msgRow}>
              {compact ? (
                <Text style={styles.compactTime}>{formatTime(m.createdAt)}</Text>
              ) : (
              <View style={styles.gutter}>
                {grouped ? (
                  hovered ? <Text style={styles.gutterTime}>{formatTime(m.createdAt)}</Text> : null
                ) : (
                  <Hoverable onPress={() => p.onPressUser(m.authorId)} accessibilityLabel={`${d.name} profile`} style={{ borderRadius: 20 }}>
                    <Avatar id={m.authorId} name={d.name} url={author?.avatarUrl} size={40} />
                  </Hoverable>
                )}
              </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                {!grouped && !compact && (
                  <View style={styles.headerRow}>
                    {roleDot}
                    <Text onPress={() => p.onPressUser(m.authorId)} style={[styles.author, nameColor ? { color: nameColor } : null]}>{d.name}</Text>
                    {d.role?.icon ? <Text style={{ fontSize: 13 }}>{d.role.icon}</Text> : null}
                    {author?.isBot && <View style={styles.botTag}><Ico name="checkmark" size={9} color={S.onDanger} /><Text style={styles.botText}>APP</Text></View>}
                    <Text style={styles.time}>{formatTime(m.createdAt, true)}</Text>
                    {m.encrypted && <Ico name="lock-closed" size={10} color={S.success} accessibilityLabel="End-to-end encrypted" />}
                    {m.pinned && <Ico name="pin" size={11} color={S.warning} />}
                  </View>
                )}
                {compact ? (
                  <View style={styles.compactLine}>
                    <View style={styles.compactName}>
                      {roleDot}
                      <Text onPress={() => p.onPressUser(m.authorId)} style={[styles.author, styles.authorCompact, nameColor ? { color: nameColor } : null]} numberOfLines={1}>{d.name}</Text>
                      {author?.isBot && <View style={styles.botTag}><Text style={styles.botText}>APP</Text></View>}
                    </View>
                    {m.content ? (
                      <View style={[{ flex: 1, minWidth: 160 }, m.pending && { opacity: 0.55 }]}>
                        <MessageContent content={m.content} spaceId={spaceId} edited={!!m.editedAt} onPressUser={p.onPressUser} onPressChannel={p.onPressChannel} />
                      </View>
                    ) : null}
                  </View>
                ) : m.content ? (
                  <View style={[m.pending && { opacity: 0.55 }]}>
                    <MessageContent content={m.content} spaceId={spaceId} edited={!!m.editedAt} onPressUser={p.onPressUser} onPressChannel={p.onPressChannel} />
                  </View>
                ) : null}
                {m.failed && (
                  <Text style={styles.failed} onPress={() => p.onRetry?.(m)}>
                    <Ico name="alert-circle" size={13} color={S.danger} /> Failed to send · Tap to retry
                  </Text>
                )}
                {m.attachments.map((a) =>
                  a.mime.startsWith('image/') && prefs.inlineImages ? (
                    <Image key={a.id} source={{ uri: a.url }} style={[styles.image, a.width && a.height ? { aspectRatio: a.width / a.height } : null]} resizeMode="cover" accessibilityLabel={a.name} />
                  ) : (
                    <Hoverable key={a.id} onPress={() => a.url && Linking.openURL(a.url)} style={styles.file} accessibilityLabel={`Open ${a.name}`}>
                      <Ico name={a.mime.startsWith('image/') ? 'image' : 'document-attach'} size={26} color={S.accentLight} />
                      <Text style={styles.fileName} numberOfLines={1}>{a.name}</Text>
                    </Hoverable>
                  ),
                )}
                {m.reactions.length > 0 && (
                  <View style={styles.reactions}>
                    {m.reactions.map((r) => {
                      const mine = r.userIds.includes(me);
                      return (
                        <Hoverable key={r.emoji} onPress={() => p.onReact(m, r.emoji)} style={[styles.reaction, mine && styles.reactionMine]} accessibilityLabel={`${r.emoji} ${r.userIds.length}`}>
                          <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                          <Text style={[styles.reactionCount, mine && { color: S.accentLight }]}>{r.userIds.length}</Text>
                        </Hoverable>
                      );
                    })}
                    {p.canReact && (
                      <Hoverable onPress={() => p.onPickReaction(m)} style={styles.reaction} accessibilityLabel="Add reaction">
                        <Ico name="happy-outline" size={15} color={S.text3} />
                        <Text style={styles.reactionCount}>+</Text>
                      </Hoverable>
                    )}
                  </View>
                )}
                {thread && (
                  <Hoverable onPress={() => p.onOpenThread(thread.id)} style={styles.threadPill} accessibilityLabel={`Open thread ${thread.name}`}>
                    <Ico name="git-branch-outline" size={15} color={S.accentLight} />
                    <Text style={styles.threadName} numberOfLines={1}>{thread.name}</Text>
                    <Text style={styles.threadCount}>{thread.messageCount ?? 0} messages ›</Text>
                  </Hoverable>
                )}
              </View>
            </View>
            {hovered && p.wide && !m.pending && (
              <View style={styles.toolbar}>
                {p.canReact && QUICK.map((e) => (
                  <Hoverable key={e} onPress={() => p.onReact(m, e)} style={styles.toolBtn} accessibilityLabel={`React ${e}`}>
                    <Text style={{ fontSize: 16 }}>{e}</Text>
                  </Hoverable>
                ))}
                {p.canReact && (
                  <Hoverable onPress={() => p.onPickReaction(m)} style={styles.toolBtn} accessibilityLabel="Add reaction">
                    <Ico name="happy-outline" size={18} color={S.text2} />
                  </Hoverable>
                )}
                <Hoverable onPress={() => p.onReply(m)} style={styles.toolBtn} accessibilityLabel="Reply">
                  <Ico name="arrow-undo" size={17} color={S.text2} />
                </Hoverable>
                {!m.threadId && (
                  <Hoverable onPress={() => p.onCreateThread(m)} style={styles.toolBtn} accessibilityLabel="Create thread">
                    <Ico name="git-branch-outline" size={17} color={S.text2} />
                  </Hoverable>
                )}
                <Hoverable onPress={() => p.onActions(m)} style={styles.toolBtn} accessibilityLabel="More">
                  <Ico name="ellipsis-horizontal" size={17} color={S.text2} />
                </Hoverable>
              </View>
            )}
          </>
        )}
      </Hoverable>
    </View>
  );
});

function DayDivider({ iso }: { iso: string }) {
  const S = useS();
  const styles = useStyles();
  return (
    <View style={styles.dayRow}>
      <View style={styles.dayLine} />
      <Text style={styles.dayText}>{dayjs(iso).format('MMMM D, YYYY')}</Text>
      <View style={styles.dayLine} />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  content: { color: S.text, fontSize: 15.5, lineHeight: 22 },
  edited: { color: S.text3, fontSize: 11 },
  code: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' }), backgroundColor: S.bg3, color: S.text, fontSize: 13.5 },
  codeBlock: { backgroundColor: S.bg1, borderWidth: 1, borderColor: S.active, borderLeftWidth: 3, borderLeftColor: S.accent, borderRadius: 12, padding: 12 },
  codeBlockText: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' }), color: S.text, fontSize: 13, lineHeight: 19 },
  link: { color: S.accentLight, textDecorationLine: 'underline' },
  mention: { color: S.accentLight, backgroundColor: S.active, fontWeight: '700', borderRadius: 4 },
  mentionMe: { color: S.accentLight, backgroundColor: S.activeBorder },
  spoiler: { backgroundColor: S.field, color: S.field, borderRadius: 4 },
  spoilerOpen: { color: S.text, backgroundColor: S.border },
  msg: { paddingVertical: 4, paddingRight: 16, marginTop: 12, borderLeftWidth: 2, borderLeftColor: 'transparent' },
  msgGrouped: { marginTop: 0, paddingVertical: 1.5 },
  msgCompact: { marginTop: 1, paddingVertical: 2 },
  compactTime: { width: 72, textAlign: 'right', paddingRight: 10, paddingTop: 4, color: S.text3, fontSize: 11 },
  compactLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 8 },
  compactName: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: 200, paddingTop: 1 },
  authorCompact: { fontSize: 14.5 },
  roleDot: { width: 8, height: 8, borderRadius: 4 },
  msgMention: { backgroundColor: S.mention, borderLeftColor: S.mentionBar },
  msgSystem: { backgroundColor: S.active, borderLeftColor: S.accent },
  msgRow: { flexDirection: 'row' },
  gutter: { width: 66, alignItems: 'center', paddingTop: 2 },
  gutterTime: { color: S.text3, fontSize: 10.5, marginTop: 4 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 1 },
  author: { color: S.text, fontWeight: '700', fontSize: 15.5 },
  time: { color: S.text3, fontSize: 11.5 },
  botTag: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: S.violet, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  botText: { color: S.onDanger, fontSize: 9.5, fontWeight: '900' },
  failed: { color: S.danger, fontSize: 12.5, marginTop: 2 },
  image: { width: '100%', maxWidth: 380, height: undefined, aspectRatio: 4 / 3, borderRadius: 14, marginTop: 6, backgroundColor: S.card, borderWidth: 1, borderColor: S.border },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: S.card, borderWidth: 1, borderColor: S.activeBorder, maxWidth: 380, marginTop: 6 },
  fileName: { color: S.accentLight, fontWeight: '600', flex: 1 },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 },
  reaction: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  reactionMine: { backgroundColor: S.active, borderColor: S.activeBorder },
  reactionEmoji: { fontSize: 15 },
  reactionCount: { color: S.text2, fontSize: 13, fontWeight: '700' },
  threadPill: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 12, backgroundColor: S.card, borderWidth: 1, borderColor: S.activeBorder, maxWidth: 400 },
  threadName: { color: S.text, fontWeight: '700', fontSize: 13.5, flexShrink: 1 },
  threadCount: { color: S.accentLight, fontWeight: '700', fontSize: 12.5 },
  toolbar: { position: 'absolute', right: 16, top: -16, flexDirection: 'row', backgroundColor: S.bg1, borderWidth: 1, borderColor: S.activeBorder, borderRadius: 12, padding: 3, ...(Platform.OS === 'web' ? ({ boxShadow: '0 8px 24px rgba(0,0,0,0.5)' } as any) : {}) },
  toolBtn: { width: 32, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  replyRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 36, marginBottom: 2, paddingRight: 40 },
  replyCurve: { width: 26, height: 10, borderLeftWidth: 2, borderTopWidth: 2, borderColor: S.borderLight, borderTopLeftRadius: 6, marginTop: 8 },
  replyName: { fontSize: 12.5, fontWeight: '700' },
  replyText: { color: S.text3, fontSize: 12.5, flexShrink: 1 },
  systemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 26, paddingVertical: 8, paddingRight: 16 },
  systemText: { color: S.text2, fontSize: 14, flex: 1 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 18, marginBottom: 4 },
  dayLine: { flex: 1, height: 1, backgroundColor: S.active },
  dayText: { color: S.text3, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: S.active, backgroundColor: S.active, overflow: 'hidden' },
  newDivider: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: 10 },
  newLine: { flex: 1, height: 1, backgroundColor: S.danger },
  newText: { color: S.onDanger, backgroundColor: S.danger, fontSize: 10, fontWeight: '900', paddingHorizontal: 5, borderRadius: 4, overflow: 'hidden' },
}));
