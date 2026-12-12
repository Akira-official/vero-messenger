/**
 * Edit a story after posting (author only): turn replies on/off and hide it from people it was
 * shared with. Hiding removes their copy of the key on the server and their app drops the story.
 */

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { useT } from '../../../shared/i18n';
import { Avatar, Button, Sheet, Toggle, notify } from '../../../shared/ui';
import { friendlyError } from '../../../core/network/supabase';
import { Story, StoryAudienceMember, storyRepository } from '../StoryRepository';
import { useStoriesStore } from '../useStoriesStore';

export function StoryEditSheet({ story, visible, onClose }: { story: Story | null; visible: boolean; onClose: () => void }) {
  const { c, type } = useTheme();
  const t = useT();
  const [audience, setAudience] = useState<StoryAudienceMember[] | null>(null);
  const [hide, setHide] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [replies, setReplies] = useState(true);

  useEffect(() => {
    if (!visible || !story) return;
    let alive = true;
    setAudience(null);
    setHide(new Set());
    setError(null);
    setReplies(story.allowReplies);
    storyRepository
      .audience(story.id)
      .then((a) => alive && setAudience(a))
      .catch((e) => alive && setError(friendlyError(e)));
    return () => {
      alive = false;
    };
  }, [visible, story?.id]);

  const changeReplies = async (allow: boolean) => {
    if (!story) return;
    setReplies(allow);
    try {
      await useStoriesStore.getState().setAllowReplies(story.id, allow);
    } catch (e) {
      setReplies(!allow);
      notify(t('stories.editFailed'), friendlyError(e));
    }
  };

  const save = async () => {
    if (!story || hide.size === 0) return onClose();
    setSaving(true);
    try {
      await storyRepository.hideFrom(story.id, [...hide]);
      notify(t('stories.hiddenTitle'), t('stories.hiddenBody', { count: hide.size }));
      onClose();
    } catch (e) {
      notify(t('stories.editFailed'), friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  const flip = (id: string) =>
    setHide((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Sheet visible={visible} onClose={onClose} title={t('stories.editTitle')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.label}>{t('stories.allowReplies')}</Text>
          <Text style={type.caption}>{t('stories.allowRepliesHint')}</Text>
        </View>
        <Toggle label={t('stories.allowReplies')} value={replies} onValueChange={(v) => void changeReplies(v)} />
      </View>

      <Text style={type.eyebrow}>{t('stories.hideFrom')}</Text>
      {error ? (
        <Text style={[type.caption, { textAlign: 'center' }]}>{error}</Text>
      ) : !audience ? (
        <ActivityIndicator color={c.accent} style={{ marginVertical: 16 }} />
      ) : audience.length === 0 ? (
        <Text style={[type.caption, { paddingVertical: 8 }]}>{t('stories.noAudience')}</Text>
      ) : (
        <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 2 }}>
          {audience.map((m) => (
            <View key={m.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
              <Avatar name={m.displayName} size={36} />
              <Text style={[type.body, { flex: 1 }]} numberOfLines={1}>
                {m.displayName}
              </Text>
              <Toggle label={t('stories.hideFromName', { name: m.displayName })} value={hide.has(m.userId)} onValueChange={() => flip(m.userId)} />
            </View>
          ))}
        </ScrollView>
      )}
      <Button
        label={hide.size > 0 ? t('stories.hideFromCount', { count: hide.size }) : t('common.done')}
        variant={hide.size > 0 ? 'primary' : 'ghost'}
        loading={saving}
        onPress={() => void save()}
      />
    </Sheet>
  );
}
