/**
 * GIF tab: trending + search with infinite scroll. Previews are animated
 * WebP/GIF thumbnails served through the gifs privacy proxy. With KLIPY,
 * sponsored slots appear as full-width rows between the GIF rows.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { friendlyError } from '../../../core/network/supabase';
import { useT, useTranslation } from '../../../shared/i18n';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { EmptyState, Pressy, SearchField, notify } from '../../../shared/ui';
import { adContext, GifAd, GifCategory, GifItem, GifKind, GifNotConfiguredError, GifProvider, gifService, PROVIDER_NAMES } from '../GifService';
import { GifAdSlot } from './GifAdSlot';
import { buildRows } from '../gifRows';

type Phase = 'checking' | 'ready' | 'not-configured' | 'unavailable';

export function GifPicker({
  isDemo,
  onSend,
  kind = 'gifs',
  columns = 2,
}: {
  isDemo: boolean;
  onSend: (gif: GifItem, query: string) => Promise<void>;
  /** 'stickers' = KLIPY stickers (transparent, 4 per row). */
  kind?: GifKind;
  columns?: number;
}) {
  const stickers = kind === 'stickers';
  const { c, type } = useTheme();
  const s = useStyles();
  const t = useT();
  const { i18n } = useTranslation();
  const [width, setWidth] = useState(0);
  const [ads, setAds] = useState<GifAd[]>([]);
  const [categories, setCategories] = useState<GifCategory[]>([]);
  const [phase, setPhase] = useState<Phase>(isDemo ? 'unavailable' : 'checking');
  const [provider, setProvider] = useState<GifProvider | null>(null);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<GifItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);
  const itemsRef = useRef<GifItem[]>([]);

  useEffect(() => {
    if (isDemo) return;
    gifService
      .status()
      .then((st) => {
        setProvider(st.provider);
        setPhase(st.configured && (!stickers || st.provider === 'klipy') ? 'ready' : 'not-configured');
        if (st.provider === 'klipy') void gifService.categories(kind).then(setCategories);
      })
      .catch(() => setPhase('unavailable'));
  }, [isDemo, kind, stickers]);

  const load = useCallback(async (q: string, pos: string | null) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const page = await gifService.fetchPage(q, pos, widthRef.current > 0 ? adContext(widthRef.current - 20, i18n.language) : undefined, kind);
      if (seq !== requestSeq.current) return;
      const prev = pos ? itemsRef.current : [];
      const seen = new Set(prev.map((p) => p.id));
      const merged = [...prev, ...page.items.filter((i) => !seen.has(i.id))];
      itemsRef.current = merged;
      setItems(merged);
      const placed = page.ads.map((a) => ({ ...a, index: a.index + prev.length }));
      setAds((old) => (pos ? [...old, ...placed] : placed));
      setNext(page.next);
      if (page.provider) setProvider(page.provider);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      if (e instanceof GifNotConfiguredError) setPhase('not-configured');
      else setError(friendlyError(e));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [i18n.language, kind]);
  const widthRef = useRef(0);
  widthRef.current = width;

  // Debounced search; empty query = trending.
  useEffect(() => {
    if (phase !== 'ready') return;
    if (width === 0) return; // wait for the first layout so ads can be sized to fit
    const timer = setTimeout(() => void load(query, null), query ? 350 : 0);
    return () => clearTimeout(timer);
  }, [query, phase, load, width === 0]);

  const rows = useMemo(() => buildRows(items, ads, columns), [items, ads, columns]);

  const send = async (gif: GifItem) => {
    if (sendingId) return;
    setSendingId(gif.id);
    try {
      await onSend(gif, query);
    } catch (e) {
      notify(t('gifs.notSent'), friendlyError(e));
    } finally {
      setSendingId(null);
    }
  };

  if (phase !== 'ready') {
    return phase === 'checking' ? (
      <ActivityIndicator color={c.accent} style={{ marginTop: 40 }} />
    ) : (
      <EmptyState
        icon="image"
        title={
          stickers
            ? t('gifs.stickersUnavailable', { defaultValue: 'Sticker search unavailable' })
            : phase === 'not-configured'
              ? t('gifs.notConfigured')
              : t('gifs.unavailable')
        }
        body={phase === 'not-configured' ? t('gifs.notConfiguredBody') : isDemo ? t('gifs.demo') : t('gifs.offline')}
      />
    );
  }

  const providerName = PROVIDER_NAMES[provider ?? 'klipy'];

  const renderGif = (item: GifItem, index: number) => (
    <Animated.View key={item.id} entering={FadeIn.delay(Math.min(index, 10) * 30)} style={s.cell}>
      <Pressy onPress={() => send(item)} scaleTo={0.95} accessibilityLabel={item.title || 'GIF'}>
        <Image
          source={{ uri: item.previewUri }}
          style={stickers ? s.sticker : [s.preview, { aspectRatio: Math.max(0.5, Math.min(2, item.width / item.height)) }]}
          contentFit={stickers ? 'contain' : 'cover'}
          autoplay
          recyclingKey={item.id}
        />
        {sendingId === item.id ? (
          <View style={s.sending}>
            <ActivityIndicator color="#EDE7D9" />
          </View>
        ) : null}
      </Pressy>
    </Animated.View>
  );

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder={stickers ? t('gifs.searchStickers', { provider: providerName, defaultValue: 'Search {{provider}} stickers' }) : t('gifs.search', { provider: providerName })}
        onClear={() => setQuery('')}
        style={{ marginHorizontal: 10, marginTop: 8, marginBottom: 4 }}
      />
      {categories.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chips} contentContainerStyle={s.chipsContent} keyboardShouldPersistTaps="handled">
          {categories.map((cat) => {
            const on = query.trim().toLowerCase() === cat.query.toLowerCase();
            return (
              <Pressy key={cat.query} onPress={() => setQuery(on ? '' : cat.query)} scaleTo={0.94} style={[s.chip, on && s.chipOn]} accessibilityState={{ selected: on }}>
                <Image source={{ uri: cat.previewUri }} style={s.chipImg} contentFit="cover" autoplay={false} />
                <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1}>
                  {cat.name}
                </Text>
              </Pressy>
            );
          })}
        </ScrollView>
      ) : null}
      {error ? <Text style={[type.caption, { color: c.danger, marginHorizontal: 14 }]}>{error}</Text> : null}
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        contentContainerStyle={s.grid}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (next && !loading) void load(query, next);
        }}
        renderItem={({ item: row, index }) =>
          row.kind === 'ad' ? (
            <GifAdSlot ad={row.ad} maxWidth={width - 20} />
          ) : (
            <View style={s.row}>
              {row.gifs.map((g) => renderGif(g, index * columns))}
              {Array.from({ length: columns - row.gifs.length }, (_, i) => (
                <View key={`pad${i}`} style={s.cell} />
              ))}
            </View>
          )
        }
        ListEmptyComponent={loading ? null : <Text style={s.empty}>{query ? t('gifs.none') : t('gifs.noTrending')}</Text>}
        ListFooterComponent={loading ? <ActivityIndicator color={c.accent} style={{ margin: 12 }} /> : null}
      />
      <Text style={s.attribution}>{t('gifs.attribution', { provider: providerName })}</Text>
    </View>
  );
}

const useStyles = makeStyles((c, t, f) => ({
  grid: { paddingHorizontal: 6 },
  row: { flexDirection: 'row' },
  cell: { flex: 1, padding: 4 },
  preview: { width: '100%', borderRadius: 14, backgroundColor: c.raised },
  sticker: { width: '100%', aspectRatio: 1 },
  chips: { flexGrow: 0 },
  chipsContent: { paddingHorizontal: 10, gap: 6, paddingVertical: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 12, paddingLeft: 3, height: 32, borderRadius: 16, backgroundColor: c.raised, borderWidth: 1, borderColor: c.line },
  chipOn: { backgroundColor: c.accentTint, borderColor: c.accentLine },
  chipImg: { width: 26, height: 26, borderRadius: 13 },
  chipText: { fontFamily: f.medium, fontSize: 12.5, color: c.muted, textTransform: 'capitalize' },
  chipTextOn: { color: c.accentText },
  sending: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 14, backgroundColor: 'rgba(12,14,13,0.55)', alignItems: 'center', justifyContent: 'center' },
  empty: { fontFamily: f.body, color: c.faint, textAlign: 'center', padding: 20 },
  attribution: { fontFamily: f.mono, color: c.faint, fontSize: 10, textAlign: 'center', paddingVertical: 6, letterSpacing: 0.4 },
}));
