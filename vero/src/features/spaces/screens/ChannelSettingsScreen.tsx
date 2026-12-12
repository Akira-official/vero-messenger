/**
 * Channel / category settings: Overview + Permissions (per-role & per-member overrides
 * with tri-state toggles, private toggle, category sync).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useBasePerms, useChannel, useChannelPerms, useSpaceData } from '../stores/selectors';
import { has, NONE, P } from '../permissions/bits';
import type { Overwrite } from '../models';
import { roleColorHex } from '../models';
import { Avatar, Backdrop, Button, EmptyState, Field, Hoverable, Ico, IconBtn, SectionLabel, Sheet, Toasts, ToggleRow, spacesStyles, useLayout, useS } from '../components/ui';
import { OverwriteList } from '../components/PermissionEditor';

const SLOWMODES = [0, 5, 10, 30, 60, 300, 900, 3600];
const slowLabel = (s: number) => (s === 0 ? 'Off' : s < 60 ? `${s}s` : s < 3600 ? `${s / 60}m` : `${s / 3600}h`);

export function ChannelSettingsScreen() {
  const S = useS();
  const styles = useStyles();
  const { spaceId, channelId } = useLocalSearchParams<{ spaceId: string; channelId: string }>();
  const insets = useSafeAreaInsets();
  const { isWide } = useLayout();
  const channel = useChannel(spaceId, channelId);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const run = useSpacesStore((s) => s.run);
  const chanPerms = useChannelPerms(spaceId, channelId);
  const basePerms = useBasePerms(spaceId);
  const [tab, setTab] = useState<'overview' | 'permissions'>('overview');
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [target, setTarget] = useState<{ type: 0 | 1; id: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    if (channel) {
      setName(channel.name);
      setTopic(channel.topic ?? '');
      if (!target) setTarget({ type: 0, id: spaceId });
    }
  }, [channel?.id]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/spaces' as any));
  if (!channel) return <View style={styles.root}><EmptyState icon="alert-circle-outline" title="Channel not found" /></View>;

  const canEdit = has(chanPerms, P.MANAGE_CHANNELS);
  const canPerms = has(chanPerms, P.MANAGE_ROLES);
  const isCat = channel.type === 'category';
  const kind: 'text' | 'voice' | 'stage' | 'category' = isCat ? 'category' : channel.type === 'voice' ? 'voice' : channel.type === 'stage' ? 'stage' : 'text';
  const parent = channel.parentId ? data.channels.find((c) => c.id === channel.parentId) : undefined;
  const everyoneOw = channel.overwrites.find((o) => o.type === 0 && o.id === spaceId);
  const isPrivate = !!everyoneOw && (everyoneOw.deny & P.VIEW_CHANNEL) !== NONE;
  const dirty = name !== channel.name || topic !== (channel.topic ?? '');

  const targets: Array<{ type: 0 | 1; id: string; label: string; color?: string }> = [
    { type: 0, id: spaceId, label: '@everyone' },
    ...channel.overwrites
      .filter((o) => !(o.type === 0 && o.id === spaceId))
      .map((o) =>
        o.type === 0
          ? { type: 0 as const, id: o.id, label: data.roles.find((r) => r.id === o.id)?.name ?? 'deleted role', color: roleColorHex(data.roles.find((r) => r.id === o.id)?.color ?? 0) }
          : { type: 1 as const, id: o.id, label: memberDisplay(o.id, data, users).name },
      ),
  ];
  const current: Overwrite = channel.overwrites.find((o) => target && o.type === target.type && o.id === target.id) ?? { type: target?.type ?? 0, id: target?.id ?? spaceId, allow: NONE, deny: NONE };

  const setOw = (allow: bigint, deny: bigint) => target && run((b) => b.setOverwrite(channel.id, { type: target.type, id: target.id, allow, deny }));

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <IconBtn name="arrow-back" label="Back" onPress={close} color={S.text} />
        <Text numberOfLines={1} style={styles.title}>{isCat ? channel.name : `${kind === 'text' ? '#' : ''}${channel.name}`}<Text style={styles.sub}>  {isCat ? 'Category settings' : 'Channel settings'}</Text></Text>
      </View>
      <View style={styles.tabs}>
        {(['overview', 'permissions'] as const).map((t) => (
          <Hoverable key={t} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabOn]} accessibilityLabel={t}>
            <Text style={[styles.tabText, tab === t && { color: S.text }]}>{t === 'overview' ? 'Overview' : 'Permissions'}</Text>
          </Hoverable>
        ))}
      </View>
      <Backdrop intensity={0.9} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {tab === 'overview' && (
          <View style={{ gap: 14 }}>
            <Field label={isCat ? 'Category name' : 'Channel name'} value={name} onChangeText={setName} editable={canEdit} maxLength={100} />
            {!isCat && <Field label="Topic" value={topic} onChangeText={setTopic} editable={canEdit} multiline maxLength={1024} placeholder="Let everyone know how to use this channel" />}
            {dirty && canEdit && <Button title="Save Changes" onPress={() => run((b) => b.updateChannel(channel.id, { name, topic }), 'Saved')} style={{ alignSelf: 'flex-start' }} />}
            {kind === 'text' && channel.type !== 'forum' && (
              <View style={{ gap: 8 }}>
                <SectionLabel>Slowmode</SectionLabel>
                <Text style={styles.muted}>Members can send one message per interval (Manage Messages bypasses).</Text>
                <View style={styles.chips}>
                  {SLOWMODES.map((s) => (
                    <Hoverable key={s} disabled={!canEdit} onPress={() => run((b) => b.updateChannel(channel.id, { slowmodeSec: s }))} style={[styles.chip, (channel.slowmodeSec ?? 0) === s && styles.chipOn]} accessibilityLabel={`Slowmode ${slowLabel(s)}`}>
                      <Text style={[styles.chipText, (channel.slowmodeSec ?? 0) === s && { color: S.accentLight }]}>{slowLabel(s)}</Text>
                    </Hoverable>
                  ))}
                </View>
              </View>
            )}
            {kind === 'text' && <ToggleRow title="Age-Restricted Channel" description="Members must confirm they are 18+ to view." value={!!channel.nsfw} disabled={!canEdit} onChange={(nsfw) => run((b) => b.updateChannel(channel.id, { nsfw }))} />}
            {channel.type === 'forum' && <ToggleRow title="Require tags" description="Posts must include at least one tag." value={!!channel.requireTag} disabled={!canEdit} onChange={(requireTag) => run((b) => b.updateChannel(channel.id, { requireTag }))} />}
            {kind === 'voice' && (
              <View style={{ gap: 8 }}>
                <SectionLabel>User limit</SectionLabel>
                <View style={styles.chips}>
                  {[0, 2, 4, 5, 8, 10, 25, 99].map((n) => (
                    <Hoverable key={n} disabled={!canEdit} onPress={() => run((b) => b.updateChannel(channel.id, { userLimit: n }))} style={[styles.chip, (channel.userLimit ?? 0) === n && styles.chipOn]} accessibilityLabel={`Limit ${n}`}>
                      <Text style={[styles.chipText, (channel.userLimit ?? 0) === n && { color: S.accentLight }]}>{n === 0 ? '∞' : n}</Text>
                    </Hoverable>
                  ))}
                </View>
                <SectionLabel>Bitrate</SectionLabel>
                <View style={styles.chips}>
                  {[32000, 64000, 96000].map((n) => (
                    <Hoverable key={n} disabled={!canEdit} onPress={() => run((b) => b.updateChannel(channel.id, { bitrate: n }))} style={[styles.chip, (channel.bitrate ?? 64000) === n && styles.chipOn]} accessibilityLabel={`${n / 1000} kbps`}>
                      <Text style={[styles.chipText, (channel.bitrate ?? 64000) === n && { color: S.accentLight }]}>{n / 1000} kbps</Text>
                    </Hoverable>
                  ))}
                </View>
              </View>
            )}
          </View>
        )}

        {tab === 'permissions' && (
          <View style={{ gap: 14 }}>
            {!isCat && parent && (
              <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
                <Ico name={channel.synced ? 'sync' : 'git-compare-outline'} size={18} color={channel.synced ? S.success : S.warning} />
                <Text style={[styles.muted, { flex: 1 }]}>{channel.synced ? `Permissions synced with category: ${parent.name}` : `Not synced with ${parent.name}.`}</Text>
                {!channel.synced && canPerms && <Button title="Sync Now" small onPress={() => run((b) => b.syncWithCategory(channel.id), 'Synced')} />}
              </View>
            )}
            <View style={styles.card}>
              <ToggleRow
                title={isCat ? 'Private Category' : 'Private Channel'}
                description="Only selected roles or members can view it."
                value={isPrivate}
                disabled={!canPerms}
                onChange={(v) => {
                  const a = everyoneOw?.allow ?? NONE;
                  const d = everyoneOw?.deny ?? NONE;
                  run((b) => b.setOverwrite(channel.id, { type: 0, id: spaceId, allow: v ? a & ~P.VIEW_CHANNEL : a, deny: v ? d | P.VIEW_CHANNEL : d & ~P.VIEW_CHANNEL }));
                }}
              />
            </View>
            <View style={[isWide ? { flexDirection: 'row', gap: 16 } : { gap: 12 }]}>
              <View style={[isWide ? { width: 220 } : null, { gap: 4 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <SectionLabel style={{ flex: 1 }}>Roles / Members</SectionLabel>
                  {canPerms && <IconBtn name="add-circle" label="Add role or member" onPress={() => setAddOpen(true)} color={S.success} />}
                </View>
                {targets.map((t) => (
                  <Hoverable key={t.type + t.id} onPress={() => setTarget({ type: t.type, id: t.id })} style={[styles.target, target?.id === t.id && target?.type === t.type && styles.targetOn]} accessibilityLabel={t.label}>
                    {t.type === 1 ? <Avatar id={t.id} name={t.label} size={20} /> : <Ico name="shield" size={16} color={t.color ?? S.text3} />}
                    <Text numberOfLines={1} style={[styles.targetText, t.color ? { color: t.color } : null]}>{t.label}</Text>
                  </Hoverable>
                ))}
              </View>
              <View style={{ flex: 1 }}>
                {target && (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <Text style={styles.h2}>{targets.find((t) => t.id === target.id && t.type === target.type)?.label ?? ''}</Text>
                      <View style={{ flex: 1 }} />
                      {!(target.type === 0 && target.id === spaceId) && canPerms && (
                        <Button title="Remove" kind="ghost" small icon="trash-outline" onPress={() => { run((b) => b.removeOverwrite(channel.id, target.type, target.id)); setTarget({ type: 0, id: spaceId }); }} />
                      )}
                    </View>
                    <Text style={styles.muted}>✕ deny · — inherit from roles/category · ✓ allow</Text>
                    <OverwriteList allow={current.allow} deny={current.deny} onChange={setOw} grantable={canPerms ? basePerms : NONE} kind={kind} />
                  </>
                )}
              </View>
            </View>
          </View>
        )}
      </ScrollView>

      <Sheet visible={addOpen} onClose={() => setAddOpen(false)} title="Add roles or members">
        <SectionLabel>Roles</SectionLabel>
        {data.roles.filter((r) => r.id !== spaceId && !channel.overwrites.some((o) => o.type === 0 && o.id === r.id)).sort((a, b) => b.position - a.position).map((r) => (
          <Hoverable key={r.id} onPress={() => { run((b) => b.setOverwrite(channel.id, { type: 0, id: r.id, allow: isPrivate ? P.VIEW_CHANNEL : NONE, deny: NONE })); setTarget({ type: 0, id: r.id }); setAddOpen(false); }} style={styles.target} accessibilityLabel={r.name}>
            <Ico name="shield" size={16} color={roleColorHex(r.color) ?? S.text3} />
            <Text style={[styles.targetText, { color: roleColorHex(r.color) ?? S.text }]}>{r.name}</Text>
          </Hoverable>
        ))}
        <SectionLabel>Members</SectionLabel>
        {data.members.filter((m) => !channel.overwrites.some((o) => o.type === 1 && o.id === m.userId)).map((m) => {
          const d = memberDisplay(m.userId, data, users);
          return (
            <Hoverable key={m.userId} onPress={() => { run((b) => b.setOverwrite(channel.id, { type: 1, id: m.userId, allow: isPrivate ? P.VIEW_CHANNEL : NONE, deny: NONE })); setTarget({ type: 1, id: m.userId }); setAddOpen(false); }} style={styles.target} accessibilityLabel={d.name}>
              <Avatar id={m.userId} name={d.name} size={22} />
              <Text style={styles.targetText}>{d.name}</Text>
            </Hoverable>
          );
        })}
      </Sheet>
      <Toasts />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  root: { flex: 1, backgroundColor: S.bg2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 60, backgroundColor: S.header },
  title: { flex: 1, color: S.text, fontSize: 17, fontWeight: '800' },
  sub: { color: S.text3, fontSize: 13, fontWeight: '500' },
  tabs: { flexDirection: 'row', gap: 4, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: S.border, backgroundColor: S.header, zIndex: 2 },
  tab: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: S.accent },
  tabText: { color: S.text2, fontWeight: '700', fontSize: 14 },
  body: { padding: 18, gap: 14, maxWidth: 900, width: '100%', alignSelf: 'center', paddingBottom: 60 },
  muted: { color: S.text3, fontSize: 13, lineHeight: 18 },
  h2: { color: S.text, fontSize: 16, fontWeight: '800' },
  card: { padding: 14, borderRadius: 18, backgroundColor: S.card2, borderWidth: 1, borderColor: S.border },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  chipOn: { backgroundColor: S.active, borderColor: S.activeBorder },
  chipText: { color: S.text2, fontWeight: '700', fontSize: 13 },
  target: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  targetOn: { backgroundColor: S.active, borderColor: S.activeBorder },
  targetText: { color: S.text, fontWeight: '600', fontSize: 14, flexShrink: 1 },
}));
