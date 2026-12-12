import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Field, Hoverable, Ico, Sheet, spacesStyles, useS } from './ui';

const CATEGORIES: Array<{ name: string; emojis: string[] }> = [
  { name: 'Frequent', emojis: ['👍', '😂', '🔥', '❤️', '💯', '👀', '🎉', '😭', '🙏', '✅', '😎', '🤝'] },
  { name: 'Smileys', emojis: ['😀', '😁', '😅', '🤣', '😊', '😇', '🙂', '😉', '😍', '🥰', '😘', '😜', '🤪', '🤔', '🫡', '🤫', '😐', '😏', '😬', '😴', '🤯', '🥳', '😤', '😡', '🥺', '😱', '🤡', '💀', '👻', '🤖'] },
  { name: 'Gestures', emojis: ['👋', '👌', '✌️', '🤞', '🤟', '🤘', '👈', '👉', '👆', '👇', '👏', '🙌', '💪', '🫶', '🖖', '✊'] },
  { name: 'Objects', emojis: ['🎮', '🕹️', '🎧', '🎤', '📚', '💻', '🖥️', '📱', '🔒', '🛡️', '🔑', '⚡', '🚀', '🏆', '🎯', '📌', '💡', '🧠', '☕', '🍕'] },
  { name: 'Symbols', emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '✨', '⭐', '🌈', '❓', '❗', '⚠️', '🚫', '➕', '🆗', '🆒', '🔴', '🟢'] },
];

export function EmojiPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (emoji: string) => void }) {
  const S = useS();
  const styles = useStyles();
  const [q, setQ] = useState('');
  return (
    <Sheet visible={visible} onClose={onClose} title="Emoji">
      <Field placeholder="Paste or type any emoji" value={q} onChangeText={setQ} onSubmitEditing={() => q.trim() && onPick(q.trim())} />
      {CATEGORIES.map((c) => (
        <View key={c.name} style={{ gap: 6 }}>
          <Text style={styles.cat}>{c.name.toUpperCase()}</Text>
          <View style={styles.grid}>
            {c.emojis.map((e, i) => (
              <Hoverable key={c.name + i} onPress={() => onPick(e)} style={styles.cell} accessibilityLabel={e}>
                <Text style={styles.emoji}>{e}</Text>
              </Hoverable>
            ))}
          </View>
        </View>
      ))}
    </Sheet>
  );
}

const useStyles = spacesStyles((S) => ({
  cat: { color: S.text3, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  emoji: { fontSize: 26 },
}));
