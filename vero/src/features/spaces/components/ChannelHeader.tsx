import React, { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Channel } from '../models';
import { isThread } from '../models';
import { useSpace, useSpaceData } from '../stores/selectors';
import { ChannelIcon, Hoverable, Ico, IconBtn, StatusPill, spacesStyles, useLayout, useS } from './ui';
import { router } from 'expo-router';

export function ChannelHeader({ spaceId, channel, onBack, right, compact }: { spaceId: string; channel: Channel; onBack?: () => void; right?: ReactNode; compact?: boolean }) {
  const { isWide } = useLayout();
  const S = useS();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const space = useSpace(spaceId);
  const data = useSpaceData(spaceId);
  const parent = isThread(channel.type) ? data.channels.find((c) => c.id === channel.parentId) : undefined;
  return (
    <View style={[styles.header, { paddingTop: onBack && Platform.OS !== 'web' ? insets.top : 0 }]}>
      <View style={styles.inner}>
        {onBack && <IconBtn name={compact ? 'close' : 'arrow-back'} label="Back" onPress={onBack} color={S.text} />}
        <View style={styles.iconWrap}>
          <ChannelIcon type={channel.type} color={S.accentLight} size={18} />
          {space?.mode === 'private' ? <View style={styles.lockDot}><Ico name="lock-closed" size={8} color={S.onDanger} /></View> : null}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {parent && <Text numberOfLines={1} style={styles.parent}>{parent.name} ›</Text>}
            <Text numberOfLines={1} style={styles.name}>{channel.name}</Text>
          </View>
          {!compact ? (
            channel.topic ? <Text numberOfLines={1} style={styles.topic}>{channel.topic}</Text> : space?.mode === 'private' ? <StatusPill text="E2EE ACTIVE" /> : null
          ) : null}
        </View>
        <View style={styles.right}>
          {isWide && !compact ? (
            <Hoverable onPress={() => router.push(`/space/${spaceId}/search` as any)} style={styles.search} hoverStyle={{ borderColor: S.borderLight }} accessibilityLabel="Search messages">
              <Text style={styles.searchText} numberOfLines={1}>Search</Text>
              <Ico name="search" size={14} color={S.text3} />
            </Hoverable>
          ) : null}
          {right}
        </View>
      </View>
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  header: { backgroundColor: S.header, borderBottomWidth: 1, borderBottomColor: S.border, zIndex: 2, ...(Platform.OS === 'web' ? ({ boxShadow: '0 8px 24px rgba(0,0,0,0.35)' } as any) : {}) },
  inner: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  iconWrap: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: S.active, borderWidth: 1, borderColor: S.activeBorder },
  lockDot: { position: 'absolute', right: -3, bottom: -3, width: 15, height: 15, borderRadius: 8, backgroundColor: S.success, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: S.header },
  name: { color: S.text, fontSize: 16, fontWeight: '800', flexShrink: 1, letterSpacing: 0.2 },
  parent: { color: S.text3, fontSize: 14, fontWeight: '600', maxWidth: 140 },
  topic: { color: S.text3, fontSize: 12, marginTop: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, width: 180, paddingHorizontal: 11, marginRight: 4, borderRadius: 10, backgroundColor: S.bg2, borderWidth: 1, borderColor: S.border },
  searchText: { flex: 1, color: S.text3, fontSize: 13 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 6 },
}));
