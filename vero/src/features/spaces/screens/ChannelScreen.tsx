/**
 * Full-screen channel (phones, deep links). Member list slides in from the right.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSpacesStore } from '../stores/useSpacesStore';
import { useChannel, useSpace } from '../stores/selectors';
import { isThread } from '../models';
import { ChannelView } from '../components/ChannelView';
import { MemberList, MemberSheet } from '../components/MemberList';
import { EmptyState, Ico, Toasts, spacesStyles, useLayout, useS } from '../components/ui';

export function ChannelScreen() {
  const S = useS();
  const styles = useStyles();
  const { spaceId, channelId } = useLocalSearchParams<{ spaceId: string; channelId: string }>();
  const space = useSpace(spaceId);
  const channel = useChannel(spaceId, channelId);
  const ready = useSpacesStore((s) => s.ready);
  const setLastChannel = useSpacesStore((s) => s.setLastChannel);
  const openSpace = useSpacesStore((s) => s.openSpace);
  const [profile, setProfile] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const { isWide } = useLayout();

  useEffect(() => {
    if (spaceId && useSpacesStore.getState().activeSpaceId !== spaceId) openSpace(spaceId);
  }, [spaceId]);
  useEffect(() => {
    if (channel && !isThread(channel.type)) setLastChannel(channel.spaceId, channel.id);
  }, [channel?.id]);
  useEffect(() => {
    Animated.timing(anim, { toValue: drawer ? 1 : 0, duration: 220, useNativeDriver: true }).start();
  }, [drawer]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/spaces' as any));

  if (ready && (!space || !channel)) {
    return (
      <View style={styles.root}>
        <EmptyState icon="lock-closed-outline" title="Can’t open this channel" text="It doesn’t exist or you don’t have access." />
      </View>
    );
  }
  if (!space || !channel) return <View style={styles.root} />;

  return (
    <View style={styles.root}>
      <ChannelView
        spaceId={spaceId}
        channelId={channelId}
        onBack={back}
        onOpenThread={(id) => router.push(`/space/${spaceId}/${id}` as any)}
        onToggleMembers={() => setDrawer(true)}
        onPressUser={setProfile}
        onSelectChannel={(id) => router.push(`/space/${spaceId}/${id}` as any)}
      />
      {drawer && (
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: S.overlay }]} onPress={() => setDrawer(false)} accessibilityLabel="Close member list" />
      )}
      <Animated.View
        pointerEvents={drawer ? 'auto' : 'none'}
        style={[styles.drawer, { paddingTop: insets.top, width: isWide ? 300 : '82%', transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [420, 0] }) }] }]}
      >
        <MemberList spaceId={spaceId} onPressUser={(id) => { setDrawer(false); setProfile(id); }} style={{ flex: 1, width: '100%' }} />
      </Animated.View>
      <MemberSheet spaceId={spaceId} userId={profile} onClose={() => setProfile(null)} />
      <Toasts />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  root: { flex: 1, backgroundColor: S.bg2 },
  drawer: { position: 'absolute', right: 0, top: 0, bottom: 0, backgroundColor: S.bg1, borderLeftWidth: 1, borderLeftColor: S.border },
}));
