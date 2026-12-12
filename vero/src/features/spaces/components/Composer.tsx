/**
 * Message composer: mention/channel autocomplete, reply bar, emoji, image attach,
 * Enter-to-send on desktop, slowmode + permission states, typing events.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NativeSyntheticEvent, Platform, StyleSheet, Text, TextInput, TextInputKeyPressEventData, View, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useChannelPerms, useMyMember, useSpaceData } from '../stores/selectors';
import { has, P } from '../permissions/bits';
import type { Attachment, Channel, ChannelMessage } from '../models';
import { isThread, roleColorHex } from '../models';
import { generateUUID } from '../../../shared/utils/uuid';
import { Avatar, Hoverable, Ico, IconBtn, glass, spacesStyles, useS } from './ui';
import { MediaPicker, type Anchor, type PickerTab } from '../media/MediaPicker';
import { EmojiIcon, GifIcon, StickerIcon } from '../media/MediaIcons';
import { mediaToken, type SpaceMedia } from '../media/spaceMedia';
import { useMediaShelf } from '../media/useMediaShelf';
import { convertEmoticons, getPrefs, useSpacesPrefs } from '../stores/useSpacesPrefs';

interface Suggestion {
  key: string;
  label: string;
  sub?: string;
  insert: string; // visible text
  token: string; // wire token
  color?: string;
  kind: 'user' | 'role' | 'everyone' | 'channel';
  userId?: string;
}

export function Composer({
  channel, replyTo, onCancelReply, placeholder,
}: {
  channel: Channel;
  replyTo?: ChannelMessage | null;
  onCancelReply?: () => void;
  placeholder?: string;
}) {
  const S = useS();
  const styles = useStyles();
  const spaceId = channel.spaceId;
  const perms = useChannelPerms(spaceId, channel.id);
  const me = useMyMember(spaceId);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const send = useSpacesStore((s) => s.sendMessage);
  const enterToSend = useSpacesPrefs((p) => p.enterToSend);
  const backend = useSpacesStore((s) => s.backend);
  const typingMap = useSpacesStore((s) => s.typing[channel.id]);
  const [text, setText] = useState('');
  const [inputH, setInputH] = useState(24);
  const [focused, setFocused] = useState(false);
  const [sel, setSel] = useState({ start: 0, end: 0 });
  const [tokens, setTokens] = useState<Array<{ insert: string; token: string }>>([]);
  const [picker, setPicker] = useState<PickerTab | null>(null);
  const [lastTab, setLastTab] = useState<PickerTab>('emoji');
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const boxRef = useRef<View>(null);
  const { width: winW } = useWindowDimensions();
  const roomy = winW >= 560;
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [slowUntil, setSlowUntil] = useState(0);
  const [, force] = useState(0);
  const lastTyping = useRef(0);
  const inputRef = useRef<TextInput>(null);
  // Web: size the textarea from its real content height. (RN-web's onContentSizeChange reports the
  // box's own height including padding, which made the box grow by itself to the max.)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = inputRef.current as unknown as HTMLTextAreaElement | null;
    if (!el || !el.style) return;
    const prev = el.style.height;
    el.style.height = '0px';
    const content = el.scrollHeight - 20; // minus vertical padding
    el.style.height = prev;
    const h = Math.min(220, Math.max(24, Math.round(content)));
    setInputH((cur) => (Math.abs(cur - h) > 1 ? h : cur));
  }, [text]);

  const thread = isThread(channel.type);
  const canSend = thread ? has(perms, P.SEND_MESSAGES_IN_THREADS) && (!channel.locked || has(perms, P.MANAGE_THREADS)) : has(perms, P.SEND_MESSAGES);
  const timedOut = !!me?.timedOutUntil && new Date(me.timedOutUntil).getTime() > Date.now();
  const canAttach = has(perms, P.ATTACH_FILES);
  const bypassSlow = has(perms, P.BYPASS_SLOWMODE) || has(perms, P.MANAGE_MESSAGES);

  // autocomplete
  const query = useMemo(() => {
    const before = text.slice(0, sel.start);
    const m = before.match(/(^|\s)([@#])([\w.\-]{0,32})$/);
    return m ? { trigger: m[2], q: m[3].toLowerCase(), start: before.length - m[3].length - 1 } : null;
  }, [text, sel.start]);

  const suggestions: Suggestion[] = useMemo(() => {
    if (!query) return [];
    if (query.trigger === '#') {
      return data.channels
        .filter((c) => c.type !== 'category' && !isThread(c.type) && c.name.toLowerCase().includes(query.q))
        .slice(0, 8)
        .map((c) => ({ key: c.id, label: c.name, insert: '#' + c.name, token: `<#${c.id}>`, kind: 'channel' as const, sub: c.type }));
    }
    const out: Suggestion[] = [];
    for (const m of data.members) {
      const d = memberDisplay(m.userId, data, users);
      const u = users[m.userId];
      if (d.name.toLowerCase().includes(query.q) || u?.username.toLowerCase().includes(query.q)) {
        out.push({ key: m.userId, label: d.name, sub: u?.username, insert: '@' + d.name, token: `<@${m.userId}>`, color: d.color, kind: 'user', userId: m.userId });
      }
    }
    const canEveryone = has(perms, P.MENTION_EVERYONE);
    for (const r of data.roles) {
      if (r.id === spaceId || !(r.mentionable || canEveryone)) continue;
      if (r.name.toLowerCase().includes(query.q)) out.push({ key: r.id, label: r.name, sub: 'role', insert: '@' + r.name, token: `<@&${r.id}>`, color: roleColorHex(r.color), kind: 'role' });
    }
    if (canEveryone) {
      for (const e of ['everyone', 'here']) if (e.startsWith(query.q)) out.push({ key: e, label: '@' + e, sub: e === 'here' ? 'Notify online members' : 'Notify everyone', insert: '@' + e, token: '@' + e, kind: 'everyone' });
    }
    return out.slice(0, 8);
  }, [query, data, users, perms, spaceId]);

  const pickSuggestion = (s: Suggestion) => {
    if (!query) return;
    const before = text.slice(0, query.start);
    const after = text.slice(sel.start);
    const next = before + s.insert + ' ' + after;
    setText(next);
    if (s.insert !== s.token) setTokens((t) => [...t.filter((x) => x.insert !== s.insert), { insert: s.insert, token: s.token }]);
    const pos = before.length + s.insert.length + 1;
    setSel({ start: pos, end: pos });
    inputRef.current?.focus();
  };

  const onChange = (v: string) => {
    setText(v);
    // assume caret at end while typing; onSelectionChange refines it when the platform reports it
    setSel({ start: v.length, end: v.length });
    if (v && getPrefs().sendTyping && Date.now() - lastTyping.current > 7000) {
      lastTyping.current = Date.now();
      backend?.sendTyping(channel.id);
    }
  };

  const submit = async () => {
    let content = text.trim();
    if ((!content && !attachments.length) || !canSend || timedOut) return;
    if (getPrefs().convertEmoticons) content = convertEmoticons(content);
    if (slowUntil > Date.now()) return;
    // replace visible mentions with wire tokens (longest first to avoid prefix clashes)
    for (const t of [...tokens].sort((a, b) => b.insert.length - a.insert.length)) {
      content = content.split(t.insert).join(t.token);
    }
    setText('');
    setInputH(24);
    setTokens([]);
    const atts = attachments;
    setAttachments([]);
    onCancelReply?.();
    startSlowmode();
    await send(channel.id, content, replyTo?.id ?? null, atts);
  };

  function startSlowmode() {
    if (!channel.slowmodeSec || bypassSlow) return;
    setSlowUntil(Date.now() + channel.slowmodeSec * 1000);
    const iv = setInterval(() => {
      force((x) => x + 1);
      if (Date.now() > slowUntilRef.current) clearInterval(iv);
    }, 1000);
  }

  const openPicker = (t: PickerTab) => {
    if (picker === t) return setPicker(null);
    const done = (x: number, y: number, w: number, h: number) => {
      setAnchor({ x, y, w, h });
      setLastTab(t);
      setPicker(t);
    };
    if (boxRef.current?.measureInWindow) boxRef.current.measureInWindow(done);
    else done(0, 0, 0, 0);
  };

  /** GIFs and stickers send at once (like a tap-to-send chat app); text in the box stays. */
  const sendMedia = async (m: SpaceMedia) => {
    if (!canSend || timedOut || slowUntil > Date.now()) return;
    setPicker(null);
    useMediaShelf.getState().addRecent(m);
    onCancelReply?.();
    startSlowmode();
    await send(channel.id, mediaToken(m), replyTo?.id ?? null, []);
  };

  const insertEmoji = (e: string, keepOpen: boolean) => {
    const start = Math.min(sel.start, text.length);
    const end = Math.min(Math.max(sel.end, start), text.length);
    const next = text.slice(0, start) + e + text.slice(end);
    setText(next);
    setSel({ start: start + e.length, end: start + e.length });
    if (!keepOpen) {
      setPicker(null);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  };
  const slowUntilRef = useRef(0);
  slowUntilRef.current = slowUntil;

  const onKeyPress = (e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    if (Platform.OS !== 'web') return;
    const ne: any = e.nativeEvent;
    const enterSends = getPrefs().enterToSend;
    const isSend = ne.key === 'Enter' && (enterSends ? !ne.shiftKey : ne.ctrlKey || ne.metaKey);
    if (isSend) {
      (e as any).preventDefault?.();
      if (suggestions.length) pickSuggestion(suggestions[0]);
      else submit();
    }
    if (ne.key === 'Escape' && replyTo) onCancelReply?.();
  };

  const pickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsMultipleSelection: false });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setAttachments((x) => [...x, { id: generateUUID(), url: a.uri, name: a.fileName ?? 'image.jpg', mime: a.mimeType ?? 'image/jpeg', width: a.width, height: a.height, size: a.fileSize }]);
  };

  const typers = Object.entries(typingMap || {}).filter(([, exp]) => exp > Date.now()).map(([uid]) => memberDisplay(uid, data, users).name);
  const slowLeft = Math.max(0, Math.ceil((slowUntil - Date.now()) / 1000));
  const replyName = replyTo ? memberDisplay(replyTo.authorId, data, users).name : '';

  if (timedOut || !canSend) {
    return (
      <View style={styles.wrap}>
        <View style={[styles.box, styles.disabledBox]}>
          <Ico name={timedOut ? 'time-outline' : 'lock-closed-outline'} size={18} color={S.text3} />
          <Text style={styles.disabledText}>
            {timedOut ? `You're timed out until ${new Date(me!.timedOutUntil!).toLocaleTimeString()}.` : channel.locked ? 'This thread is locked.' : 'You do not have permission to send messages in this channel.'}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {suggestions.length > 0 && (
        <View style={styles.suggest}>
          <Text style={styles.suggestTitle}>{query?.trigger === '#' ? 'CHANNELS' : 'MEMBERS & ROLES'}</Text>
          {suggestions.map((s, i) => (
            <Hoverable key={s.key} onPress={() => pickSuggestion(s)} style={[styles.suggestRow, i === 0 && Platform.OS === 'web' && { backgroundColor: S.hover }]} accessibilityLabel={s.label}>
              {s.kind === 'user' ? <Avatar id={s.userId!} name={s.label} url={users[s.userId!]?.avatarUrl} size={24} /> : <Ico name={s.kind === 'channel' ? 'chatbox-outline' : s.kind === 'role' ? 'shield-outline' : 'megaphone-outline'} size={18} color={s.color ?? S.text2} />}
              <Text style={[styles.suggestLabel, s.color ? { color: s.color } : null]}>{s.label}</Text>
              {s.sub ? <Text style={styles.suggestSub}>{s.sub}</Text> : null}
            </Hoverable>
          ))}
        </View>
      )}
      {replyTo && (
        <View style={styles.replyBar}>
          <Text style={styles.replyText} numberOfLines={1}>Replying to <Text style={{ color: S.text, fontWeight: '700' }}>{replyName}</Text></Text>
          <IconBtn name="close-circle" label="Cancel reply" size={18} onPress={onCancelReply} style={{ width: 28, height: 28 }} />
        </View>
      )}
      {attachments.length > 0 && (
        <View style={styles.attRow}>
          {attachments.map((a) => (
            <View key={a.id} style={styles.attChip}>
              <Ico name="image" size={16} color={S.accentLight} />
              <Text numberOfLines={1} style={styles.attName}>{a.name}</Text>
              <IconBtn name="close" label="Remove attachment" size={14} style={{ width: 22, height: 22 }} onPress={() => setAttachments((x) => x.filter((y) => y.id !== a.id))} />
            </View>
          ))}
        </View>
      )}
      <View ref={boxRef} style={[styles.box, (focused || picker) && { borderColor: S.borderLight }]}>
        {canAttach && <IconBtn name="add" label="Attach image" onPress={pickImage} size={22} color={S.accentLight} style={styles.attach} />}
        <TextInput
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onContentSizeChange={(e) => {
            if (Platform.OS === 'web') return; // web measures the textarea directly (see effect above)
            const h = Math.min(220, Math.max(24, Math.round(e.nativeEvent.contentSize.height)));
            if (Math.abs(h - inputH) > 1) setInputH(h);
          }}
          scrollEnabled={inputH >= 220}
          ref={inputRef}
          value={text}
          onChangeText={onChange}
          onSelectionChange={(e) => setSel(e.nativeEvent.selection)}
          placeholder={slowLeft ? `Slowmode — wait ${slowLeft}s` : placeholder ?? `Message ${channel.type === 'text' || channel.type === 'announcement' ? '#' : ''}${channel.name}`}
          placeholderTextColor={S.text3}
          style={[styles.input, { height: inputH + 20 }]}
          multiline
          maxLength={4000}
          onKeyPress={onKeyPress}
          editable={!slowLeft}
          accessibilityLabel="Message input"
        />
        {roomy ? (
          <>
            <MediaBtn label="Send a GIF" active={picker === 'gifs'} onPress={() => openPicker('gifs')} icon={GifIcon} />
            <MediaBtn label="Send a sticker" active={picker === 'stickers'} onPress={() => openPicker('stickers')} icon={StickerIcon} />
            <MediaBtn label="Emoji" active={picker === 'emoji'} onPress={() => openPicker('emoji')} icon={EmojiIcon} />
          </>
        ) : (
          <MediaBtn label="Emoji, GIFs and stickers" active={!!picker} onPress={() => (picker ? setPicker(null) : openPicker(lastTab))} icon={EmojiIcon} />
        )}
        {(text.trim() || attachments.length) ? (
          <Hoverable onPress={submit} style={styles.send} accessibilityLabel="Send message" disabled={!!slowLeft}>
            <Ico name="send" size={17} color={S.onAccent} />
          </Hoverable>
        ) : null}
      </View>
      <View style={styles.metaRow}>
        <Text style={styles.typing} numberOfLines={1}>
          {typers.length ? `${typers.slice(0, 3).join(', ')} ${typers.length > 1 ? 'are' : 'is'} typing…` : ''}
        </Text>
        {text.length > 3500 ? <Text style={[styles.slow, { color: text.length > 3900 ? S.danger : S.text3, marginRight: 10 }]}>{4000 - text.length}</Text> : null}
        {Platform.OS === 'web' && focused && !typers.length && text.length > 0 ? (
          enterToSend
            ? <Text style={styles.slow}><Text style={styles.kbd}>Shift</Text> + <Text style={styles.kbd}>Enter</Text> for a new line</Text>
            : <Text style={styles.slow}><Text style={styles.kbd}>Ctrl</Text> + <Text style={styles.kbd}>Enter</Text> to send</Text>
        ) : null}
        {channel.slowmodeSec ? <Text style={styles.slow}><Ico name="timer-outline" size={11} /> Slowmode {channel.slowmodeSec}s{bypassSlow ? ' (bypassed)' : ''}</Text> : null}
      </View>
      <MediaPicker
        visible={!!picker}
        tab={picker ?? lastTab}
        onTab={(t) => { setLastTab(t); setPicker(t); }}
        onClose={() => setPicker(null)}
        anchor={anchor}
        onSend={sendMedia}
        onEmoji={insertEmoji}
      />
    </View>
  );
}

function MediaBtn({ label, active, onPress, icon: Icon }: { label: string; active: boolean; onPress: () => void; icon: typeof EmojiIcon }) {
  const S = useS();
  const styles = useStyles();
  return (
    <Hoverable onPress={onPress} style={[styles.mediaBtn, active && { backgroundColor: S.hover }]} hoverStyle={{ backgroundColor: S.hover }} accessibilityLabel={label}>
      {({ hovered, pressed }) => <Icon size={23} color={active || hovered || pressed ? S.accentLight : S.text2} filled={active} />}
    </Hoverable>
  );
}

const useStyles = spacesStyles((S) => ({
  mediaBtn: { width: 38, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  wrap: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4 },
  box: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, backgroundColor: S.bg3, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 7, borderWidth: 1, borderColor: S.border, ...(Platform.OS === 'web' ? ({ transition: 'border-color 140ms ease' } as any) : {}) },
  kbd: { fontFamily: S.font.mono, fontSize: 10.5, color: S.text2, backgroundColor: S.field, borderRadius: 4, paddingHorizontal: 4 },
  attach: { width: 40, height: 40, borderRadius: 12, backgroundColor: S.active, borderColor: S.activeBorder, marginBottom: 2 },
  ghostBtn: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'transparent', borderColor: 'transparent', marginBottom: 2 },
  disabledBox: { alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, gap: 10, borderStyle: 'dashed', borderColor: S.borderLight, backgroundColor: S.bg3 },
  disabledText: { color: S.text3, fontSize: 14, flex: 1 },
  input: { flex: 1, color: S.text, fontSize: 15.5, lineHeight: 22, minHeight: 44, maxHeight: 240, paddingVertical: 10, paddingHorizontal: 8, fontFamily: S.font.body, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', resize: 'none' } as any) : {}) },
  send: { width: 40, height: 40, borderRadius: 12, backgroundColor: S.accent, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', height: 20, paddingHorizontal: 4 },
  typing: { flex: 1, color: S.text2, fontSize: 12, fontWeight: '600' },
  slow: { color: S.text3, fontSize: 11.5 },
  replyBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: S.active, borderTopLeftRadius: 18, borderTopRightRadius: 18, marginHorizontal: 12, paddingLeft: 14, paddingRight: 4, paddingVertical: 3, borderWidth: 1, borderBottomWidth: 0, borderColor: S.activeBorder },
  replyText: { flex: 1, color: S.text3, fontSize: 13 },
  attRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 8, marginHorizontal: 12, backgroundColor: S.active, borderWidth: 1, borderBottomWidth: 0, borderColor: S.activeBorder, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  attChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, borderRadius: 999, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, maxWidth: 220 },
  attName: { color: S.text2, fontSize: 12.5, flexShrink: 1 },
  suggest: { backgroundColor: S.bg1, borderWidth: 1, borderColor: S.activeBorder, borderRadius: 18, padding: 6, marginBottom: 8, ...(glass.lift as any) },
  suggestTitle: { color: S.text3, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.9, padding: 6 },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 12 },
  suggestLabel: { color: S.text, fontWeight: '700', fontSize: 14.5 },
  suggestSub: { color: S.text3, fontSize: 12.5 },
}));
