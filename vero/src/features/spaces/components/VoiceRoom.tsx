/**
 * Voice channel room: participant grid with speaking rings, video/stream badges,
 * control bar, text-in-voice toggle, join screen with capacity.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useChannel, useChannelPerms, useMyVoice, useSpaceData, useVoiceMembers } from '../stores/selectors';
import { has, P } from '../permissions/bits';
import type { VoiceState } from '../models';
import { Avatar, Backdrop, Button, EmptyState, Hoverable, Ico, StatusPill, glass, spacesStyles, useLayout, useS } from './ui';
import { ChannelHeader } from './ChannelHeader';
import { HeaderBtn, TextChannelView } from './TextChannelView';

function Tile({ v, spaceId, onPress, big }: { v: VoiceState; spaceId: string; onPress: () => void; big: boolean }) {
  const S = useS();
  const styles = useStyles();
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const speaking = useSpacesStore((s) => !!s.speaking[v.userId]);
  const d = memberDisplay(v.userId, data, users);
  const u = users[v.userId];
  return (
    <Hoverable onPress={onPress} style={[styles.tile, big && styles.tileBig, speaking && styles.tileSpeaking, (v.selfVideo || v.selfStream) && { backgroundColor: S.stage }]} accessibilityLabel={`${d.name}${speaking ? ', speaking' : ''}`}>
      {(v.selfVideo || v.selfStream) && (
        <View style={styles.videoBg}>
          <Ico name={v.selfStream ? 'desktop-outline' : 'videocam-outline'} size={big ? 46 : 32} color={S.borderLight} />
        </View>
      )}
      <Avatar id={v.userId} name={d.name} url={u?.avatarUrl} size={big ? 84 : 64} speaking={speaking} />
      <View style={styles.tileFooter}>
        {v.selfStream && <View style={styles.live}><Text style={styles.liveText}>LIVE</Text></View>}
        <Text numberOfLines={1} style={styles.tileName}>{d.name}</Text>
        {(v.selfMute || v.serverMute) && <Ico name="mic-off" size={14} color={v.serverMute ? S.danger : S.text2} />}
        {(v.selfDeaf || v.serverDeaf) && <Ico name="volume-mute" size={14} color={v.serverDeaf ? S.danger : S.text2} />}
      </View>
    </Hoverable>
  );
}

export function ControlBar({ spaceId, channelId }: { spaceId: string; channelId: string }) {
  const S = useS();
  const styles = useStyles();
  const v = useMyVoice();
  const perms = useChannelPerms(spaceId, channelId);
  const s = useSpacesStore();
  if (!v || v.channelId !== channelId) return null;
  const muted = v.selfMute || v.serverMute || v.suppress;
  const Ctrl = ({ icon, label, on, off, danger, onPress, disabled }: any) => (
    <Hoverable onPress={onPress} disabled={disabled} style={[styles.ctrl, on && styles.ctrlOn, off && styles.ctrlOff, danger && styles.ctrlDanger]} hoverStyle={{ borderColor: S.activeBorder }} accessibilityLabel={label}>
      <Ico name={icon} size={23} color={danger ? S.onDanger : on ? S.accentLight : off ? S.danger : S.text} />
    </Hoverable>
  );
  return (
    <View style={styles.controls}>
      <Ctrl icon={muted ? 'mic-off' : 'mic'} label={muted ? 'Unmute' : 'Mute'} off={muted} onPress={s.toggleMute} />
      <Ctrl icon={v.selfVideo ? 'videocam' : 'videocam-off'} label="Camera" on={v.selfVideo} onPress={s.toggleVideo} disabled={!has(perms, P.STREAM)} />
      <Ctrl icon="desktop-outline" label="Share screen" on={v.selfStream} onPress={s.toggleScreen} disabled={!has(perms, P.STREAM)} />
      <Ctrl icon={v.selfDeaf ? 'volume-mute' : 'headset'} label={v.selfDeaf ? 'Undeafen' : 'Deafen'} off={v.selfDeaf} onPress={s.toggleDeafen} />
      <Ctrl icon="call" label="Disconnect" danger onPress={s.leaveVoice} />
    </View>
  );
}

export function VoiceRoom({ spaceId, channelId, onBack, onPressUser, onOpenThread }: { spaceId: string; channelId: string; onBack?: () => void; onPressUser: (id: string) => void; onOpenThread: (id: string) => void }) {
  const S = useS();
  const styles = useStyles();
  const channel = useChannel(spaceId, channelId);
  const members = useVoiceMembers(spaceId, channelId);
  const my = useMyVoice();
  const perms = useChannelPerms(spaceId, channelId);
  const join = useSpacesStore((s) => s.joinVoice);
  const notice = useSpacesStore((s) => s.voiceNotice);
  const { isWide, width } = useLayout();
  const [chat, setChat] = useState(false);
  if (!channel) return <EmptyState icon="volume-high-outline" title="Channel not found" />;
  const connected = my?.channelId === channelId;
  const full = !!channel.userLimit && members.length >= channel.userLimit && !has(perms, P.MOVE_MEMBERS);
  const canConnect = has(perms, P.CONNECT);
  const big = members.length <= 2;

  return (
    <View style={styles.wrap}>
      <ChannelHeader
        spaceId={spaceId}
        channel={channel}
        onBack={onBack}
        right={<HeaderBtn icon="chatbubble-ellipses-outline" label="Text chat" active={chat} onPress={() => setChat((c) => !c)} />}
      />
      <View style={{ flex: 1, flexDirection: isWide ? 'row' : 'column' }}>
        <Backdrop tone="emerald" intensity={1.2} />
        <View style={{ flex: 1, display: chat && !isWide ? 'none' : 'flex' }}>
          {members.length === 0 ? (
            <EmptyState icon="volume-high" title={channel.name} text="No one is here yet. Jump in and others will see you in the channel list." />
          ) : (
            <ScrollView contentContainerStyle={[styles.grid, { maxWidth: Math.min(width, 1100) }]}>
              {members.map((v) => <Tile key={v.userId} v={v} spaceId={spaceId} big={big} onPress={() => onPressUser(v.userId)} />)}
            </ScrollView>
          )}
          {connected ? (
            <>
              {notice ? <Text style={styles.notice}>{notice}</Text> : null}
              <ControlBar spaceId={spaceId} channelId={channelId} />
            </>
          ) : (
            <View style={styles.joinBox}>
              <StatusPill text={members.length ? 'ROOM LIVE' : 'ROOM READY'} />
              <Text style={styles.joinText}>
                {members.length ? `${members.length} ${members.length === 1 ? 'person' : 'people'} in voice` : 'Ready to talk?'}
                {channel.userLimit ? ` · limit ${channel.userLimit}` : ''}
              </Text>
              <Button
                title={!canConnect ? 'No permission to connect' : full ? 'Channel is full' : my ? 'Switch to this channel' : 'Join Voice'}
                icon="volume-high"
                kind="success"
                disabled={!canConnect || full}
                onPress={() => join(channelId)}
                style={{ minWidth: 220 }}
              />
            </View>
          )}
        </View>
        {chat && (
          <View style={[isWide ? styles.sideChat : { flex: 1 }]}>
            <TextChannelView spaceId={spaceId} channelId={channelId} onOpenThread={onOpenThread} onPressUser={onPressUser} compactHeader onBack={() => setChat(false)} />
          </View>
        )}
      </View>
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  wrap: { flex: 1, backgroundColor: S.bg2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12, padding: 16, alignSelf: 'center', width: '100%' },
  tile: { width: 172, height: 132, borderRadius: 22, backgroundColor: S.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: S.border, overflow: 'hidden', ...(glass.lift as any) },
  tileBig: { width: 300, height: 212 },
  tileSpeaking: { borderColor: S.successLight, ...(glass.glow(S.success, 16, 0.45) as any) },
  videoBg: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: 'flex-end', justifyContent: 'flex-start', padding: 10 },
  tileFooter: { position: 'absolute', left: 8, bottom: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  tileName: { color: S.text, fontWeight: '700', fontSize: 12.5, backgroundColor: S.hover, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden', flexShrink: 1, borderWidth: 1, borderColor: S.border },
  live: { backgroundColor: S.danger, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  liveText: { color: S.onDanger, fontSize: 9.5, fontWeight: '900' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 18, marginBottom: 18, alignSelf: 'center', borderRadius: 999, backgroundColor: S.bg1, borderWidth: 1, borderColor: S.active, ...(glass.lift as any) },
  ctrl: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: S.card, borderWidth: 1, borderColor: S.border },
  ctrlOn: { backgroundColor: S.active, borderColor: S.activeBorder, ...(glass.glow(S.accent, 10, 0.35) as any) },
  ctrlOff: { backgroundColor: S.dangerTint, borderColor: S.danger },
  ctrlDanger: { backgroundColor: S.danger, borderColor: S.danger, ...(glass.glow(S.danger, 12, 0.5) as any) },
  joinBox: { alignItems: 'center', gap: 10, paddingVertical: 22, paddingBottom: 30 },
  joinText: { color: S.text2, fontSize: 14, fontWeight: '600' },
  notice: { color: S.warning, textAlign: 'center', fontSize: 12.5, paddingHorizontal: 20 },
  sideChat: { width: 380, borderLeftWidth: 1, borderLeftColor: S.border, backgroundColor: S.bg2 },
}));
