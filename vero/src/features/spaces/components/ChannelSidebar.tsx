/**
 * Channel sidebar: Space header, live stage banner, collapsible categories, channel rows
 * (unread / mention / muted states), voice members nested under voice channels,
 * voice-connected bar and the user panel.
 */
import React, { memo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useSpacesStore } from '../stores/useSpacesStore';
import {
  memberDisplay, useBasePerms, useChannelTree, useMyId, useSpace, useSpaceData, useUnread, useVoiceMembers,
} from '../stores/selectors';
import { has, NONE, P } from '../permissions/bits';
import type { Channel } from '../models';
import { Avatar, Badge, ChannelIcon, Hoverable, Ico, IconBtn, SpaceIcon, StatusPill, glass, spacesStyles, useS } from './ui';
import { ChannelActionsSheet, CreateChannelSheet, InviteSheet, SpaceMenuSheet } from './sheets';
import { VoiceConnectedBar, UserPanel } from './VoiceBar';

const isPrivateChannel = (c: Channel, spaceId: string) =>
  c.overwrites.some((o) => o.type === 0 && o.id === spaceId && (o.deny & P.VIEW_CHANNEL) !== NONE);

const VoiceMembers = memo(function VoiceMembers({ spaceId, channel, onPressUser }: { spaceId: string; channel: Channel; onPressUser?: (userId: string) => void }) {
  const S = useS();
  const styles = useStyles();
  const states = useVoiceMembers(spaceId, channel.id);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const speaking = useSpacesStore((s) => s.speaking);
  if (!states.length) return null;
  const isStage = channel.type === 'stage';
  const shown = isStage ? states.filter((v) => !v.suppress) : states;
  return (
    <View style={styles.voiceList}>
      {shown.map((v) => {
        const d = memberDisplay(v.userId, data, users);
        const u = users[v.userId];
        return (
          <Hoverable key={v.userId} onPress={() => onPressUser?.(v.userId)} style={styles.voiceRow} accessibilityLabel={`${d.name} in voice`}>
            <Avatar id={v.userId} name={d.name} url={u?.avatarUrl} size={22} speaking={!!speaking[v.userId]} />
            <Text numberOfLines={1} style={[styles.voiceName, speaking[v.userId] && { color: S.text }]}>{d.name}</Text>
            <View style={styles.voiceIcons}>
              {v.selfStream && <View style={styles.live}><Text style={styles.liveText}>LIVE</Text></View>}
              {v.selfVideo && <Ico name="videocam" size={13} color={S.text3} />}
              {(v.serverMute || v.selfMute) && <Ico name="mic-off" size={13} color={v.serverMute ? S.danger : S.text3} />}
              {(v.serverDeaf || v.selfDeaf) && <Ico name="volume-mute" size={13} color={v.serverDeaf ? S.danger : S.text3} />}
            </View>
          </Hoverable>
        );
      })}
      {isStage && states.length > shown.length && (
        <Text style={styles.audienceText}>
          <Ico name="people" size={11} color={S.text3} /> {states.length - shown.length} listening
        </Text>
      )}
    </View>
  );
});

function ChannelRow({
  channel, spaceId, active, unread, mentions, muted, onPress, onLongPress, canManage,
}: {
  channel: Channel;
  spaceId: string;
  active: boolean;
  unread: boolean;
  mentions: number;
  muted: boolean;
  onPress: () => void;
  onLongPress: () => void;
  canManage: boolean;
}) {
  const S = useS();
  const styles = useStyles();
  const voice = channel.type === 'voice' || channel.type === 'stage';
  const count = useVoiceMembers(spaceId, channel.id).length;
  const stageLive = useSpaceData(spaceId).stages.some((s) => s.channelId === channel.id);
  const color = active ? S.text : unread ? S.text : muted ? S.border : S.text3;
  return (
    <View>
      {unread && !active && <View style={styles.unreadPip} />}
      <Hoverable
        container
        onPress={onPress}
        onLongPress={onLongPress}
        style={[styles.row, active && styles.rowActive]}
        accessibilityLabel={`${channel.name}${unread ? ', unread' : ''}${mentions ? `, ${mentions} mentions` : ''}`}
      >
        {({ hovered }: any) => (
          <>
            <ChannelIcon type={channel.type} isPrivate={isPrivateChannel(channel, spaceId)} color={stageLive ? S.success : active ? S.accentLight : color} />
            <Text numberOfLines={1} style={[styles.rowText, { color: hovered && !active ? S.text2 : color }, (unread || active) && { fontWeight: '700' }]}>
              {channel.name}
            </Text>
            {voice && channel.userLimit ? (
              <Text style={styles.limit}>{String(count).padStart(2, '0')}/{String(channel.userLimit).padStart(2, '0')}</Text>
            ) : null}
            {stageLive && <View style={styles.livePill}><Text style={styles.livePillText}>LIVE</Text></View>}
            <Badge count={mentions} />
            {(hovered || active) && canManage && Platform.OS === 'web' ? (
              <IconBtn name="settings-sharp" size={14} label="Edit channel" style={styles.gear} onPress={() => router.push(`/space/${spaceId}/channel-settings/${channel.id}` as any)} />
            ) : null}
          </>
        )}
      </Hoverable>
    </View>
  );
}

export function ChannelSidebar({
  spaceId, activeChannelId, onSelectChannel, onPressUser, style,
}: {
  spaceId: string;
  activeChannelId?: string | null;
  onSelectChannel: (c: Channel) => void;
  onPressUser?: (userId: string) => void;
  style?: any;
}) {
  const S = useS();
  const styles = useStyles();
  const space = useSpace(spaceId);
  const users = useSpacesStore((s) => s.users);
  const tree = useChannelTree(spaceId);
  const data = useSpaceData(spaceId);
  const { byChannel } = useUnread(spaceId);
  const collapsed = useSpacesStore((s) => s.collapsed);
  const toggle = useSpacesStore((s) => s.toggleCollapsed);
  const notif = useSpacesStore((s) => s.notif);
  const perms = useBasePerms(spaceId);
  const me = useMyId();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState(false);
  const [invite, setInvite] = useState(false);
  const [actions, setActions] = useState<Channel | null>(null);
  const [createIn, setCreateIn] = useState<string | null | undefined>(undefined);
  const canManage = has(perms, P.MANAGE_CHANNELS);

  if (!space) return <View style={[styles.wrap, style]} />;
  const liveStage = data.stages[0];
  const liveStageChannel = liveStage ? data.channels.find((c) => c.id === liveStage.channelId) : undefined;
  const onlineCount = data.members.filter((m) => (users[m.userId]?.status ?? 'offline') !== 'offline').length;
  const isMuted = (id: string) => notif.some((n) => n.channelId === id && (n.level === 'nothing' || (n.mutedUntil && new Date(n.mutedUntil) > new Date())));

  return (
    <View style={[styles.wrap, style]}>
      <Hoverable onPress={() => setMenu(true)} style={[styles.header, { paddingTop: Platform.OS === 'web' ? 0 : insets.top }]} hoverStyle={{ backgroundColor: S.hover }} accessibilityLabel={`${space.name} menu`}>
        <View style={[styles.accentBar, { backgroundColor: space.accent }]} />
        <View style={styles.headerInner}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text numberOfLines={1} style={styles.spaceName}>{space.name}</Text>
            <View style={styles.metaRow}>
              <View style={styles.onlineDot} />
              <Text style={styles.metaText}>{onlineCount} online</Text>
              <Text style={styles.metaText}>·</Text>
              <Text style={styles.metaText}>{data.members.length} {data.members.length === 1 ? 'member' : 'members'}</Text>
            </View>
          </View>
          <View style={styles.chev}>
            <Ico name="chevron-down" size={16} color={S.text} />
          </View>
        </View>
        <View style={styles.pillRow}>
          {space.mode === 'private' ? <StatusPill text="END-TO-END ENCRYPTED" /> : <StatusPill text="COMMUNITY · NOT E2EE" color={S.accentLight} />}
        </View>
      </Hoverable>

      <View style={styles.searchRow}>
        <Hoverable onPress={() => router.push(`/space/${spaceId}/search` as any)} style={styles.searchBox} hoverStyle={{ borderColor: S.borderLight }} accessibilityLabel="Search this Space">
          <Ico name="search" size={15} color={S.text3} />
          <Text style={styles.searchText} numberOfLines={1}>Search {space.name}</Text>
        </Hoverable>
        <IconBtn name="person-add" label="Invite people" size={18} onPress={() => setInvite(true)} style={styles.inviteBtn} color={S.accentLight} />
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16, paddingTop: 4 }}>
        {liveStage && liveStageChannel && (
          <Hoverable onPress={() => onSelectChannel(liveStageChannel)} style={styles.stageBanner} accessibilityLabel="Live stage">
            <View style={styles.stageDot} />
            <View style={{ flex: 1 }}>
              <Text style={styles.stageLive}>LIVE ON STAGE</Text>
              <Text numberOfLines={1} style={styles.stageTopic}>{liveStage.topic}</Text>
            </View>
            <Ico name="radio" size={18} color={S.success} />
          </Hoverable>
        )}

        {tree.map((g) => {
          const catId = g.category?.id;
          const isCollapsed = catId ? !!collapsed[catId] : false;
          return (
            <View key={catId ?? 'root'} style={{ marginTop: g.category ? 14 : 2 }}>
              {g.category && (
                <View style={styles.catRow}>
                  <Hoverable onPress={() => toggle(catId!)} onLongPress={() => setActions(g.category)} style={styles.catBtn} accessibilityLabel={`${g.category.name} category`}>
                    <Ico name={isCollapsed ? 'chevron-forward' : 'chevron-down'} size={11} color={S.text3} />
                    <Text numberOfLines={1} style={styles.catText}>{g.category.name}</Text>
                  </Hoverable>
                  {canManage && <IconBtn name="add" size={17} label={`Create channel in ${g.category.name}`} style={styles.catAdd} onPress={() => setCreateIn(catId!)} />}
                </View>
              )}
              {g.channels
                .filter((c) => !isCollapsed || c.id === activeChannelId || byChannel[c.id]?.unread || data.voiceStates.some((v) => v.channelId === c.id && v.userId === me))
                .map((c) => (
                  <View key={c.id}>
                    <ChannelRow
                      channel={c}
                      spaceId={spaceId}
                      active={c.id === activeChannelId}
                      unread={!!byChannel[c.id]?.unread}
                      mentions={byChannel[c.id]?.mentions ?? 0}
                      muted={isMuted(c.id)}
                      canManage={canManage}
                      onPress={() => onSelectChannel(c)}
                      onLongPress={() => setActions(c)}
                    />
                    {(c.type === 'voice' || c.type === 'stage') && <VoiceMembers spaceId={spaceId} channel={c} onPressUser={onPressUser} />}
                  </View>
                ))}
            </View>
          );
        })}
        {canManage && (
          <Hoverable onPress={() => setCreateIn(null)} style={[styles.row, { marginTop: 14 }]} accessibilityLabel="Create channel">
            <Ico name="add-circle-outline" size={18} color={S.text3} />
            <Text style={[styles.rowText, { color: S.text3 }]}>Create Channel</Text>
          </Hoverable>
        )}
      </ScrollView>

      <VoiceConnectedBar onOpen={(c) => onSelectChannel(c)} />
      <UserPanel spaceId={spaceId} onPressUser={onPressUser} />

      <SpaceMenuSheet visible={menu} onClose={() => setMenu(false)} spaceId={spaceId} />
      <InviteSheet visible={invite} onClose={() => setInvite(false)} spaceId={spaceId} />
      <ChannelActionsSheet channel={actions} onClose={() => setActions(null)} />
      <CreateChannelSheet visible={createIn !== undefined} onClose={() => setCreateIn(undefined)} spaceId={spaceId} parentId={createIn ?? null} onCreated={(c) => c.type !== 'category' && onSelectChannel(c)} />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  wrap: { width: 264, backgroundColor: S.bg1, borderRightWidth: 1, borderRightColor: S.hover },
  header: { backgroundColor: S.header, borderBottomWidth: 1, borderBottomColor: S.border, paddingBottom: 10 },
  accentBar: { height: 3, opacity: 0.9 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: S.success },
  metaText: { color: S.text3, fontSize: 12, fontWeight: '500' },
  pillRow: { paddingHorizontal: 14, marginTop: 2 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4 },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, paddingHorizontal: 11, borderRadius: 10, backgroundColor: S.bg2, borderWidth: 1, borderColor: S.border },
  searchText: { flex: 1, color: S.text3, fontSize: 13, fontWeight: '500' },
  inviteBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: S.active, borderColor: S.activeBorder },
  headerInner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 },
  spaceName: { color: S.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.2 },
  chev: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  quickRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 10, marginBottom: 6 },
  quickBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 34, borderRadius: 12, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  quickText: { color: S.text2, fontSize: 12.5, fontWeight: '700', letterSpacing: 0.3 },
  stageBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 10, marginTop: 6, padding: 11, borderRadius: 14, backgroundColor: S.successTint, borderWidth: 1, borderColor: S.successLine },
  stageDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: S.success, ...(glass.glow(S.success, 5, 0.9) as any) },
  stageLive: { color: S.success, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  stageTopic: { color: S.text, fontSize: 13, fontWeight: '700' },
  catRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 6 },
  catBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, marginLeft: 4, borderRadius: 6 },
  catText: { color: S.text3, fontSize: 10.5, fontFamily: S.font.mono, letterSpacing: 1.1, textTransform: 'uppercase', flex: 1 },
  catAdd: { width: 26, height: 26, backgroundColor: 'transparent', borderColor: 'transparent' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 8, marginVertical: 1, paddingHorizontal: 9, height: 34, borderRadius: 9 },
  rowActive: { backgroundColor: S.field },
  rowText: { flex: 1, fontSize: 15, fontWeight: '500' },
  unreadPip: { position: 'absolute', left: 0, top: 13, width: 4, height: 10, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: S.accentLight, ...(glass.glow(S.accent, 5, 0.9) as any) },
  limit: { color: S.text3, fontSize: 11, fontWeight: '700', backgroundColor: S.bg0, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 },
  livePill: { backgroundColor: S.success, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  livePillText: { color: S.onDanger, fontSize: 9.5, fontWeight: '900' },
  gear: { width: 24, height: 24, backgroundColor: 'transparent', borderColor: 'transparent' },
  voiceList: { paddingLeft: 36, paddingRight: 8, paddingBottom: 4, gap: 1 },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, paddingHorizontal: 6, borderRadius: 9 },
  voiceName: { flex: 1, color: S.text2, fontSize: 13.5, fontWeight: '500' },
  voiceIcons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  live: { backgroundColor: S.danger, borderRadius: 4, paddingHorizontal: 4 },
  liveText: { color: S.onDanger, fontSize: 9, fontWeight: '900' },
  audienceText: { color: S.text3, fontSize: 12, paddingLeft: 6, paddingVertical: 3 },
}));
