/**
 * Spaces home.
 *  - Wide (≥900px, tablets/desktop/web): rail · channels · chat · members/thread (4-pane).
 *  - Phone: rail · channel list; channels open as full screens with swipe-back.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useAuthStore } from '../../auth/useAuthStore';
import { useSpacesStore } from '../stores/useSpacesStore';
import { useChannelTree, useSpaceData } from '../stores/selectors';
import type { Channel } from '../models';
import { isThread } from '../models';
import { ServerRail } from '../components/ServerRail';
import { ChannelSidebar } from '../components/ChannelSidebar';
import { ChannelView } from '../components/ChannelView';
import { MemberList, MemberSheet } from '../components/MemberList';
import { TextChannelView } from '../components/TextChannelView';
import { Backdrop, Button, EmptyState, Ico, Toasts, spacesStyles, useLayout, useS } from '../components/ui';
import { useSpacesPrefs } from '../stores/useSpacesPrefs';
import { useSpacesShortcuts } from '../utils/useSpacesShortcuts';

export function NoSpaces() {
  const S = useS();
  const styles = useStyles();
  return (
    <EmptyState
      icon="planet-outline"
      title="Your Spaces live here"
      text="Spaces are communities with channels, roles, voice rooms and stages. Create one for your friends, or join with an invite."
      action={
        <View style={{ gap: 10, marginTop: 10, width: 260 }}>
          <Button title="Create a Space" icon="add" onPress={() => router.push('/space/create' as any)} />
          <Button title="Join or Discover" icon="compass-outline" kind="secondary" onPress={() => router.push('/space/discover' as any)} />
        </View>
      }
    />
  );
}

export function SpacesHome() {
  const S = useS();
  const styles = useStyles();
  const ready = useSpacesStore((s) => s.ready);
  const activeSpaceId = useSpacesStore((s) => s.activeSpaceId);
  const spaceCount = useSpacesStore((s) => s.spaceOrder.length);
  const lastChannel = useSpacesStore((s) => s.lastChannel);
  const setLastChannel = useSpacesStore((s) => s.setLastChannel);
  const { isWide, isXL } = useLayout();
  const tree = useChannelTree(activeSpaceId);
  const data = useSpaceData(activeSpaceId);
  const [profile, setProfile] = useState<string | null>(null);
  const showMembersPref = useSpacesPrefs((p) => p.showMemberList);
  const [membersOpen, setMembersOpen] = useState(showMembersPref);
  useEffect(() => setMembersOpen(showMembersPref), [showMembersPref]);
  const [threadId, setThreadId] = useState<string | null>(null);

  const firstChannel = useMemo(() => tree.flatMap((g) => g.channels).find((c) => c.type !== 'voice' && c.type !== 'stage'), [tree]);
  const remembered = activeSpaceId ? lastChannel[activeSpaceId] : undefined;
  const selectedId = remembered && data.channels.some((c) => c.id === remembered && !isThread(c.type)) ? remembered : firstChannel?.id;

  useEffect(() => setThreadId(null), [activeSpaceId, selectedId]);

  const selectChannel = (c: Channel) => {
    if (!activeSpaceId && !c.spaceId) return;
    const sid = c.spaceId;
    if (isWide) {
      if (isThread(c.type)) {
        setThreadId(c.id);
        return;
      }
      setLastChannel(sid, c.id);
      if (sid !== useSpacesStore.getState().activeSpaceId) useSpacesStore.getState().openSpace(sid);
      if (c.type === 'voice' && !useSpacesStore.getState().data[sid]?.voiceStates.some((v) => v.userId === useSpacesStore.getState().me?.id && v.channelId === c.id)) {
        useSpacesStore.getState().joinVoice(c.id);
      }
    } else {
      router.push(`/space/${sid}/${c.id}` as any);
    }
  };

  useSpacesShortcuts({ channelOrder: tree.flatMap((g) => g.channels), selectedId, onSelect: selectChannel });

  const openThread = (id: string) => {
    if (isWide) setThreadId(id);
    else router.push(`/space/${activeSpaceId}/${id}` as any);
  };

  const authed = useAuthStore((s) => s.isAuthenticated);
  const authLoading = useAuthStore((s) => s.isLoading);
  if (!authed && !authLoading) return <Redirect href="/" />;

  if (!ready) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={S.accentLight} />
        <Text style={{ color: S.text3, marginTop: 10 }}>Loading your Spaces…</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ServerRail />
      {spaceCount === 0 || !activeSpaceId ? (
        <View style={{ flex: 1, backgroundColor: S.bg2 }}>
          <Backdrop intensity={1.4} />
          <NoSpaces />
        </View>
      ) : isWide ? (
        <>
          <ChannelSidebar spaceId={activeSpaceId} activeChannelId={threadId ?? selectedId} onSelectChannel={selectChannel} onPressUser={setProfile} />
          <View style={styles.main}>
            {selectedId ? (
              <ChannelView
                spaceId={activeSpaceId}
                channelId={selectedId}
                onOpenThread={openThread}
                onToggleMembers={() => setMembersOpen((m) => !m)}
                membersOpen={membersOpen && !threadId}
                onPressUser={setProfile}
                onSelectChannel={(id) => {
                  const c = data.channels.find((x) => x.id === id);
                  if (c) selectChannel(c);
                }}
              />
            ) : (
              <EmptyState icon="chatbox-ellipses-outline" title="No channels you can see" text="Ask an admin for access, or create a channel." />
            )}
          </View>
          {threadId ? (
            <View style={[styles.side, { width: isXL ? 420 : 360 }]}>
              <TextChannelView spaceId={activeSpaceId} channelId={threadId} onBack={() => setThreadId(null)} compactHeader onOpenThread={setThreadId} onPressUser={setProfile} />
            </View>
          ) : membersOpen && data.channels.find((c) => c.id === selectedId)?.type !== 'voice' && data.channels.find((c) => c.id === selectedId)?.type !== 'stage' ? (
            <MemberList spaceId={activeSpaceId} onPressUser={setProfile} style={{ borderLeftWidth: 1, borderLeftColor: S.border }} />
          ) : null}
        </>
      ) : (
        <ChannelSidebar spaceId={activeSpaceId} onSelectChannel={selectChannel} onPressUser={setProfile} style={{ flex: 1, width: 'auto' as any }} />
      )}
      {activeSpaceId && <MemberSheet spaceId={activeSpaceId} userId={profile} onClose={() => setProfile(null)} />}
      <Toasts />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  root: { flex: 1, flexDirection: 'row', backgroundColor: S.bg0 },
  main: { flex: 1, minWidth: 0, backgroundColor: S.bg2 },
  side: { borderLeftWidth: 1, borderLeftColor: S.border, backgroundColor: S.bg2 },
}));
