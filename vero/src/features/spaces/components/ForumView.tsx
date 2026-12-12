/**
 * Forum channel: post cards with tags, sort, tag filter, new-post composer.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { mediaLabel } from '../media/spaceMedia';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useChannel, useChannelPerms, useSpaceData, useThreads } from '../stores/selectors';
import { has, P } from '../permissions/bits';
import { Avatar, Backdrop, Button, EmptyState, Field, Hoverable, Ico, SectionLabel, Sheet, glass, spacesStyles, useS } from './ui';
import { ChannelHeader } from './ChannelHeader';

dayjs.extend(relativeTime);

export function ForumView({ spaceId, channelId, onBack, onOpenThread }: { spaceId: string; channelId: string; onBack?: () => void; onOpenThread: (id: string) => void }) {
  const S = useS();
  const styles = useStyles();
  const channel = useChannel(spaceId, channelId);
  const posts = useThreads(spaceId, channelId);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const messages = useSpacesStore((s) => s.messages);
  const run = useSpacesStore((s) => s.run);
  const perms = useChannelPerms(spaceId, channelId);
  const [filter, setFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<'activity' | 'created'>('activity');
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const loadMessages = useSpacesStore((s) => s.loadMessages);
  useEffect(() => {
    posts.slice(0, 25).forEach((p) => loadMessages(p.id));
  }, [posts.length]);

  const list = useMemo(() => {
    let l = posts.filter((p) => !filter || p.appliedTags?.includes(filter));
    l = [...l].sort((a, b) => sort === 'created' ? b.createdAt.localeCompare(a.createdAt) : (b.lastActivityAt ?? b.createdAt).localeCompare(a.lastActivityAt ?? a.createdAt));
    return l;
  }, [posts, filter, sort]);

  if (!channel) return null;
  const tagsById = Object.fromEntries((channel.tags ?? []).map((t) => [t.id, t]));
  const canPost = has(perms, P.SEND_MESSAGES);

  const submit = async () => {
    const t = await run((b) => b.createThread({ parentChannelId: channelId, name: title, content: body, tagIds: tags }));
    if (t) {
      setOpen(false);
      setTitle('');
      setBody('');
      setTags([]);
      onOpenThread(t.id);
    }
  };

  return (
    <View style={styles.wrap}>
      <ChannelHeader spaceId={spaceId} channel={channel} onBack={onBack} />
      <Backdrop intensity={0.8} />
      <View style={styles.toolbar}>
        <Button title="New Post" icon="add" small onPress={() => setOpen(true)} disabled={!canPost} />
        <Hoverable onPress={() => setSort((s) => (s === 'activity' ? 'created' : 'activity'))} style={styles.sortBtn} accessibilityLabel="Change sort">
          <Ico name="swap-vertical" size={15} color={S.text2} />
          <Text style={styles.sortText}>{sort === 'activity' ? 'Recent activity' : 'Date posted'}</Text>
        </Hoverable>
      </View>
      {!!channel.tags?.length && (
        <View style={styles.tagBar}>
          {channel.tags.map((t) => (
            <Hoverable key={t.id} onPress={() => setFilter(filter === t.id ? null : t.id)} style={[styles.tag, filter === t.id && styles.tagOn]} accessibilityLabel={`Filter ${t.name}`}>
              <Text style={[styles.tagText, filter === t.id && { color: S.accentLight }]}>{t.emoji} {t.name}</Text>
            </Hoverable>
          ))}
        </View>
      )}
      <FlatList
        data={list}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 14, gap: 10, maxWidth: 900, width: '100%', alignSelf: 'center' }}
        ListEmptyComponent={<EmptyState icon="chatbubbles-outline" title="No posts yet" text={channel.topic ?? 'Start the first discussion!'} />}
        renderItem={({ item }) => {
          const starter = messages[item.id]?.items[0];
          const author = item.ownerId ? memberDisplay(item.ownerId, data, users) : null;
          return (
            <Hoverable onPress={() => onOpenThread(item.id)} style={styles.card} hoverStyle={{ borderColor: S.activeBorder }} accessibilityLabel={`Open post ${item.name}`}>
              <View style={styles.cardTags}>
                {(item.appliedTags ?? []).map((tid) => tagsById[tid] ? <Text key={tid} style={styles.cardTag}>{tagsById[tid].emoji} {tagsById[tid].name}</Text> : null)}
              </View>
              <Text style={styles.title}>{item.name}</Text>
              {starter ? <Text style={styles.preview} numberOfLines={2}>{mediaLabel(starter.content) ?? starter.content}</Text> : null}
              <View style={styles.cardFoot}>
                {author && item.ownerId && <Avatar id={item.ownerId} name={author.name} size={20} url={users[item.ownerId]?.avatarUrl} />}
                <Text style={[styles.meta, author?.color ? { color: author.color } : null]}>{author?.name}</Text>
                <Text style={styles.meta}>· {dayjs(item.lastActivityAt ?? item.createdAt).fromNow()}</Text>
                <View style={{ flex: 1 }} />
                <Ico name="chatbubble-outline" size={14} color={S.text3} />
                <Text style={styles.meta}>{Math.max(0, (item.messageCount ?? 1) - 1)}</Text>
              </View>
            </Hoverable>
          );
        }}
      />
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title="New Post"
        wide
        footer={<Button title="Post" small disabled={!title.trim() || (channel.requireTag && !tags.length)} onPress={submit} />}
      >
        <Field label="Title" value={title} onChangeText={setTitle} maxLength={100} autoFocus />
        <Field label="Message" value={body} onChangeText={setBody} multiline placeholder="Describe your question or idea" />
        {!!channel.tags?.length && (
          <View style={{ gap: 8 }}>
            <SectionLabel>Tags{channel.requireTag ? ' (required)' : ''}</SectionLabel>
            <View style={styles.tagBar}>
              {channel.tags.map((t) => {
                const on = tags.includes(t.id);
                return (
                  <Hoverable key={t.id} onPress={() => setTags((x) => (on ? x.filter((y) => y !== t.id) : [...x, t.id].slice(0, 5)))} style={[styles.tag, on && styles.tagOn]} accessibilityLabel={t.name}>
                    <Text style={[styles.tagText, on && { color: S.accentLight }]}>{t.emoji} {t.name}</Text>
                  </Hoverable>
                );
              })}
            </View>
          </View>
        )}
      </Sheet>
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  wrap: { flex: 1, backgroundColor: S.bg2 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 12 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  sortText: { color: S.text2, fontSize: 13, fontWeight: '700' },
  tagBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingTop: 10 },
  tag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  tagOn: { backgroundColor: S.active, borderColor: S.activeBorder },
  tagText: { color: S.text2, fontSize: 13, fontWeight: '700' },
  card: { padding: 16, borderRadius: 20, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, gap: 7, ...(glass.lift as any) },
  cardTags: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  cardTag: { color: S.accentLight, fontSize: 11, fontWeight: '800', backgroundColor: S.active, borderWidth: 1, borderColor: S.activeBorder, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  title: { color: S.text, fontSize: 16.5, fontWeight: '800', letterSpacing: 0.2 },
  preview: { color: S.text2, fontSize: 14, lineHeight: 20 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  meta: { color: S.text3, fontSize: 12.5 },
}));
