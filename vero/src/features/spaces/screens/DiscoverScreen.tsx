/**
 * Join with an invite link/code + browse discoverable community Spaces.
 */
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WEB_HOST } from '../utils/links';
import { useSpacesStore } from '../stores/useSpacesStore';
import type { InvitePreview } from '../backend/SpacesBackend';
import { Backdrop, Button, Field, Ico, IconBtn, Pill, SpaceIcon, Toasts, glass, spacesStyles, useS } from '../components/ui';

type Disc = InvitePreview['space'] & { memberCount: number; onlineCount: number };

export function DiscoverScreen() {
  const S = useS();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ code?: string }>();
  const backend = useSpacesStore((s) => s.backend);
  const run = useSpacesStore((s) => s.run);
  const openSpace = useSpacesStore((s) => s.openSpace);
  const [code, setCode] = useState(params.code ?? '');
  const [preview, setPreview] = useState<InvitePreview | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [list, setList] = useState<Disc[]>([]);

  useEffect(() => {
    backend?.listDiscoverable(query).then(setList).catch(() => setList([]));
  }, [backend, query]);
  useEffect(() => {
    if (params.code) lookup(params.code);
  }, [params.code, backend]);

  const lookup = async (c = code) => {
    if (!backend || !c.trim()) return;
    setPreview(await backend.previewInvite(c).catch(() => null));
  };
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/spaces' as any));
  const enter = async (id: string) => {
    await openSpace(id);
    router.replace('/(tabs)/spaces' as any);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Backdrop intensity={1.3} />
      <View style={styles.top}>
        <Text style={styles.title}>Join or Discover</Text>
        <IconBtn name="close" label="Close" onPress={close} color={S.text} />
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.h2}>Join with an invite</Text>
          <Text style={styles.sub}>Invites look like {WEB_HOST}/s/hTKzmak or hTKzmak</Text>
          <Field value={code} onChangeText={(t) => { setCode(t); setPreview(undefined); }} placeholder={`${WEB_HOST}/s/hTKzmak`} autoCapitalize="none" onSubmitEditing={() => lookup()} />
          {preview === null && <Text style={{ color: S.danger, fontSize: 13 }}>That invite is invalid or has expired.</Text>}
          {preview ? (
            <View style={styles.previewRow}>
              <SpaceIcon name={preview.space.name} url={preview.space.iconUrl} accent={preview.space.accent} size={56} active />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.h2}>{preview.space.name}</Text>
                <Text style={styles.sub}><Text style={{ color: S.success }}>●</Text> {preview.onlineCount} online · {preview.memberCount} members</Text>
                <Pill text={preview.space.mode === 'private' ? 'End-to-end encrypted' : 'Community'} icon={preview.space.mode === 'private' ? 'lock-closed' : 'globe-outline'} color={preview.space.mode === 'private' ? S.success : S.accentLight} />
              </View>
              {preview.alreadyMember ? (
                <Button title="Open" small onPress={() => enter(preview.space.id)} />
              ) : (
                <Button title="Accept" small kind="success" onPress={async () => { const s = await run((b) => b.acceptInvite(preview.code), `Welcome to ${preview.space.name}!`); if (s) { await useSpacesStore.getState().applyDefaultNotify(s.id); enter(s.id); } }} />
              )}
            </View>
          ) : (
            <Button title="Look up invite" kind="secondary" onPress={() => lookup()} disabled={!code.trim()} />
          )}
        </View>

        <Text style={styles.h1}>Discover communities</Text>
        <Field value={query} onChangeText={setQuery} placeholder="Explore communities" />
        {list.length === 0 && <Text style={styles.sub}>No public communities found.</Text>}
        <View style={styles.grid}>
          {list.map((s) => (
            <View key={s.id} style={styles.disc}>
              <View style={[styles.discBanner, { backgroundColor: s.accent }]} />
              <View style={styles.discIcon}><SpaceIcon name={s.name} url={s.iconUrl} accent={s.accent} size={52} active /></View>
              <Text style={styles.h2}>{s.name}</Text>
              <Text style={styles.sub} numberOfLines={2}>{s.description || 'A Vero community.'}</Text>
              <Text style={styles.sub}><Text style={{ color: S.success }}>●</Text> {s.onlineCount} online  ·  <Ico name="people" size={12} /> {s.memberCount}</Text>
              <Button title="Join" small onPress={async () => { const r = await run((b) => b.joinDiscoverable(s.id), `Joined ${s.name}`); if (r) enter(r.id); }} style={{ marginTop: 6 }} />
            </View>
          ))}
        </View>
      </ScrollView>
      <Toasts />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  root: { flex: 1, backgroundColor: S.bg2 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, height: 54 },
  title: { color: S.text, fontSize: 18, fontWeight: '800', letterSpacing: 0.3 },
  body: { padding: 16, gap: 14, maxWidth: 900, width: '100%', alignSelf: 'center', paddingBottom: 40 },
  card: { padding: 18, borderRadius: 20, backgroundColor: S.card, borderWidth: 1, borderColor: S.activeBorder, gap: 10, ...(glass.lift as any) },
  h1: { color: S.text, fontSize: 22, fontWeight: '800', marginTop: 10 },
  h2: { color: S.text, fontSize: 16, fontWeight: '800' },
  sub: { color: S.text2, fontSize: 13, lineHeight: 18 },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: S.card2, borderWidth: 1, borderColor: S.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  disc: { flexGrow: 1, flexBasis: 260, maxWidth: 420, borderRadius: 20, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, overflow: 'hidden', padding: 16, paddingTop: 56, gap: 4, ...(glass.lift as any) },
  discBanner: { position: 'absolute', left: 0, right: 0, top: 0, height: 58, opacity: 0.55 },
  discIcon: { position: 'absolute', left: 14, top: 26, borderRadius: 22, borderWidth: 4, borderColor: S.card },
}));
