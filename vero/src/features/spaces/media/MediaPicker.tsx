/**
 * GIFs / Stickers / Emoji picker for the Spaces composer.
 * Desktop: a popover anchored above the composer (like a desktop chat app). Phone: a bottom sheet.
 * GIFs + stickers come from KLIPY through Vero's `gifs` privacy proxy; emoji are plain text.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, NativeScrollEvent, NativeSyntheticEvent, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { gifService, GifNotConfiguredError, type GifCategory, type GifItem } from '../../gifs/GifService';
import { STICKER_PACKS } from '../../stickers/packs';
import { BUNDLED_STICKER_ASSETS } from '../../stickers/bundledAssets';
import { EMOJI_GROUPS } from '../../stickers/emojiData';
import { Hoverable, Ico, glass, spacesStyles, useS } from '../components/ui';
import { useSpacesPrefs } from '../stores/useSpacesPrefs';
import { LoopVideo } from './SpaceMediaView';
import { EmojiIcon, GifIcon, StickerIcon } from './MediaIcons';
import { mediaToken, originalUrl, rememberSigned, useSignedMedia, type SpaceMedia } from './spaceMedia';
import { useMediaShelf } from './useMediaShelf';

export type PickerTab = 'gifs' | 'stickers' | 'emoji';
export interface Anchor { x: number; y: number; w: number; h: number }
type GifView = 'home' | 'trending' | 'favorites' | 'recent' | 'search';

const TABS: Array<{ key: PickerTab; label: string }> = [
  { key: 'gifs', label: 'GIFs' },
  { key: 'stickers', label: 'Stickers' },
  { key: 'emoji', label: 'Emoji' },
];

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

const toMedia = (item: GifItem, kind: 'gif' | 'sticker'): SpaceMedia | null => {
  const url = originalUrl(item.sendUri);
  if (!url) return null;
  rememberSigned(url, item.sendUri);
  return { kind, url, width: item.sendWidth || item.width, height: item.sendHeight || item.height };
};

export function MediaPicker({
  visible, tab, onTab, onClose, anchor, onSend, onEmoji,
}: {
  visible: boolean;
  tab: PickerTab;
  onTab: (t: PickerTab) => void;
  onClose: () => void;
  anchor: Anchor | null;
  onSend: (m: SpaceMedia) => void;
  onEmoji: (emoji: string, keepOpen: boolean) => void;
}) {
  const S = useS();
  const styles = useStyles();
  const win = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = win.width >= 700;
  const [q, setQ] = useState('');
  const [gifView, setGifView] = useState<GifView>('home');
  const searchRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!visible) return;
    setQ('');
    setGifView('home');
  }, [visible, tab]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [visible, onClose]);

  // panel geometry
  const panelW = wide ? Math.min(480, win.width - 24) : win.width;
  const panelH = wide
    ? Math.max(320, Math.min(500, (anchor?.y ?? win.height) - 72))
    : Math.round(Math.min(win.height * 0.66, 560)) + insets.bottom;
  const pos = wide
    ? {
        position: 'absolute' as const,
        width: panelW,
        height: panelH,
        bottom: anchor ? Math.max(8, win.height - anchor.y + 8) : 96,
        right: anchor ? Math.max(12, win.width - (anchor.x + anchor.w)) : 16,
      }
    : { position: 'absolute' as const, left: 0, right: 0, bottom: 0, height: panelH };

  const onChangeQ = (v: string) => {
    setQ(v);
    if (tab === 'gifs') setGifView(v.trim() ? 'search' : 'home');
  };

  const back = tab === 'gifs' && gifView !== 'home';
  const placeholder = tab === 'gifs' ? 'Search KLIPY' : tab === 'stickers' ? 'Search stickers' : 'Find the perfect emoji';
  const innerW = panelW - 24;

  return (
    <Modal visible={visible} transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={[{ flex: 1 }, !wide && { backgroundColor: S.overlay }]} onPress={onClose} accessibilityLabel="Close picker" accessibilityRole="button" />
        <View style={[styles.panel, pos, !wide && styles.sheet, !wide && { paddingBottom: insets.bottom }]}>
          {!wide && <View style={styles.grabber} />}
          <View style={styles.tabs}>
            {TABS.map((t) => {
              const on = t.key === tab;
              const Icon = t.key === 'gifs' ? GifIcon : t.key === 'stickers' ? StickerIcon : EmojiIcon;
              return (
                <Hoverable key={t.key} onPress={() => onTab(t.key)} style={[styles.tab, on && styles.tabOn]} accessibilityLabel={t.label}>
                  {!wide && <Icon size={17} color={on ? S.text : S.text3} />}
                  <Text style={[styles.tabText, on && styles.tabTextOn]}>{t.label}</Text>
                </Hoverable>
              );
            })}
            <View style={{ flex: 1 }} />
            {!wide && (
              <Hoverable onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close">
                <Ico name="close" size={20} color={S.text2} />
              </Hoverable>
            )}
          </View>
          <View style={styles.searchRow}>
            {back && (
              <Hoverable onPress={() => { setQ(''); setGifView('home'); }} style={styles.backBtn} accessibilityLabel="Back">
                <Ico name="arrow-back" size={18} color={S.text2} />
              </Hoverable>
            )}
            <View style={styles.search}>
              <Ico name="search" size={16} color={S.text3} />
              <TextInput
                ref={searchRef}
                value={q}
                onChangeText={onChangeQ}
                placeholder={back && gifView !== 'search' ? (gifView === 'trending' ? 'Trending GIFs' : gifView === 'favorites' ? 'Favorites' : 'Recent') : placeholder}
                placeholderTextColor={S.text3}
                style={styles.searchInput}
                autoFocus={Platform.OS === 'web' && wide}
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel={placeholder}
              />
              {q ? (
                <Hoverable onPress={() => onChangeQ('')} style={styles.clear} accessibilityLabel="Clear search">
                  <Ico name="close-circle" size={16} color={S.text3} />
                </Hoverable>
              ) : null}
            </View>
          </View>
          <View style={{ flex: 1 }}>
            {tab === 'gifs' && <GifTab q={q} view={gifView} setView={(v, query) => { setGifView(v); if (query !== undefined) setQ(query); }} width={innerW} onSend={onSend} />}
            {tab === 'stickers' && <StickerTab q={q} width={innerW} onSend={onSend} />}
            {tab === 'emoji' && <EmojiTab q={q} width={innerW} onPick={onEmoji} />}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── results (shared by GIFs + KLIPY stickers) ──────────────────────────────────

function useKlipyResults(kind: 'gifs' | 'stickers', query: string, enabled: boolean) {
  const [items, setItems] = useState<GifItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const id = ++reqId.current;
    setItems([]);
    setNext(null);
    setError(null);
    setLoading(true);
    gifService
      .fetchPage(query, null, undefined, kind)
      .then((p) => {
        if (id !== reqId.current) return;
        setItems(p.items);
        setNext(p.next);
      })
      .catch((e) => id === reqId.current && setError(e instanceof GifNotConfiguredError ? 'GIFs aren’t set up on this server yet.' : e?.message ?? 'Something went wrong'))
      .finally(() => id === reqId.current && setLoading(false));
  }, [kind, query, enabled]);

  const loadMore = useCallback(() => {
    if (!next || loading) return;
    const id = reqId.current;
    setLoading(true);
    gifService
      .fetchPage(query, next, undefined, kind)
      .then((p) => {
        if (id !== reqId.current) return;
        setItems((x) => {
          const seen = new Set(x.map((i) => i.id));
          return [...x, ...p.items.filter((i) => !seen.has(i.id))];
        });
        setNext(p.next);
      })
      .catch(() => undefined)
      .finally(() => id === reqId.current && setLoading(false));
  }, [next, loading, query, kind]);

  return { items, loading, error, loadMore, hasMore: !!next };
}

const nearEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
  const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
  return contentOffset.y + layoutMeasurement.height > contentSize.height - 500;
};

function Masonry<T>({ items, width, cols, gap = 8, aspect, render }: { items: T[]; width: number; cols: number; gap?: number; aspect: (t: T) => number; render: (t: T, w: number, h: number) => React.ReactNode }) {
  const colW = Math.floor((width - gap * (cols - 1)) / cols);
  const columns: Array<{ h: number; nodes: React.ReactNode[] }> = Array.from({ length: cols }, () => ({ h: 0, nodes: [] }));
  items.forEach((it) => {
    const h = Math.max(60, Math.min(colW * 2, Math.round(colW * aspect(it))));
    const c = columns.reduce((a, b) => (b.h < a.h ? b : a));
    c.nodes.push(render(it, colW, h));
    c.h += h + gap;
  });
  return (
    <View style={{ flexDirection: 'row', gap }}>
      {columns.map((c, i) => (
        <View key={i} style={{ width: colW, gap }}>
          {c.nodes}
        </View>
      ))}
    </View>
  );
}

function FavStar({ media }: { media: SpaceMedia }) {
  const S = useS();
  const styles = useStyles();
  const tok = mediaToken(media);
  const fav = useMediaShelf((s) => s.favorites.some((f) => mediaToken(f) === tok));
  return (
    <Hoverable onPress={() => useMediaShelf.getState().toggleFavorite(media)} style={[styles.star, fav && styles.starOn]} accessibilityLabel={fav ? 'Remove from favorites' : 'Add to favorites'}>
      <Ico name={fav ? 'star' : 'star-outline'} size={15} color={fav ? '#FFD45C' : '#fff'} />
    </Hoverable>
  );
}

function ResultTile({ item, kind, w, h, onSend }: { item: GifItem; kind: 'gif' | 'sticker'; w: number; h: number; onSend: (m: SpaceMedia) => void }) {
  const styles = useStyles();
  const [hover, setHover] = useState(false);
  const media = useMemo(() => {
    const url = originalUrl(item.sendUri);
    return url ? ({ kind, url, width: item.sendWidth || item.width, height: item.sendHeight || item.height } as SpaceMedia) : null;
  }, [item, kind]);
  const send = () => {
    const m = toMedia(item, kind);
    if (m) onSend(m);
  };
  return (
    <View
      style={[styles.tile, { width: w, height: h }, kind === 'sticker' && styles.stickerTile]}
      {...(Platform.OS === 'web' ? ({ onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) } as any) : {})}
    >
      <Pressable
        onPress={send}
        onLongPress={() => media && useMediaShelf.getState().toggleFavorite(media)}
        accessibilityRole="button"
        accessibilityLabel={item.title || (kind === 'gif' ? 'GIF' : 'Sticker')}
        style={({ pressed }) => [{ width: w, height: h }, pressed && { opacity: 0.75 }]}
      >
        <Image source={{ uri: item.previewUri }} style={{ width: w, height: h }} contentFit={kind === 'sticker' ? 'contain' : 'cover'} transition={100} recyclingKey={item.id} />
        {hover && kind === 'gif' && <View style={styles.tileHover} pointerEvents="none" />}
      </Pressable>
      {media && hover ? <FavStar media={media} /> : null}
    </View>
  );
}

function ShelfTile({ media, w, h, onSend }: { media: SpaceMedia; w: number; h: number; onSend: (m: SpaceMedia) => void }) {
  const styles = useStyles();
  const [hover, setHover] = useState(false);
  const uri = useSignedMedia(media.kind === 'vero-sticker' ? null : media.url);
  const sticker = media.kind !== 'gif';
  let body: React.ReactNode = <View style={{ width: w, height: h }} />;
  if (media.kind === 'vero-sticker') {
    const src = BUNDLED_STICKER_ASSETS[`${media.pack}/${media.id}`];
    if (src) body = <Image source={src} style={{ width: w, height: h }} contentFit="contain" />;
  } else if (uri) {
    body = /\.mp4(\?|$)/i.test(media.url)
      ? <LoopVideo uri={uri} width={w} height={h} paused={false} />
      : <Image source={{ uri }} style={{ width: w, height: h }} contentFit={sticker ? 'contain' : 'cover'} />;
  }
  return (
    <View style={[styles.tile, { width: w, height: h }, sticker && styles.stickerTile]} {...(Platform.OS === 'web' ? ({ onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) } as any) : {})}>
      <Pressable onPress={() => onSend(media)} onLongPress={() => useMediaShelf.getState().toggleFavorite(media)} accessibilityRole="button" accessibilityLabel={media.kind === 'gif' ? 'GIF' : 'Sticker'} style={{ width: w, height: h }}>
        {body}
      </Pressable>
      {hover && <FavStar media={media} />}
    </View>
  );
}

function Status({ loading, error, empty, emptyText }: { loading: boolean; error: string | null; empty: boolean; emptyText: string }) {
  const S = useS();
  const styles = useStyles();
  if (error) {
    return (
      <View style={styles.center}>
        <Ico name="cloud-offline-outline" size={28} color={S.text3} />
        <Text style={styles.centerText}>{error}</Text>
      </View>
    );
  }
  if (loading) return <ActivityIndicator color={S.accent} style={{ marginVertical: 22 }} />;
  if (empty) {
    return (
      <View style={styles.center}>
        <Ico name="search" size={26} color={S.text3} />
        <Text style={styles.centerText}>{emptyText}</Text>
      </View>
    );
  }
  return null;
}

function Attribution() {
  const styles = useStyles();
  return <Text style={styles.attribution}>Powered by KLIPY</Text>;
}

// ── GIFs ─────────────────────────────────────────────────────────────────────

function GifTab({ q, view, setView, width, onSend }: { q: string; view: GifView; setView: (v: GifView, q?: string) => void; width: number; onSend: (m: SpaceMedia) => void }) {
  const S = useS();
  const styles = useStyles();
  const dq = useDebounced(q.trim(), 320);
  const favorites = useMediaShelf((s) => s.favorites.filter((f) => f.kind === 'gif'));
  const recents = useMediaShelf((s) => s.recentMedia.filter((f) => f.kind === 'gif'));
  const [cats, setCats] = useState<GifCategory[]>([]);
  const fetching = view === 'trending' || (view === 'search' && !!dq);
  const res = useKlipyResults('gifs', view === 'trending' ? '' : dq, fetching);

  useEffect(() => {
    let alive = true;
    gifService.categories('gifs').then((c) => alive && setCats(c)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const cols = 2;
  const tileW = Math.floor((width - 8) / 2);

  if (view === 'home') {
    const firstFav = favorites[0];
    const tiles: Array<{ key: string; label: string; icon?: string; bg?: React.ReactNode; onPress: () => void; accent?: boolean }> = [
      {
        key: 'fav', label: 'Favorites', icon: 'star', accent: true, onPress: () => setView('favorites'),
        bg: firstFav ? <ShelfBg media={firstFav} w={tileW} /> : undefined,
      },
      { key: 'trend', label: 'Trending GIFs', icon: 'trending-up', onPress: () => setView('trending'), bg: cats[0] ? <Image source={{ uri: cats[0].previewUri }} style={styles.catImg} contentFit="cover" /> : undefined },
    ];
    if (recents.length) tiles.push({ key: 'recent', label: 'Recent', icon: 'time-outline', onPress: () => setView('recent'), bg: <ShelfBg media={recents[0]} w={tileW} /> });
    cats.forEach((c) => tiles.push({ key: 'c-' + c.query, label: c.name, onPress: () => setView('search', c.query), bg: <Image source={{ uri: c.previewUri }} style={styles.catImg} contentFit="cover" /> }));
    return (
      <ScrollView contentContainerStyle={styles.scrollPad} keyboardShouldPersistTaps="handled">
        <View style={styles.catGrid}>
          {tiles.map((t) => (
            <Hoverable key={t.key} onPress={t.onPress} style={[styles.catTile, { width: tileW }, t.accent && !t.bg && { backgroundColor: S.active }]} hoverStyle={styles.catTileHover} accessibilityLabel={t.label}>
              {t.bg}
              <View style={[styles.catShade, t.accent && { backgroundColor: 'rgba(0,0,0,0.35)' }]} />
              <View style={styles.catLabelRow}>
                {t.icon ? <Ico name={t.icon} size={17} color="#fff" /> : null}
                <Text style={styles.catLabel} numberOfLines={1}>{t.label}</Text>
              </View>
            </Hoverable>
          ))}
        </View>
        {cats.length === 0 && <ActivityIndicator color={S.accent} style={{ marginTop: 12 }} />}
        <Attribution />
      </ScrollView>
    );
  }

  if (view === 'favorites' || view === 'recent') {
    const list = view === 'favorites' ? favorites : recents;
    return (
      <ScrollView contentContainerStyle={styles.scrollPad} keyboardShouldPersistTaps="handled">
        {list.length === 0 ? (
          <View style={styles.center}>
            <Ico name={view === 'favorites' ? 'star-outline' : 'time-outline'} size={28} color={S.text3} />
            <Text style={styles.centerText}>
              {view === 'favorites' ? (Platform.OS === 'web' ? 'Hover a GIF and tap the star to save it here.' : 'Long-press a GIF to save it here.') : 'GIFs you send show up here.'}
            </Text>
          </View>
        ) : (
          <Masonry items={list} width={width} cols={cols} aspect={(m) => (m.kind === 'vero-sticker' ? 1 : m.height / (m.width || 1))} render={(m, w, h) => <ShelfTile key={'url' in m ? m.url : ''} media={m} w={w} h={h} onSend={onSend} />} />
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.scrollPad} keyboardShouldPersistTaps="handled" onScroll={(e) => nearEnd(e) && res.loadMore()} scrollEventThrottle={120}>
      {res.items.length > 0 && (
        <Masonry items={res.items} width={width} cols={cols} aspect={(i) => i.height / (i.width || 1)} render={(i, w, h) => <ResultTile key={i.id} item={i} kind="gif" w={w} h={h} onSend={onSend} />} />
      )}
      <Status loading={res.loading} error={res.error} empty={!res.loading && !res.items.length && !!(dq || view === 'trending')} emptyText={`No GIFs for “${dq}”`} />
      {res.items.length > 0 && <Attribution />}
    </ScrollView>
  );
}

function ShelfBg({ media, w }: { media: SpaceMedia; w: number }) {
  const styles = useStyles();
  const uri = useSignedMedia(media.kind === 'vero-sticker' ? null : media.url);
  if (!uri || media.kind === 'vero-sticker') return null;
  if (/\.mp4(\?|$)/i.test(media.url)) return <View style={styles.catImg}><LoopVideo uri={uri} width={w} height={110} paused={false} /></View>;
  return <Image source={{ uri }} style={styles.catImg} contentFit="cover" />;
}

// ── Stickers ─────────────────────────────────────────────────────────────────

function StickerTab({ q, width, onSend }: { q: string; width: number; onSend: (m: SpaceMedia) => void }) {
  const styles = useStyles();
  const dq = useDebounced(q.trim(), 320);
  const res = useKlipyResults('stickers', dq, true);
  const favorites = useMediaShelf((s) => s.favorites.filter((f) => f.kind !== 'gif'));
  const recents = useMediaShelf((s) => s.recentMedia.filter((f) => f.kind !== 'gif'));
  const per = width >= 420 ? 5 : 4;
  const cell = Math.floor((width - 6 * (per - 1)) / per);
  const ql = dq.toLowerCase();
  const packs = STICKER_PACKS.map((p) => ({
    ...p,
    stickers: p.stickers.filter((s) => BUNDLED_STICKER_ASSETS[`${p.id}/${s.id}`] && (!ql || s.id.includes(ql) || p.title.toLowerCase().includes(ql) || s.emoji === dq)),
  })).filter((p) => p.stickers.length);

  const shelfRow = (title: string, list: SpaceMedia[]) =>
    list.length ? (
      <View style={{ gap: 8 }}>
        <Text style={styles.section}>{title}</Text>
        <View style={styles.cellGrid}>
          {list.slice(0, per * 2).map((m, i) => <ShelfTile key={title + i} media={m} w={cell} h={cell} onSend={onSend} />)}
        </View>
      </View>
    ) : null;

  return (
    <ScrollView contentContainerStyle={[styles.scrollPad, { gap: 14 }]} keyboardShouldPersistTaps="handled" onScroll={(e) => nearEnd(e) && res.loadMore()} scrollEventThrottle={120}>
      {!dq && shelfRow('FAVORITES', favorites)}
      {!dq && shelfRow('RECENT', recents)}
      {packs.map((p) => (
        <View key={p.id} style={{ gap: 8 }}>
          <Text style={styles.section}>{p.title.toUpperCase()} · VERO</Text>
          <View style={styles.cellGrid}>
            {p.stickers.map((s) => {
              const media: SpaceMedia = { kind: 'vero-sticker', pack: p.id, id: s.id };
              return (
                <Hoverable key={s.id} onPress={() => onSend(media)} onLongPress={() => useMediaShelf.getState().toggleFavorite(media)} style={[styles.cell, { width: cell, height: cell }]} accessibilityLabel={s.id.replace(/-/g, ' ')}>
                  <Image source={BUNDLED_STICKER_ASSETS[`${p.id}/${s.id}`]} style={{ width: cell - 10, height: cell - 10 }} contentFit="contain" />
                </Hoverable>
              );
            })}
          </View>
        </View>
      ))}
      <View style={{ gap: 8 }}>
        <Text style={styles.section}>{dq ? `KLIPY · “${dq}”` : 'TRENDING ON KLIPY'}</Text>
        <View style={styles.cellGrid}>
          {res.items.map((i) => <ResultTile key={i.id} item={i} kind="sticker" w={cell} h={cell} onSend={onSend} />)}
        </View>
        <Status loading={res.loading} error={res.error} empty={!res.loading && !res.items.length && !packs.length} emptyText={`No stickers for “${dq}”`} />
      </View>
      {res.items.length > 0 && <Attribution />}
    </ScrollView>
  );
}

// ── Emoji ────────────────────────────────────────────────────────────────────

function EmojiTab({ q, width, onPick }: { q: string; width: number; onPick: (e: string, keepOpen: boolean) => void }) {
  const S = useS();
  const styles = useStyles();
  const recent = useMediaShelf((s) => s.recentEmoji);
  const hoverRef = useRef<((e: [string, string]) => void) | null>(null);
  const [renderAll, setRenderAll] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const offsets = useRef<Record<string, number>>({});
  const ql = q.trim().toLowerCase();
  const cell = 40;
  const per = Math.max(6, Math.floor(width / cell));
  const gridW = per * cell;
  const reduceMotion = useSpacesPrefs((p) => p.reduceMotion);

  useEffect(() => {
    const t = setTimeout(() => setRenderAll(true), 60);
    return () => clearTimeout(t);
  }, []);

  const results = useMemo(() => {
    if (!ql) return null;
    const out: [string, string][] = [];
    for (const g of EMOJI_GROUPS) for (const e of g.emojis) if (e[1].includes(ql)) out.push(e);
    return out.slice(0, 240);
  }, [ql]);

  const pick = (e: string, ev: any) => {
    useMediaShelf.getState().addRecentEmoji(e);
    onPick(e, !!ev?.nativeEvent?.shiftKey);
  };

  const pickRef = useRef(pick);
  pickRef.current = pick;
  const cellProps = useMemo(
    () => ({ onPick: (e: string, ev: any) => pickRef.current(e, ev), onHover: (e: [string, string]) => hoverRef.current?.(e), hoverBg: S.hover, reduceMotion }),
    [S.hover, reduceMotion],
  );
  const Cell = ({ e }: { e: [string, string] }) => <EmojiCell e={e} {...cellProps} />;

  const groups = renderAll ? EMOJI_GROUPS : EMOJI_GROUPS.slice(0, 1);
  return (
    <View style={{ flex: 1 }}>
      {!ql && (
        <View style={styles.groupBar}>
          {recent.length > 0 && (
            <Hoverable onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion })} style={styles.groupBtn} accessibilityLabel="Recent">
              <Ico name="time-outline" size={17} color={S.text2} />
            </Hoverable>
          )}
          {EMOJI_GROUPS.map((g) => (
            <Hoverable key={g.key} onPress={() => scrollRef.current?.scrollTo({ y: offsets.current[g.key] ?? 0, animated: !reduceMotion })} style={styles.groupBtn} accessibilityLabel={g.key}>
              <Text style={{ fontSize: 17 }}>{g.icon}</Text>
            </Hoverable>
          ))}
        </View>
      )}
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.scrollPad, { alignItems: 'center' }]} keyboardShouldPersistTaps="handled">
        <View style={{ width: gridW }}>
          {results ? (
            results.length ? (
              <View style={styles.emojiGrid}>{results.map((e) => <Cell key={e[0]} e={e} />)}</View>
            ) : (
              <View style={styles.center}>
                <Text style={{ fontSize: 30 }}>🤔</Text>
                <Text style={styles.centerText}>No emoji match “{q.trim()}”</Text>
              </View>
            )
          ) : (
            <>
              {recent.length > 0 && (
                <View>
                  <Text style={styles.section}>FREQUENTLY USED</Text>
                  <View style={styles.emojiGrid}>{recent.slice(0, per * 2).map((e) => <Cell key={'r' + e} e={[e, 'recent']} />)}</View>
                </View>
              )}
              {groups.map((g) => (
                <View key={g.key} onLayout={(ev) => (offsets.current[g.key] = ev.nativeEvent.layout.y)}>
                  <Text style={styles.section}>{g.key.toUpperCase()}</Text>
                  <View style={styles.emojiGrid}>{g.emojis.map((e) => <Cell key={e[0]} e={e} />)}</View>
                </View>
              ))}
            </>
          )}
        </View>
      </ScrollView>
      {Platform.OS === 'web' && <EmojiFooter hoverRef={hoverRef} />}
    </View>
  );
}

const EmojiCell = React.memo(function EmojiCell({ e, onPick, onHover, hoverBg, reduceMotion }: { e: [string, string]; onPick: (e: string, ev: any) => void; onHover: (e: [string, string]) => void; hoverBg: string; reduceMotion: boolean }) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={(ev) => onPick(e[0], ev)}
      onHoverIn={() => onHover(e)}
      accessibilityRole="button"
      accessibilityLabel={e[1]}
      style={(st: any) => [styles.emojiCell, (st.hovered || st.pressed) && { backgroundColor: hoverBg, transform: reduceMotion ? undefined : [{ scale: 1.12 }] }]}
    >
      <Text style={styles.emoji}>{e[0]}</Text>
    </Pressable>
  );
});

function EmojiFooter({ hoverRef }: { hoverRef: React.MutableRefObject<((e: [string, string]) => void) | null> }) {
  const styles = useStyles();
  const [hovered, setHovered] = useState<[string, string] | null>(null);
  useEffect(() => {
    hoverRef.current = setHovered;
    return () => {
      hoverRef.current = null;
    };
  }, [hoverRef]);
  return (
    <View style={styles.emojiFooter}>
      <Text style={{ fontSize: 26 }}>{hovered?.[0] ?? '😀'}</Text>
      <Text style={styles.emojiName} numberOfLines={1}>{hovered ? `:${hovered[1].replace(/\s+/g, '_')}:` : 'Shift-click to pick several'}</Text>
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  panel: { backgroundColor: S.bg1, borderRadius: 14, borderWidth: 1, borderColor: S.border, overflow: 'hidden', paddingTop: 10, ...(glass.lift as any) },
  sheet: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 6 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: S.borderLight, marginBottom: 6 },
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingBottom: 10 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  tabOn: { backgroundColor: S.hover },
  tabText: { color: S.text3, fontSize: 14.5, fontWeight: '700' },
  tabTextOn: { color: S.text },
  closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingBottom: 10 },
  backBtn: { width: 36, height: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: S.field, borderRadius: 10, paddingHorizontal: 12, height: 40, borderWidth: 1, borderColor: S.activeBorder },
  searchInput: { flex: 1, color: S.text, fontSize: 15, fontFamily: S.font.body, paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  clear: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  scrollPad: { paddingHorizontal: 12, paddingBottom: 14 },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catTile: { height: 110, borderRadius: 10, overflow: 'hidden', backgroundColor: S.bg3, justifyContent: 'center', alignItems: 'center' },
  catTileHover: { opacity: 0.92 },
  catImg: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden' },
  catShade: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  catLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  catLabel: { color: '#fff', fontSize: 15.5, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 },
  tile: { borderRadius: 8, overflow: 'hidden', backgroundColor: S.bg3 },
  stickerTile: { backgroundColor: 'transparent' },
  tileHover: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: S.accent, borderRadius: 8 },
  star: { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  starOn: { backgroundColor: 'rgba(0,0,0,0.7)' },
  center: { alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 20 },
  centerText: { color: S.text3, fontSize: 13.5, textAlign: 'center' },
  attribution: { color: S.text3, fontSize: 11, textAlign: 'center', marginTop: 12, letterSpacing: 0.4 },
  section: { color: S.text3, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginTop: 6, marginBottom: 2 },
  cellGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  groupBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, paddingHorizontal: 10, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: S.border, marginBottom: 4 },
  groupBtn: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  emojiCell: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 26, lineHeight: 32 },
  emojiFooter: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, height: 48, borderTopWidth: 1, borderTopColor: S.border, backgroundColor: S.bg2 },
  emojiName: { color: S.text2, fontSize: 14, fontWeight: '700', flex: 1 },
}));
