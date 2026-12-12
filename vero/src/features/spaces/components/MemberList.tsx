/**
 * Member list grouped by hoisted roles → Online → Offline, plus the member profile sheet
 * with roles editing and moderation (kick / ban / timeout / voice controls).
 */
import React, { useMemo, useState } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import dayjs from 'dayjs';
import { useSpacesPrefs } from '../stores/useSpacesPrefs';
import * as Clipboard from './clipboard';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useBasePerms, useMyId, useMyMember, usePermContext, useSpace, useSpaceData } from '../stores/selectors';
import { hoistRole } from '../permissions/resolve';
import { canManageRole, canModerate } from '../permissions/hierarchy';
import { has, P } from '../permissions/bits';
import type { Member } from '../models';
import { roleColorHex } from '../models';
import { Avatar, Button, Field, Hoverable, Ico, MenuItem, SectionLabel, Sheet, spacesStyles, useS } from './ui';
import { NicknameSheet } from './sheets';

export function MemberList({ spaceId, onPressUser, style }: { spaceId: string; onPressUser: (userId: string) => void; style?: any }) {
  const S = useS();
  const styles = useStyles();
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const speaking = useSpacesStore((s) => s.speaking);
  const space = useSpace(spaceId);

  const sections = useMemo(() => {
    const groups = new Map<string, { title: string; color?: string; position: number; data: Member[] }>();
    for (const m of data.members) {
      const u = users[m.userId];
      const online = (u?.status ?? 'offline') !== 'offline';
      let key = online ? '__online' : '__offline';
      let title = online ? 'Online' : 'Offline';
      let position = online ? -1 : -2;
      let color: string | undefined;
      if (online) {
        const hr = hoistRole(m, data.roles);
        if (hr) {
          key = hr.id;
          title = hr.name;
          position = hr.position;
          color = roleColorHex(hr.color);
        }
      }
      if (!groups.has(key)) groups.set(key, { title, color, position, data: [] });
      groups.get(key)!.data.push(m);
    }
    const out = [...groups.values()].sort((a, b) => b.position - a.position);
    for (const g of out) g.data.sort((a, b) => memberDisplay(a.userId, data, users).name.localeCompare(memberDisplay(b.userId, data, users).name));
    return out.map((g) => ({ ...g, title: `${g.title} — ${g.data.length}` }));
  }, [data, users]);

  return (
    <View style={[styles.wrap, style]}>
      <SectionList
        sections={sections}
        keyExtractor={(m) => m.userId}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingVertical: 12 }}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderItem={({ item }) => {
          const u = users[item.userId];
          const d = memberDisplay(item.userId, data, users);
          const offline = (u?.status ?? 'offline') === 'offline';
          return (
            <Hoverable onPress={() => onPressUser(item.userId)} style={[styles.row, offline && { opacity: 0.4 }]} accessibilityLabel={d.name}>
              <Avatar id={item.userId} name={d.name} url={u?.avatarUrl} size={34} status={u?.status ?? 'offline'} speaking={!!speaking[item.userId]} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text numberOfLines={1} style={[styles.name, d.color ? { color: d.color } : null]}>{d.name}</Text>
                  {item.userId === space?.ownerId && <Ico name="ribbon" size={12} color={S.warning} accessibilityLabel="Owner" />}
                  {u?.isBot && <View style={styles.bot}><Text style={styles.botText}>APP</Text></View>}
                  {item.timedOutUntil && new Date(item.timedOutUntil) > new Date() && <Ico name="time" size={12} color={S.danger} />}
                </View>
                {u?.activity && !offline ? <Text numberOfLines={1} style={styles.activity}>{u.activity}</Text> : null}
              </View>
            </Hoverable>
          );
        }}
      />
    </View>
  );
}

const TIMEOUTS = [{ l: '60 sec', s: 60 }, { l: '5 min', s: 300 }, { l: '10 min', s: 600 }, { l: '1 hour', s: 3600 }, { l: '1 day', s: 86400 }, { l: '1 week', s: 604800 }];

export function MemberSheet({ spaceId, userId, onClose, onMessage }: { spaceId: string; userId: string | null; onClose: () => void; onMessage?: (userId: string) => void }) {
  const S = useS();
  const devMode = useSpacesPrefs((p) => p.developerMode);
  const styles = useStyles();
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const run = useSpacesStore((s) => s.run);
  const ctx = usePermContext(spaceId);
  const actor = useMyMember(spaceId);
  const perms = useBasePerms(spaceId);
  const meId = useMyId();
  const space = useSpace(spaceId);
  const [mode, setMode] = useState<null | 'roles' | 'timeout' | 'kick' | 'ban' | 'nick'>(null);
  const [reason, setReason] = useState('');
  const [purge, setPurge] = useState(0);
  const member = data.members.find((m) => m.userId === userId);
  const user = userId ? users[userId] : undefined;
  const voice = data.voiceStates.find((v) => v.userId === userId);
  if (!userId || !ctx) return null;
  const d = memberDisplay(userId, data, users);
  const roles = data.roles.filter((r) => member?.roleIds.includes(r.id)).sort((a, b) => b.position - a.position);
  const assignable = data.roles.filter((r) => r.id !== spaceId).sort((a, b) => b.position - a.position);
  const can = (flag: bigint) => canModerate(actor, member, flag, ctx);
  const canRoles = has(perms, P.MANAGE_ROLES) || assignable.some((r) => r.selfAssignable && userId === meId);
  const close = () => {
    setMode(null);
    setReason('');
    onClose();
  };
  const timedOut = !!member?.timedOutUntil && new Date(member.timedOutUntil) > new Date();

  return (
    <>
      <Sheet visible={!!userId && mode !== 'nick'} onClose={close}>
        <View style={styles.banner}>
          <View style={[styles.bannerBg, { backgroundColor: d.color ?? space?.accent ?? S.accent }]} />
          <Avatar id={userId} name={d.name} url={user?.avatarUrl} size={84} status={user?.status ?? 'offline'} style={styles.bigAvatar} />
        </View>
        <View style={styles.card}>
          <Text style={[styles.bigName]}>{d.name}</Text>
          <Text style={styles.username}>@{user?.username}{member?.nickname ? ` · ${user?.displayName}` : ''}</Text>
          {user?.activity ? <Text style={styles.activityBig}>{user.activity}</Text> : null}
          {member && <Text style={styles.joined}>Member since {dayjs(member.joinedAt).format('MMM D, YYYY')}</Text>}
          {timedOut && <Text style={[styles.joined, { color: S.danger }]}>Timed out until {dayjs(member!.timedOutUntil).format('MMM D, h:mm A')}</Text>}
        </View>

        <View style={{ gap: 8 }}>
          <SectionLabel>Roles</SectionLabel>
          <View style={styles.roleWrap}>
            {roles.map((r) => (
              <View key={r.id} style={styles.roleChip}>
                <View style={[styles.roleDot, { backgroundColor: roleColorHex(r.color) ?? S.text3 }]} />
                <Text style={styles.roleText}>{r.icon ? r.icon + ' ' : ''}{r.name}</Text>
              </View>
            ))}
            {canRoles && (
              <Hoverable onPress={() => setMode(mode === 'roles' ? null : 'roles')} style={[styles.roleChip, { borderStyle: 'dashed' }]} accessibilityLabel="Edit roles">
                <Ico name={mode === 'roles' ? 'chevron-up' : 'add'} size={14} color={S.text2} />
                <Text style={styles.roleText}>{mode === 'roles' ? 'Done' : 'Add role'}</Text>
              </Hoverable>
            )}
            {!roles.length && !canRoles && <Text style={styles.joined}>No roles</Text>}
          </View>
          {mode === 'roles' && member && (
            <View style={styles.rolePicker}>
              {assignable.map((r) => {
                const on = member.roleIds.includes(r.id);
                const allowed = canManageRole(actor, r, ctx) || (r.selfAssignable && userId === meId);
                return (
                  <Hoverable key={r.id} disabled={!allowed} onPress={() => run((b) => b.setMemberRoles(spaceId, userId, on ? member.roleIds.filter((x) => x !== r.id) : [...member.roleIds, r.id]))} style={styles.pickRow} accessibilityLabel={r.name}>
                    <View style={[styles.roleDot, { backgroundColor: roleColorHex(r.color) ?? S.text3 }]} />
                    <Text style={[styles.roleText, { flex: 1 }]}>{r.icon ? r.icon + ' ' : ''}{r.name}</Text>
                    {!allowed && <Ico name="lock-closed" size={13} color={S.text3} />}
                    <Ico name={on ? 'checkbox' : 'square-outline'} size={19} color={on ? S.accentLight : S.text3} />
                  </Hoverable>
                );
              })}
            </View>
          )}
        </View>

        {userId !== meId && onMessage && <Button title="Message" icon="chatbubble" kind="secondary" onPress={() => { close(); onMessage(userId); }} />}

        <View>
          {(userId === meId ? has(perms, P.CHANGE_NICKNAME) : can(P.MANAGE_NICKNAMES)) && <MenuItem icon="create-outline" label="Change Nickname" onPress={() => setMode('nick')} />}
          {devMode && <MenuItem icon="copy-outline" label="Copy User ID" onPress={async () => { await Clipboard.setString(userId ?? ''); useSpacesStore.getState().toast('User ID copied', 'success'); }} />}
          {voice && has(perms, P.MUTE_MEMBERS) && userId !== meId && (
            <MenuItem icon={voice.serverMute ? 'mic' : 'mic-off'} label={voice.serverMute ? 'Server Unmute' : 'Server Mute'} onPress={() => run((b) => b.moderateVoice(spaceId, userId, { serverMute: !voice.serverMute }))} />
          )}
          {voice && has(perms, P.DEAFEN_MEMBERS) && userId !== meId && (
            <MenuItem icon="volume-mute-outline" label={voice.serverDeaf ? 'Server Undeafen' : 'Server Deafen'} onPress={() => run((b) => b.moderateVoice(spaceId, userId, { serverDeaf: !voice.serverDeaf }))} />
          )}
          {voice && has(perms, P.MOVE_MEMBERS) && userId !== meId && (
            <MenuItem icon="log-out-outline" label="Disconnect from Voice" danger onPress={() => run((b) => b.moderateVoice(spaceId, userId, { moveTo: null }))} />
          )}
          {can(P.MODERATE_MEMBERS) && (
            timedOut
              ? <MenuItem icon="time-outline" label="Remove Timeout" onPress={() => run((b) => b.timeoutMember(spaceId, userId, null), 'Timeout removed')} />
              : <MenuItem icon="time-outline" label={`Timeout ${d.name}`} danger onPress={() => setMode(mode === 'timeout' ? null : 'timeout')} />
          )}
          {mode === 'timeout' && (
            <View style={styles.modBox}>
              <Text style={styles.modHint}>Timed out members can read but can’t chat, react, or speak.</Text>
              <View style={styles.chips}>
                {TIMEOUTS.map((t) => (
                  <Hoverable key={t.s} onPress={async () => { await run((b) => b.timeoutMember(spaceId, userId, new Date(Date.now() + t.s * 1000).toISOString(), reason), `Timed out for ${t.l}`); setMode(null); }} style={styles.chip} accessibilityLabel={t.l}>
                    <Text style={styles.chipText}>{t.l}</Text>
                  </Hoverable>
                ))}
              </View>
            </View>
          )}
          {can(P.KICK_MEMBERS) && <MenuItem icon="exit-outline" label={`Kick ${d.name}`} danger onPress={() => setMode(mode === 'kick' ? null : 'kick')} />}
          {mode === 'kick' && (
            <View style={styles.modBox}>
              <Field placeholder="Reason (optional, shows in audit log)" value={reason} onChangeText={setReason} />
              <Button title="Kick" kind="danger" small onPress={async () => { await run((b) => b.kickMember(spaceId, userId, reason), `${d.name} was kicked`); close(); }} />
            </View>
          )}
          {can(P.BAN_MEMBERS) && <MenuItem icon="hammer-outline" label={`Ban ${d.name}`} danger onPress={() => setMode(mode === 'ban' ? null : 'ban')} />}
          {mode === 'ban' && (
            <View style={styles.modBox}>
              <Field placeholder="Reason (optional)" value={reason} onChangeText={setReason} />
              <Text style={styles.modHint}>Delete message history</Text>
              <View style={styles.chips}>
                {[{ l: "Don't delete", s: 0 }, { l: '1 hour', s: 3600 }, { l: '24 hours', s: 86400 }, { l: '7 days', s: 604800 }].map((o) => (
                  <Hoverable key={o.s} onPress={() => setPurge(o.s)} style={[styles.chip, purge === o.s && styles.chipOn]} accessibilityLabel={o.l}>
                    <Text style={[styles.chipText, purge === o.s && { color: S.accentLight }]}>{o.l}</Text>
                  </Hoverable>
                ))}
              </View>
              <Button title="Ban" kind="danger" small onPress={async () => { await run((b) => b.banMember(spaceId, userId, { reason, purgeSeconds: purge }), `${d.name} was banned`); close(); }} />
            </View>
          )}
        </View>
      </Sheet>
      <NicknameSheet visible={mode === 'nick'} onClose={() => setMode(null)} spaceId={spaceId} userId={userId} />
    </>
  );
}

const useStyles = spacesStyles((S) => ({
  wrap: { width: 256, backgroundColor: S.bg1 },
  section: { color: S.text3, fontSize: 10.5, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, marginHorizontal: 8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12 },
  name: { color: S.text2, fontSize: 14.5, fontWeight: '600', flexShrink: 1 },
  activity: { color: S.text3, fontSize: 12 },
  bot: { backgroundColor: S.violet, borderRadius: 5, paddingHorizontal: 5 },
  botText: { color: S.onDanger, fontSize: 9, fontWeight: '900' },
  banner: { height: 110, marginHorizontal: -16, marginTop: -16 },
  bannerBg: { height: 70, opacity: 0.9 },
  bigAvatar: { position: 'absolute', left: 16, top: 26, borderRadius: 48, borderWidth: 6, borderColor: S.bg1, width: 96, height: 96 },
  card: { backgroundColor: S.card, borderRadius: 18, padding: 14, gap: 3, marginTop: 6, borderWidth: 1, borderColor: S.activeBorder },
  bigName: { color: S.text, fontSize: 21, fontWeight: '800' },
  username: { color: S.text2, fontSize: 14 },
  activityBig: { color: S.text, fontSize: 13.5, marginTop: 6 },
  joined: { color: S.text3, fontSize: 12.5, marginTop: 4 },
  roleWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  roleChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  roleDot: { width: 11, height: 11, borderRadius: 6 },
  roleText: { color: S.text, fontSize: 13, fontWeight: '600' },
  rolePicker: { backgroundColor: S.card2, borderRadius: 16, padding: 6, borderWidth: 1, borderColor: S.border },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 9, borderRadius: 12 },
  modBox: { gap: 10, padding: 12, marginHorizontal: 4, borderRadius: 16, backgroundColor: S.dangerTint, borderWidth: 1, borderColor: S.danger },
  modHint: { color: S.text2, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  chipOn: { backgroundColor: S.danger, borderColor: S.danger },
  chipText: { color: S.text2, fontWeight: '700', fontSize: 13 },
}));
