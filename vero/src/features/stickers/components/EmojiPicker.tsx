/**
 * Emoji tab: recents, search and the keyboard-style groups. Emojis are text: tapping one types it
 * into the message (the panel stays open so several can be added), nothing is sent or downloaded.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useT } from '../../../shared/i18n';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { Icon, Pressy, SearchField } from '../../../shared/ui';
import { EMOJI_GROUPS } from '../emojiData';

const RECENTS_KEY = 'vero.emoji.recents';
const MAX_RECENTS = 32;
const PER_ROW = 8;

let recentsCache: string[] | null = null;

async function loadRecents(): Promise<string[]> {
  if (recentsCache) return recentsCache;
  try {
    const raw = await AsyncStorage.getItem(RECENTS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    recentsCache = Array.isArray(list) ? list.filter((e) => typeof e === 'string').slice(0, MAX_RECENTS) : [];
  } catch {
    recentsCache = [];
  }
  return recentsCache;
}

function rememberEmoji(emoji: string): string[] {
  recentsCache = [emoji, ...(recentsCache ?? []).filter((e) => e !== emoji)].slice(0, MAX_RECENTS);
  void AsyncStorage.setItem(RECENTS_KEY, JSON.stringify(recentsCache)).catch(() => undefined);
  return recentsCache;
}

export function EmojiPicker({ onPick, draft, onBackspace }: { onPick: (emoji: string) => void; draft?: string; onBackspace?: () => void }) {
  const { c } = useTheme();
  const s = useStyles();
  const t = useT();
  const [recents, setRecents] = useState<string[]>(recentsCache ?? []);
  const [group, setGroup] = useState<string>('recent');
  const [query, setQuery] = useState('');

  useEffect(() => {
    void loadRecents().then((r) => {
      setRecents(r);
      if (r.length === 0) setGroup((g) => (g === 'recent' ? 'smileys' : g));
    });
  }, []);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      const words = q.split(/\s+/);
      return EMOJI_GROUPS.flatMap((g) => g.emojis)
        .filter(([, name]) => words.every((w) => name.includes(w)))
        .map(([e]) => e)
        .slice(0, 160);
    }
    if (group === 'recent') return recents;
    return (EMOJI_GROUPS.find((g) => g.key === group)?.emojis ?? []).map(([e]) => e);
  }, [query, group, recents]);

  const rows = useMemo(() => {
    const out: string[][] = [];
    for (let i = 0; i < list.length; i += PER_ROW) out.push(list.slice(i, i + PER_ROW));
    return out;
  }, [list]);

  const pick = (emoji: string) => {
    onPick(emoji);
    setRecents(rememberEmoji(emoji));
  };

  return (
    <View style={{ flex: 1 }}>
      {draft !== undefined && (
        <View style={s.draft}>
          <Text style={[s.draftText, !draft && s.draftEmpty]} numberOfLines={1} ellipsizeMode="head">
            {draft || t('thread.placeholder')}
          </Text>
          {onBackspace && draft ? (
            <Pressable onPress={onBackspace} onLongPress={onBackspace} delayLongPress={250} hitSlop={8} style={s.backspace} accessibilityRole="button" accessibilityLabel={t('stickers.backspace', { defaultValue: 'Delete' })}>
              <Text style={s.backspaceText}>⌫</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder={t('stickers.searchEmoji', { defaultValue: 'Search emoji' })}
        onClear={() => setQuery('')}
        style={{ marginHorizontal: 10, marginTop: 8, marginBottom: 4 }}
      />
      {!query && (
        <View style={s.groups}>
          <Pressy onPress={() => setGroup('recent')} scaleTo={0.9} style={[s.group, group === 'recent' && s.groupOn]} accessibilityLabel={t('stickers.recent')} accessibilityState={{ selected: group === 'recent' }}>
            <Icon name="clock" size={18} color={group === 'recent' ? c.accentText : c.muted} />
          </Pressy>
          {EMOJI_GROUPS.map((g) => (
            <Pressy key={g.key} onPress={() => setGroup(g.key)} scaleTo={0.9} style={[s.group, group === g.key && s.groupOn]} accessibilityLabel={g.key} accessibilityState={{ selected: group === g.key }}>
              <Text style={s.groupIcon}>{g.icon}</Text>
            </Pressy>
          ))}
        </View>
      )}
      <FlatList
        data={rows}
        keyExtractor={(r, i) => `${i}:${r[0]}`}
        contentContainerStyle={s.grid}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={10}
        windowSize={7}
        renderItem={({ item: row }) => (
          <View style={s.row}>
            {row.map((e) => (
              <Pressable key={e} onPress={() => pick(e)} style={({ pressed }) => [s.cell, pressed && { backgroundColor: c.tint }]} accessibilityRole="button" accessibilityLabel={e}>
                <Text style={s.emoji}>{e}</Text>
              </Pressable>
            ))}
            {Array.from({ length: PER_ROW - row.length }, (_, i) => (
              <View key={`pad${i}`} style={s.cell} />
            ))}
          </View>
        )}
        ListEmptyComponent={
          <Text style={s.empty}>
            {query ? t('stickers.noEmoji', { defaultValue: 'No emoji found' }) : t('stickers.recentEmojiEmpty', { defaultValue: 'Emojis you use show up here.' })}
          </Text>
        }
      />
    </View>
  );
}

const useStyles = makeStyles((c, _t, f) => ({
  draft: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 10, marginTop: 8, paddingHorizontal: 12, height: 38, borderRadius: 19, backgroundColor: c.raised },
  draftText: { flex: 1, fontFamily: f.body, fontSize: 15, color: c.text },
  draftEmpty: { color: c.faint },
  backspace: { paddingHorizontal: 6 },
  backspaceText: { fontSize: 18, color: c.muted },
  groups: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: c.line },
  group: { flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginHorizontal: 1 },
  groupOn: { backgroundColor: c.accentTint },
  groupIcon: { fontSize: 18 },
  grid: { paddingHorizontal: 6, paddingVertical: 6 },
  row: { flexDirection: 'row' },
  cell: { flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  emoji: { fontSize: 28 },
  empty: { fontFamily: f.body, color: c.faint, fontSize: 13, padding: 20, textAlign: 'center' },
}));
