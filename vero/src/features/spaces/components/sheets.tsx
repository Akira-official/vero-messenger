/**
 * Space-level sheets: create channel, invite, space menu, notifications, nickname,
 * channel quick actions.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from './clipboard';
import { channelUrl, inviteUrl } from '../utils/links';
import { useSpacesPrefs } from '../stores/useSpacesPrefs';
import { useSpacesStore } from '../stores/useSpacesStore';
import { useBasePerms, useChannelPerms, useMyMember, useSpace, useSpaceData } from '../stores/selectors';
import { has, P } from '../permissions/bits';
import type { Channel, ChannelType, Invite, NotifyLevel } from '../models';
import { roleColorHex } from '../models';
import { Avatar, Button, ChannelIcon, Field, Hoverable, Ico, MenuItem, SectionLabel, Sheet, ToggleRow, spacesStyles, useS } from './ui';
import { useChatsStore } from '../../chats/useChatsStore';
import { messageRepository } from '../../messages/MessageRepository';
import { currentSession } from '../../../core/session';
import type { Conversation } from '../../../shared/models/Message';

// ── Create channel ──────────────────────────────────────────────────────────
const TYPES: Array<{ type: ChannelType; label: string; desc: string; icon: string }> = [
  { type: 'text', label: 'Text', desc: 'Send messages, images, GIFs, opinions and puns', icon: 'chatbox-outline' },
  { type: 'voice', label: 'Voice', desc: 'Hang out together with voice, video and screen share', icon: 'volume-high-outline' },
  { type: 'forum', label: 'Forum', desc: 'Organized discussion with posts and tags', icon: 'chatbubbles-outline' },
  { type: 'announcement', label: 'Announcement', desc: 'Important updates people can follow', icon: 'megaphone-outline' },
  { type: 'stage', label: 'Stage', desc: 'Host events with speakers and an audience', icon: 'radio-outline' },
];

export function CreateChannelSheet({
  visible, onClose, spaceId, parentId, category, onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  spaceId: string;
  parentId?: string | null;
  category?: boolean;
  onCreated?: (c: Channel) => void;
}) {
  const S = useS();
  const styles = useStyles();
  const [type, setType] = useState<ChannelType>(category ? 'category' : 'text');
  const [name, setName] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [allowRoles, setAllowRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const run = useSpacesStore((s) => s.run);
  const data = useSpaceData(spaceId);
  const parent = data.channels.find((c) => c.id === parentId);
  const roles = useMemo(() => data.roles.filter((r) => r.id !== spaceId).sort((a, b) => b.position - a.position), [data.roles, spaceId]);

  useEffect(() => {
    if (visible) {
      setType(category ? 'category' : 'text');
      setName('');
      setPrivate(false);
      setAllowRoles([]);
    }
  }, [visible, category]);

  const preview = type === 'text' || type === 'forum' || type === 'announcement' ? name.toLowerCase().replace(/\s+/g, '-') : name;

  const submit = async () => {
    setBusy(true);
    const c = await run((b) => b.createChannel({ spaceId, type, name, parentId: category ? null : parentId ?? null, isPrivate, allowRoleIds: allowRoles }));
    setBusy(false);
    if (c) {
      onClose();
      onCreated?.(c);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={category ? 'Create Category' : 'Create Channel'}
      footer={
        <>
          <Button title="Cancel" kind="ghost" onPress={onClose} small />
          <Button title={category ? 'Create Category' : 'Create Channel'} onPress={submit} loading={busy} disabled={!name.trim()} small />
        </>
      }
    >
      {parent ? <Text style={styles.sub}>in {parent.name}</Text> : null}
      {!category && (
        <View style={{ gap: 8 }}>
          <SectionLabel>Channel type</SectionLabel>
          {TYPES.map((t) => (
            <Hoverable key={t.type} onPress={() => setType(t.type)} style={[styles.typeRow, type === t.type && styles.typeRowActive]} accessibilityLabel={t.label}>
              <Ico name={t.icon} size={22} color={type === t.type ? S.accentLight : S.text2} />
              <View style={{ flex: 1 }}>
                <Text style={styles.typeLabel}>{t.label}</Text>
                <Text style={styles.sub}>{t.desc}</Text>
              </View>
              <Ico name={type === t.type ? 'radio-button-on' : 'radio-button-off'} size={20} color={type === t.type ? S.accentLight : S.text3} />
            </Hoverable>
          ))}
        </View>
      )}
      <Field label={category ? 'Category name' : 'Channel name'} value={name} onChangeText={setName} placeholder={category ? 'New category' : type === 'voice' ? 'Lounge' : 'new-channel'} autoFocus maxLength={100} onSubmitEditing={submit} />
      {!category && name ? (
        <View style={styles.previewRow}>
          <ChannelIcon type={type} isPrivate={isPrivate} />
          <Text style={styles.previewText}>{preview}</Text>
        </View>
      ) : null}
      <ToggleRow title={category ? 'Private Category' : 'Private Channel'} description="Only selected roles and admins can view." value={isPrivate} onChange={setPrivate} />
      {isPrivate && (
        <View style={{ gap: 6 }}>
          <SectionLabel>Who can access</SectionLabel>
          {roles.length === 0 ? <Text style={styles.sub}>No roles yet — only you and admins will see it.</Text> : null}
          {roles.map((r) => {
            const on = allowRoles.includes(r.id);
            return (
              <Hoverable key={r.id} onPress={() => setAllowRoles((x) => (on ? x.filter((y) => y !== r.id) : [...x, r.id]))} style={styles.roleRow} accessibilityLabel={r.name}>
                <View style={[styles.roleDot, { backgroundColor: roleColorHex(r.color) ?? S.text3 }]} />
                <Text style={styles.typeLabel}>{r.icon ? r.icon + ' ' : ''}{r.name}</Text>
                <View style={{ flex: 1 }} />
                <Ico name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? S.accentLight : S.text3} />
              </Hoverable>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

// ── Invite ──────────────────────────────────────────────────────────────────
const AGES = [{ l: '30 min', v: 1800 }, { l: '1 hour', v: 3600 }, { l: '1 day', v: 86400 }, { l: '7 days', v: 604800 }, { l: 'Never', v: 0 }];
const USES = [{ l: '∞', v: 0 }, { l: '1', v: 1 }, { l: '5', v: 5 }, { l: '25', v: 25 }, { l: '100', v: 100 }];

export function InviteSheet({ visible, onClose, spaceId, channelId }: { visible: boolean; onClose: () => void; spaceId: string; channelId?: string | null }) {
  const S = useS();
  const styles = useStyles();
  const run = useSpacesStore((s) => s.run);
  const toast = useSpacesStore((s) => s.toast);
  const space = useSpace(spaceId);
  const perms = useBasePerms(spaceId);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [age, setAge] = useState(604800);
  const [uses, setUses] = useState(0);
  const [editing, setEditing] = useState(false);

  const create = async (a = age, u = uses) => {
    const inv = await run((b) => b.createInvite(spaceId, { maxAgeSec: a, maxUses: u, channelId }));
    if (inv) setInvite(inv);
  };

  useEffect(() => {
    if (visible && has(perms, P.CREATE_INVITE)) create();
    if (!visible) {
      setInvite(null);
      setEditing(false);
    }
  }, [visible]);

  const link = invite ? inviteUrl(invite.code) : '';
  const copy = async () => {
    await Clipboard.setString(link);
    toast('Invite link copied!', 'success');
  };
  const share = async () => {
    if (Platform.OS === 'web') return copy();
    await Share.share({ message: `Join ${space?.name} on Vero: ${link}` });
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={`Invite friends to ${space?.name ?? ''}`}>
      {!has(perms, P.CREATE_INVITE) ? (
        <Text style={styles.sub}>You don’t have permission to create invites in this Space.</Text>
      ) : (
        <>
          <SectionLabel>Send an invite link</SectionLabel>
          <View style={styles.linkBox}>
            <Text style={styles.linkText} selectable numberOfLines={1}>{link || 'Generating…'}</Text>
            <Button title="Copy" small onPress={copy} disabled={!invite} />
          </View>
          <Text style={styles.sub}>
            {age ? `Expires in ${AGES.find((a) => a.v === age)?.l}` : 'Never expires'} · {uses ? `${uses} use${uses > 1 ? 's' : ''}` : 'unlimited uses'} ·{' '}
            <Text style={{ color: S.accentLight }} onPress={() => setEditing((e) => !e)}>Edit invite link</Text>
          </Text>
          {editing && (
            <View style={{ gap: 10 }}>
              <SectionLabel>Expire after</SectionLabel>
              <View style={styles.chips}>
                {AGES.map((a) => (
                  <Hoverable key={a.v} onPress={() => setAge(a.v)} style={[styles.chip, age === a.v && styles.chipOn]} accessibilityLabel={a.l}>
                    <Text style={[styles.chipText, age === a.v && { color: S.accentLight }]}>{a.l}</Text>
                  </Hoverable>
                ))}
              </View>
              <SectionLabel>Max number of uses</SectionLabel>
              <View style={styles.chips}>
                {USES.map((u) => (
                  <Hoverable key={u.v} onPress={() => setUses(u.v)} style={[styles.chip, uses === u.v && styles.chipOn]} accessibilityLabel={u.l}>
                    <Text style={[styles.chipText, uses === u.v && { color: S.accentLight }]}>{u.l}</Text>
                  </Hoverable>
                ))}
              </View>
              <Button title="Generate a New Link" small onPress={() => { create(age, uses); setEditing(false); }} />
            </View>
          )}
          {Platform.OS !== 'web' && <Button title="Share" icon="share-outline" kind="secondary" onPress={share} />}
          <InviteContacts spaceId={spaceId} spaceName={space?.name ?? 'my Space'} link={link} />
          <Text style={styles.sub}>Anyone with this link can join. You can revoke it any time in Space Settings → Invites.</Text>
        </>
      )}
    </Sheet>
  );
}

// ── Invite your Vero contacts (sends the link as an encrypted DM) ─────────────
function chatTitle(c: Conversation): string {
  return c.conversationType === 'direct' ? c.otherUser?.displayName || c.otherUser?.username || 'Contact' : c.groupName || 'Group';
}

function InviteContacts({ spaceId, spaceName, link }: { spaceId: string; spaceName: string; link: string }) {
  const S = useS();
  const styles = useStyles();
  const toast = useSpacesStore((s) => s.toast);
  const conversations = useChatsStore((s) => s.conversations);
  const memberIds = useSpacesStore((s) => s.data[spaceId]?.members.map((m) => m.userId) ?? []);
  const [q, setQ] = useState('');
  const [state, setState] = useState<Record<string, 'sending' | 'sent'>>({});

  useEffect(() => {
    if (!conversations.length) useChatsStore.getState().load({ sync: false }).catch(() => undefined);
  }, []);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return conversations
      .filter((c) => !c.archivedAt)
      .filter((c) => !needle || chatTitle(c).toLowerCase().includes(needle) || (c.otherUser?.username ?? '').toLowerCase().includes(needle))
      .slice(0, 40);
  }, [conversations, q]);

  const send = async (c: Conversation) => {
    const session = currentSession();
    if (!session || !link || state[c.id]) return;
    setState((st) => ({ ...st, [c.id]: 'sending' }));
    try {
      const sent = await messageRepository.send(session, c.id, { t: 'text', body: `Join me in ${spaceName} on Vero: ${link}` });
      if (sent.status === 'failed') throw new Error('failed');
      setState((st) => ({ ...st, [c.id]: 'sent' }));
    } catch {
      setState((st) => { const n = { ...st }; delete n[c.id]; return n; });
      toast(`Couldn't send to ${chatTitle(c)}. Try again.`, 'error');
    }
  };

  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>Invite your contacts</SectionLabel>
      <View style={styles.contactSearch}>
        <Ico name="search" size={16} color={S.text3} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search your chats" placeholderTextColor={S.text3} style={styles.contactSearchInput} autoCapitalize="none" />
      </View>
      {rows.length === 0 ? (
        <Text style={styles.sub}>{conversations.length ? 'No chats match that search.' : 'Your chats will show up here.'}</Text>
      ) : (
        <ScrollView style={styles.contactList} nestedScrollEnabled showsVerticalScrollIndicator={false}>
          {rows.map((c) => {
            const isMember = c.conversationType === 'direct' && !!c.otherUser && memberIds.includes(c.otherUser.id);
            const st = state[c.id];
            const sub = c.conversationType === 'direct' ? `@${c.otherUser?.username ?? ''}` : `Group · ${c.members.length} members`;
            return (
              <View key={c.id} style={styles.contactRow}>
                <Avatar id={c.otherUser?.id ?? c.id} name={chatTitle(c)} size={38} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.contactName} numberOfLines={1}>{chatTitle(c)}</Text>
                  <Text style={styles.contactSub} numberOfLines={1}>{sub}</Text>
                </View>
                {isMember ? (
                  <Text style={styles.contactJoined}>Joined</Text>
                ) : (
                  <Button
                    title={st === 'sent' ? 'Sent' : st === 'sending' ? 'Sending…' : 'Invite'}
                    icon={st === 'sent' ? 'checkmark' : undefined}
                    small
                    kind={st === 'sent' ? 'secondary' : 'primary'}
                    disabled={!link || !!st}
                    onPress={() => send(c)}
                  />
                )}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

// ── Notifications ───────────────────────────────────────────────────────────
export function NotificationSheet({ visible, onClose, spaceId, channelId }: { visible: boolean; onClose: () => void; spaceId: string; channelId?: string | null }) {
  const S = useS();
  const styles = useStyles();
  const notif = useSpacesStore((s) => s.notif);
  const run = useSpacesStore((s) => s.run);
  const cur = notif.find((n) => n.spaceId === spaceId && (n.channelId ?? null) === (channelId ?? null));
  const set = async (patch: { level?: NotifyLevel | null; mutedUntil?: string | null }) => {
    const next = { spaceId, channelId: channelId ?? null, level: cur?.level ?? null, mutedUntil: cur?.mutedUntil ?? null, ...patch };
    useSpacesStore.setState((s) => ({ notif: [...s.notif.filter((n) => !(n.spaceId === spaceId && (n.channelId ?? null) === (channelId ?? null))), next] }));
    await run((b) => b.setNotificationSetting(next));
  };
  const muted = !!cur?.mutedUntil && new Date(cur.mutedUntil) > new Date();
  const levels: Array<{ v: NotifyLevel | null; l: string; d: string }> = [
    ...(channelId ? [{ v: null, l: 'Use Space default', d: 'Follow the Space notification setting' }] : []),
    { v: 'all', l: 'All Messages', d: 'Get notified for every message' },
    { v: 'mentions', l: 'Only @mentions', d: 'Recommended for busy Spaces' },
    { v: 'nothing', l: 'Nothing', d: 'Never notify' },
  ];
  return (
    <Sheet visible={visible} onClose={onClose} title={channelId ? 'Channel Notifications' : 'Notification Settings'}>
      <ToggleRow
        title={channelId ? 'Mute Channel' : 'Mute Space'}
        description={muted ? `Muted until ${new Date(cur!.mutedUntil!).toLocaleString()}` : 'Muting hides unread indicators and stops notifications.'}
        value={muted}
        onChange={(v) => set({ mutedUntil: v ? new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString() : null })}
      />
      <SectionLabel>Notify me about</SectionLabel>
      {levels.map((o) => (
        <Hoverable key={String(o.v)} onPress={() => set({ level: o.v })} style={styles.typeRow} accessibilityLabel={o.l}>
          <View style={{ flex: 1 }}>
            <Text style={styles.typeLabel}>{o.l}</Text>
            <Text style={styles.sub}>{o.d}</Text>
          </View>
          <Ico name={(cur?.level ?? null) === o.v ? 'radio-button-on' : 'radio-button-off'} size={20} color={(cur?.level ?? null) === o.v ? S.accentLight : S.text3} />
        </Hoverable>
      ))}
    </Sheet>
  );
}

// ── Nickname ────────────────────────────────────────────────────────────────
export function NicknameSheet({ visible, onClose, spaceId, userId }: { visible: boolean; onClose: () => void; spaceId: string; userId: string }) {
  const S = useS();
  const styles = useStyles();
  const data = useSpaceData(spaceId);
  const run = useSpacesStore((s) => s.run);
  const current = data.members.find((m) => m.userId === userId)?.nickname ?? '';
  const [nick, setNick] = useState(current);
  useEffect(() => setNick(current), [visible]);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Change Nickname"
      footer={
        <>
          <Button title="Reset" kind="ghost" small onPress={async () => { await run((b) => b.setNickname(spaceId, userId, null)); onClose(); }} />
          <Button title="Save" small onPress={async () => { const ok = await run((b) => b.setNickname(spaceId, userId, nick), 'Nickname updated'); if (ok !== undefined) onClose(); }} />
        </>
      }
    >
      <Field label="Nickname" value={nick} onChangeText={setNick} maxLength={32} autoFocus placeholder="Nickname for this Space" />
      <Text style={styles.sub}>Nicknames are only visible in this Space.</Text>
    </Sheet>
  );
}

// ── Space menu ──────────────────────────────────────────────────────────────
export function SpaceMenuSheet({ visible, onClose, spaceId }: { visible: boolean; onClose: () => void; spaceId: string }) {
  const devMode = useSpacesPrefs((p) => p.developerMode);
  const S = useS();
  const styles = useStyles();
  const space = useSpace(spaceId);
  const perms = useBasePerms(spaceId);
  const me = useMyMember(spaceId);
  const data = useSpaceData(spaceId);
  const run = useSpacesStore((s) => s.run);
  const ack = useSpacesStore((s) => s.ack);
  const toast = useSpacesStore((s) => s.toast);
  const [sheet, setSheet] = useState<null | 'invite' | 'channel' | 'category' | 'notif' | 'nick'>(null);
  if (!space) return null;
  const isOwner = space.ownerId === me?.userId;
  const canSettings = has(perms, P.MANAGE_SPACE) || has(perms, P.MANAGE_ROLES) || has(perms, P.KICK_MEMBERS) || has(perms, P.BAN_MEMBERS) || has(perms, P.VIEW_AUDIT_LOG) || has(perms, P.MANAGE_CHANNELS);
  const go = (fn: () => void) => () => {
    onClose();
    setTimeout(fn, 120);
  };
  return (
    <>
      <Sheet visible={visible} onClose={onClose} title={space.name}>
        <View style={styles.statsRow}>
          <View style={[styles.modeBadge, { borderColor: space.mode === 'private' ? S.successLine : S.activeBorder }]}>
            <Ico name={space.mode === 'private' ? 'lock-closed' : 'globe-outline'} size={13} color={space.mode === 'private' ? S.success : S.accentLight} />
            <Text style={[styles.modeText, { color: space.mode === 'private' ? S.success : S.accentLight }]}>{space.mode === 'private' ? 'Private · end-to-end encrypted' : 'Community · not end-to-end encrypted'}</Text>
          </View>
          <Text style={styles.sub}>{data.members.length} members</Text>
        </View>
        <View>
          <MenuItem icon="person-add-outline" label="Invite People" onPress={() => setSheet('invite')} />
          {canSettings && <MenuItem icon="settings-outline" label="Space Settings" onPress={go(() => router.push(`/space/${spaceId}/settings` as any))} />}
          {has(perms, P.MANAGE_CHANNELS) && <MenuItem icon="add-circle-outline" label="Create Channel" onPress={() => setSheet('channel')} />}
          {has(perms, P.MANAGE_CHANNELS) && <MenuItem icon="folder-open-outline" label="Create Category" onPress={() => setSheet('category')} />}
          <MenuItem icon="notifications-outline" label="Notification Settings" onPress={() => setSheet('notif')} />
          {has(perms, P.CHANGE_NICKNAME) && <MenuItem icon="create-outline" label="Edit Space Profile" hint={me?.nickname ? `Nickname: ${me.nickname}` : 'Set a nickname for this Space'} onPress={() => setSheet('nick')} />}
          <MenuItem icon="checkmark-done-outline" label="Mark As Read" onPress={() => { data.channels.forEach((c) => ack(c.id)); toast('Marked as read', 'success'); onClose(); }} />
          {devMode && <MenuItem icon="copy-outline" label="Copy Space ID" onPress={async () => { await Clipboard.setString(spaceId); toast('Space ID copied', 'success'); }} />}
          {!isOwner && <MenuItem icon="exit-outline" label="Leave Space" danger onPress={go(() => run((b) => b.leaveSpace(spaceId), 'Left the Space'))} />}
        </View>
      </Sheet>
      <InviteSheet visible={sheet === 'invite'} onClose={() => setSheet(null)} spaceId={spaceId} />
      <CreateChannelSheet visible={sheet === 'channel' || sheet === 'category'} category={sheet === 'category'} onClose={() => setSheet(null)} spaceId={spaceId} />
      <NotificationSheet visible={sheet === 'notif'} onClose={() => setSheet(null)} spaceId={spaceId} />
      {me && <NicknameSheet visible={sheet === 'nick'} onClose={() => setSheet(null)} spaceId={spaceId} userId={me.userId} />}
    </>
  );
}

// ── Channel quick actions (long-press / right-click) ────────────────────────
export function ChannelActionsSheet({ channel, onClose }: { channel: Channel | null; onClose: () => void }) {
  const devMode = useSpacesPrefs((p) => p.developerMode);
  const S = useS();
  const styles = useStyles();
  const spaceId = channel?.spaceId ?? null;
  const perms = useChannelPerms(spaceId, channel?.id);
  const run = useSpacesStore((s) => s.run);
  const ack = useSpacesStore((s) => s.ack);
  const toast = useSpacesStore((s) => s.toast);
  const [sheet, setSheet] = useState<null | 'notif' | 'invite' | 'create'>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lastChannel, setLastChannel] = useState<Channel | null>(null);
  useEffect(() => {
    if (channel) setLastChannel(channel);
    setConfirmDelete(false);
  }, [channel]);
  const ch = channel ?? lastChannel;
  if (!ch) return null;
  const isCat = ch.type === 'category';
  return (
    <>
      <Sheet visible={!!channel} onClose={onClose} title={isCat ? ch.name : `${ch.type === 'text' ? '#' : ''}${ch.name}`}>
        <View>
          {!isCat && <MenuItem icon="checkmark-done-outline" label="Mark As Read" onPress={() => { ack(ch.id); onClose(); }} />}
          {!isCat && <MenuItem icon="notifications-outline" label="Notification Settings" onPress={() => setSheet('notif')} />}
          {!isCat && has(perms, P.CREATE_INVITE) && <MenuItem icon="person-add-outline" label="Invite to Channel" onPress={() => setSheet('invite')} />}
          {isCat && has(perms, P.MANAGE_CHANNELS) && <MenuItem icon="add-circle-outline" label="Create Channel" onPress={() => setSheet('create')} />}
          {(has(perms, P.MANAGE_CHANNELS) || has(perms, P.MANAGE_ROLES)) && (
            <MenuItem icon="settings-outline" label={isCat ? 'Edit Category' : 'Edit Channel'} onPress={() => { onClose(); setTimeout(() => router.push(`/space/${ch.spaceId}/channel-settings/${ch.id}` as any), 120); }} />
          )}
          <MenuItem icon="link-outline" label="Copy Link" onPress={async () => { await Clipboard.setString(channelUrl(ch.spaceId, ch.id)); toast('Link copied', 'success'); }} />
          {devMode && <MenuItem icon="copy-outline" label="Copy Channel ID" onPress={async () => { await Clipboard.setString(ch.id); toast('Channel ID copied', 'success'); }} />}
          {has(perms, P.MANAGE_CHANNELS) && (
            confirmDelete ? (
              <View style={styles.confirm}>
                <Text style={styles.typeLabel}>Delete {ch.name}? This can’t be undone.</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button title="Cancel" kind="secondary" small onPress={() => setConfirmDelete(false)} />
                  <Button title="Delete" kind="danger" small onPress={async () => { await run((b) => b.deleteChannel(ch.id), 'Deleted'); onClose(); }} />
                </View>
              </View>
            ) : (
              <MenuItem icon="trash-outline" label={isCat ? 'Delete Category' : 'Delete Channel'} danger onPress={() => setConfirmDelete(true)} />
            )
          )}
        </View>
      </Sheet>
      <NotificationSheet visible={sheet === 'notif'} onClose={() => setSheet(null)} spaceId={ch.spaceId} channelId={ch.id} />
      <InviteSheet visible={sheet === 'invite'} onClose={() => setSheet(null)} spaceId={ch.spaceId} channelId={ch.id} />
      <CreateChannelSheet visible={sheet === 'create'} onClose={() => setSheet(null)} spaceId={ch.spaceId} parentId={ch.id} />
    </>
  );
}

const useStyles = spacesStyles((S) => ({
  sub: { color: S.text3, fontSize: 13, lineHeight: 18 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 16, backgroundColor: S.card, borderWidth: 1, borderColor: S.border },
  typeRowActive: { borderColor: S.activeBorder, backgroundColor: S.active },
  typeLabel: { color: S.text, fontSize: 15, fontWeight: '700' },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 11, borderRadius: 12, backgroundColor: S.active, borderWidth: 1, borderColor: S.activeBorder },
  previewText: { color: S.text, fontSize: 15, fontWeight: '600' },
  roleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 12 },
  roleDot: { width: 12, height: 12, borderRadius: 6 },
  linkBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 6, paddingLeft: 14, borderRadius: 16, backgroundColor: S.bg3, borderWidth: 1, borderColor: S.activeBorder },
  linkText: { flex: 1, color: S.text, fontSize: 14, fontWeight: '600' },
  contactSearch: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, borderRadius: 12, backgroundColor: S.bg3, borderWidth: 1, borderColor: S.border },
  contactSearchInput: { flex: 1, color: S.text, fontSize: 14.5, paddingVertical: 11, paddingRight: 12, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  contactList: { maxHeight: 280 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 4 },
  contactName: { color: S.text, fontSize: 15, fontWeight: '600' },
  contactSub: { color: S.text3, fontSize: 12.5, marginTop: 1 },
  contactJoined: { color: S.text3, fontSize: 13, fontWeight: '600', paddingHorizontal: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  chipOn: { backgroundColor: S.active, borderColor: S.activeBorder },
  chipText: { color: S.text2, fontWeight: '700', fontSize: 13 },
  statsRow: { gap: 8 },
  modeBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  modeText: { fontSize: 12, fontWeight: '700' },
  confirm: { gap: 10, padding: 12, borderRadius: 16, backgroundColor: S.dangerTint, borderWidth: 1, borderColor: S.danger },
}));
