/**
 * Voice-connected bar (in sidebar & as a floating mini-bar on mobile) and the user panel.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSpacesStore } from '../stores/useSpacesStore';
import { useMyMember, useMyVoice, useSpaceData, memberDisplay } from '../stores/selectors';
import type { Channel } from '../models';
import { Avatar, Hoverable, Ico, IconBtn, StatusPill, glass, spacesStyles, useLayout, useS } from './ui';

export function VoiceConnectedBar({ onOpen }: { onOpen?: (c: Channel) => void }) {
  const S = useS();
  const styles = useStyles();
  const v = useMyVoice();
  const leave = useSpacesStore((s) => s.leaveVoice);
  const toggleVideo = useSpacesStore((s) => s.toggleVideo);
  const toggleScreen = useSpacesStore((s) => s.toggleScreen);
  const notice = useSpacesStore((s) => s.voiceNotice);
  if (!v || !v.channel) return null;
  const open = () => {
    if (onOpen) onOpen(v.channel!);
    else router.push(`/space/${v.spaceId}/${v.channelId}` as any);
  };
  return (
    <View style={styles.bar}>
      <View style={styles.barTop}>
        <Hoverable onPress={open} style={{ flex: 1 }} accessibilityLabel="Open voice channel">
          <View style={styles.statusRow}>
            <StatusPill text={v.channel.type === 'stage' ? 'STAGE CONNECTED' : 'VOICE CONNECTED'} />
          </View>
          <Text numberOfLines={1} style={styles.where}>{v.channel.name} / {v.space?.name}</Text>
        </Hoverable>
        <IconBtn name="call" label="Disconnect" danger onPress={leave} size={18} />
      </View>
      {notice ? <Text style={styles.notice} numberOfLines={2}>{notice}</Text> : null}
      {v.channel.type === 'voice' && (
        <View style={styles.actions}>
          <Hoverable onPress={toggleVideo} style={[styles.action, v.selfVideo && styles.actionOn]} accessibilityLabel="Toggle camera">
            <Ico name={v.selfVideo ? 'videocam' : 'videocam-outline'} size={17} color={v.selfVideo ? S.onAccent : S.text2} />
            <Text style={[styles.actionText, v.selfVideo && { color: S.onAccent }]}>Video</Text>
          </Hoverable>
          <Hoverable onPress={toggleScreen} style={[styles.action, v.selfStream && styles.actionOn]} accessibilityLabel="Toggle screen share">
            <Ico name="desktop-outline" size={17} color={v.selfStream ? S.onAccent : S.text2} />
            <Text style={[styles.actionText, v.selfStream && { color: S.onAccent }]}>Screen</Text>
          </Hoverable>
        </View>
      )}
    </View>
  );
}

export function UserPanel({ spaceId, onPressUser }: { spaceId?: string | null; onPressUser?: (userId: string) => void }) {
  const S = useS();
  const styles = useStyles();
  const me = useSpacesStore((s) => s.me);
  const users = useSpacesStore((s) => s.users);
  const data = useSpaceData(spaceId);
  const member = useMyMember(spaceId);
  const v = useMyVoice();
  const speaking = useSpacesStore((s) => (me ? !!s.speaking[me.id] : false));
  const toggleMute = useSpacesStore((s) => s.toggleMute);
  const toggleDeafen = useSpacesStore((s) => s.toggleDeafen);
  const insets = useSafeAreaInsets();
  const { isWide } = useLayout();
  if (!me) return null;
  const d = memberDisplay(me.id, data, users);
  const muted = !!v && (v.selfMute || v.serverMute || v.suppress);
  const deaf = !!v && (v.selfDeaf || v.serverDeaf);
  return (
    <View style={[styles.panel, !isWide && { marginBottom: 8 + insets.bottom }]}>
      <Hoverable onPress={() => (onPressUser ? onPressUser(me.id) : router.push('/space/preferences' as any))} style={styles.me} accessibilityLabel="Your profile">
        <Avatar id={me.id} name={d.name} url={me.avatarUrl} size={36} status="online" speaking={speaking} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={[styles.meName, d.color ? { color: d.color } : null]}>{member?.nickname || me.displayName}</Text>
          <Text numberOfLines={1} style={styles.meSub}>@{me.username}</Text>
        </View>
      </Hoverable>
      <IconBtn name={muted ? 'mic-off' : 'mic'} label={muted ? 'Unmute' : 'Mute'} onPress={toggleMute} disabled={!v} color={muted ? S.danger : S.text2} size={19} />
      <IconBtn name={deaf ? 'volume-mute' : 'headset'} label={deaf ? 'Undeafen' : 'Deafen'} onPress={toggleDeafen} disabled={!v} color={deaf ? S.danger : S.text2} size={19} />
      <IconBtn name="settings-sharp" label="Spaces settings" size={18} onPress={() => router.push('/space/preferences' as any)} />
    </View>
  );
}

/** Floating mini voice bar for mobile screens outside the Spaces sidebar. */
export function FloatingVoiceBar() {
  const S = useS();
  const styles = useStyles();
  const v = useMyVoice();
  const leave = useSpacesStore((s) => s.leaveVoice);
  const toggleMute = useSpacesStore((s) => s.toggleMute);
  if (!v || !v.channel) return null;
  const muted = v.selfMute || v.serverMute || v.suppress;
  return (
    <Hoverable container onPress={() => router.push(`/space/${v.spaceId}/${v.channelId}` as any)} style={styles.floating} accessibilityLabel="Open voice">
      <View style={styles.pulse} />
      <View style={{ flex: 1 }}>
        <Text style={styles.connected}>{v.channel.type === 'stage' ? 'On Stage' : 'In Voice'}</Text>
        <Text numberOfLines={1} style={styles.where}>{v.channel.name} · {v.space?.name}</Text>
      </View>
      <IconBtn name={muted ? 'mic-off' : 'mic'} label="Toggle mute" onPress={toggleMute} color={muted ? S.danger : S.text} />
      <IconBtn name="call" label="Disconnect" danger onPress={leave} />
    </Hoverable>
  );
}

const useStyles = spacesStyles((S) => ({
  bar: { marginHorizontal: 8, marginBottom: 6, padding: 10, gap: 8, borderRadius: 16, backgroundColor: S.successTint, borderWidth: 1, borderColor: S.successLine },
  barTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  connected: { color: S.success, fontWeight: '800', fontSize: 13 },
  where: { color: S.text2, fontSize: 12, marginTop: 3 },
  notice: { color: S.warning, fontSize: 11.5 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 32, borderRadius: 10, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  actionOn: { backgroundColor: S.accent, borderColor: S.accent, ...(glass.glow(S.accent, 8, 0.45) as any) },
  actionText: { color: S.text2, fontWeight: '700', fontSize: 12.5 },
  panel: { flexDirection: 'row', alignItems: 'center', gap: 4, marginHorizontal: 8, marginBottom: 8, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 16, backgroundColor: S.card, borderWidth: 1, borderColor: S.active },
  me: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 4, borderRadius: 12 },
  meName: { color: S.text, fontSize: 14, fontWeight: '700' },
  meSub: { color: S.text3, fontSize: 11.5 },
  floating: { position: 'absolute', left: 10, right: 88, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, paddingLeft: 14, borderRadius: 18, backgroundColor: S.card, borderWidth: 1, borderColor: S.successLine, zIndex: 50, ...(glass.glow(S.success, 12, 0.25) as any) },
  pulse: { width: 10, height: 10, borderRadius: 5, backgroundColor: S.success, ...(glass.glow(S.success, 6, 0.9) as any) },
}));
