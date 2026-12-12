import React, { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useSpace, useSpaceData } from '../stores/selectors';
import type { ChannelMessage } from '../models';
import { Avatar, Backdrop, Field, Hoverable, Ico, IconBtn, spacesStyles, useS } from '../components/ui';
import { MessageContent, formatTime } from '../components/Message';

export function SearchScreen() {
  const S = useS();
  const styles = useStyles();
  const { spaceId } = useLocalSearchParams<{ spaceId: string }>();
  const insets = useSafeAreaInsets();
  const space = useSpace(spaceId);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const backend = useSpacesStore((s) => s.backend);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ChannelMessage[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!backend || !q.trim()) return setResults([]);
      backend.searchMessages(spaceId, q).then(setResults).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, backend, spaceId]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Backdrop intensity={0.9} />
      <View style={styles.top}>
        <IconBtn name="arrow-back" label="Back" onPress={() => router.back()} color={S.text} />
        <View style={{ flex: 1 }}>
          <Field value={q} onChangeText={setQ} placeholder={`Search ${space?.name ?? ''}  ·  try from:aria`} autoFocus autoCapitalize="none" />
        </View>
      </View>
      {space?.mode === 'private' && <Text style={styles.note}>🔒 Private Space — search runs on this device only.</Text>}
      <FlatList
        data={results}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 12, gap: 8, maxWidth: 820, width: '100%', alignSelf: 'center' }}
        ListEmptyComponent={q.trim() ? <Text style={styles.empty}>No results.</Text> : <Text style={styles.empty}>Search messages, or filter with from:username</Text>}
        renderItem={({ item }) => {
          const ch = data.channels.find((c) => c.id === item.channelId);
          const d = memberDisplay(item.authorId, data, users);
          return (
            <Hoverable onPress={() => router.replace(`/space/${spaceId}/${item.channelId}` as any)} style={styles.card} accessibilityLabel="Open message">
              <Text style={styles.channel}># {ch?.name ?? 'channel'}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Avatar id={item.authorId} name={d.name} size={32} url={users[item.authorId]?.avatarUrl} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.author, d.color ? { color: d.color } : null]}>{d.name} <Text style={styles.time}>{formatTime(item.createdAt, true)}</Text></Text>
                  <MessageContent content={item.content} spaceId={spaceId} />
                </View>
              </View>
            </Hoverable>
          );
        }}
      />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  root: { flex: 1, backgroundColor: S.bg2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 },
  note: { color: S.success, fontSize: 12.5, paddingHorizontal: 16 },
  empty: { color: S.text3, textAlign: 'center', marginTop: 30 },
  card: { padding: 14, borderRadius: 18, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, gap: 6 },
  channel: { color: S.text3, fontSize: 12, fontWeight: '800' },
  author: { color: S.text, fontWeight: '700', fontSize: 14.5 },
  time: { color: S.text3, fontSize: 11.5, fontWeight: '400' },
}));
