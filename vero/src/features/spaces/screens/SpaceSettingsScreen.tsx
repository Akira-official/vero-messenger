/**
 * Space Settings — Overview, Roles (hierarchy + editor), Members, Invites, Bans,
 * Guardian (automod), Audit Log, Delete. Sidebar layout on desktop, list→detail on phones.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import dayjs from 'dayjs';
import { inviteUrl } from '../utils/links';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useBasePerms, useMyMember, usePermContext, useSpace, useSpaceData } from '../stores/selectors';
import { has, NONE, P } from '../permissions/bits';
import { computeBasePermissions, computeChannelPermissions } from '../permissions/resolve';
import { canManageRole } from '../permissions/hierarchy';
import type { AuditEntry, Ban, GuardianRule, Invite, Role } from '../models';
import { roleColorHex } from '../models';
import { SPACE_ACCENTS } from '../templates';
import { generateUUID } from '../../../shared/utils/uuid';
import { Avatar, Backdrop, Button, ChannelIcon, EmptyState, Field, Hoverable, Ico, IconBtn, Pill, SectionLabel, Sheet, SpaceIcon, StatusPill, Toasts, ToggleRow, glass, spacesStyles, useLayout, useS } from '../components/ui';
import { RolePermissionList } from '../components/PermissionEditor';
import { MemberSheet } from '../components/MemberList';
import * as Clipboard from '../components/clipboard';

type Section = 'overview' | 'roles' | 'members' | 'invites' | 'bans' | 'guardian' | 'audit' | 'delete';

const ROLE_COLORS = [0xd6a657, 0xe7bd72, 0xe0694a, 0xc98a6b, 0x86c09f, 0x5e8f6f, 0x8fa7c0, 0x6f86b5, 0xa98bb5, 0xb5838f, 0x9c5b43, 0x7a8a5a, 0x2f8f8f, 0xbfb08a, 0xa9a595, 0];

export function SpaceSettingsScreen() {
  const S = useS();
  const styles = useStyles();
  const { spaceId } = useLocalSearchParams<{ spaceId: string }>();
  const insets = useSafeAreaInsets();
  const { isWide } = useLayout();
  const space = useSpace(spaceId);
  const perms = useBasePerms(spaceId);
  const me = useMyMember(spaceId);
  const [section, setSection] = useState<Section | null>(isWide ? 'overview' : null);

  if (!space) return <View style={styles.root}><EmptyState icon="alert-circle-outline" title="Space not found" /></View>;
  const isOwner = space.ownerId === me?.userId;
  const nav: Array<{ key: Section; label: string; icon: string; show: boolean; danger?: boolean }> = [
    { key: 'overview', label: 'Overview', icon: 'information-circle-outline', show: true },
    { key: 'roles', label: 'Roles', icon: 'shield-half-outline', show: true },
    { key: 'members', label: 'Members', icon: 'people-outline', show: true },
    { key: 'invites', label: 'Invites', icon: 'link-outline', show: has(perms, P.MANAGE_SPACE) || has(perms, P.CREATE_INVITE) },
    { key: 'guardian', label: 'Guardian AutoMod', icon: 'shield-checkmark-outline', show: has(perms, P.MANAGE_SPACE) },
    { key: 'bans', label: 'Bans', icon: 'hammer-outline', show: has(perms, P.BAN_MEMBERS) },
    { key: 'audit', label: 'Audit Log', icon: 'list-outline', show: has(perms, P.VIEW_AUDIT_LOG) },
    { key: 'delete', label: 'Delete Space', icon: 'trash-outline', show: isOwner, danger: true },
  ];
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/spaces' as any));

  const Nav = (
    <ScrollView style={isWide ? styles.nav : { flex: 1 }} contentContainerStyle={{ padding: 12, gap: 2 }}>
      <View style={styles.navHead}>
        <SpaceIcon name={space.name} url={space.iconUrl} accent={space.accent} size={38} active />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={styles.navTitle}>{space.name}</Text>
          {space.mode === 'private' ? <StatusPill text="E2EE ACTIVE" /> : <StatusPill text="COMMUNITY" color={S.accentLight} />}
        </View>
      </View>
      {nav.filter((n) => n.show).map((n) => (
        <Hoverable key={n.key} onPress={() => setSection(n.key)} style={[styles.navItem, section === n.key && styles.navItemOn]} accessibilityLabel={n.label}>
          <Ico name={n.icon} size={18} color={n.danger ? S.danger : section === n.key ? S.text : S.text2} />
          <Text style={[styles.navText, n.danger && { color: S.danger }, section === n.key && { color: S.text }]}>{n.label}</Text>
          {!isWide && <Ico name="chevron-forward" size={16} color={S.text3} style={{ marginLeft: 'auto' }} />}
        </Hoverable>
      ))}
    </ScrollView>
  );

  const Content = section && (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {section === 'overview' && <Overview spaceId={spaceId} />}
      {section === 'roles' && <Roles spaceId={spaceId} />}
      {section === 'members' && <Members spaceId={spaceId} />}
      {section === 'invites' && <Invites spaceId={spaceId} />}
      {section === 'guardian' && <Guardian spaceId={spaceId} />}
      {section === 'bans' && <Bans spaceId={spaceId} />}
      {section === 'audit' && <Audit spaceId={spaceId} />}
      {section === 'delete' && <DeleteSpace spaceId={spaceId} />}
    </ScrollView>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        {!isWide && section ? <IconBtn name="arrow-back" label="Back" onPress={() => setSection(null)} color={S.text} /> : null}
        <Text style={styles.topTitle}>{section && !isWide ? nav.find((n) => n.key === section)?.label : 'Space Settings'}</Text>
        <IconBtn name="close" label="Close settings" onPress={close} color={S.text} />
      </View>
      <Backdrop intensity={0.9} />
      {isWide ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {Nav}
          <View style={{ flex: 1 }}>{Content}</View>
        </View>
      ) : section ? Content : Nav}
      <Toasts />
    </View>
  );
}

// ── Overview ────────────────────────────────────────────────────────────────
function Overview({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const space = useSpace(spaceId)!;
  const data = useSpaceData(spaceId);
  const perms = useBasePerms(spaceId);
  const run = useSpacesStore((s) => s.run);
  const [name, setName] = useState(space.name);
  const [desc, setDesc] = useState(space.description ?? '');
  const can = has(perms, P.MANAGE_SPACE);
  const dirty = name !== space.name || desc !== (space.description ?? '');
  const textChannels = data.channels.filter((c) => c.type === 'text');
  return (
    <View style={{ gap: 16 }}>
      <Text style={styles.h1}>Space Overview</Text>
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <SpaceIcon name={name} url={space.iconUrl} accent={space.accent} size={80} active />
        <View style={{ flex: 1, gap: 8 }}>
          <SectionLabel>Accent color</SectionLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {SPACE_ACCENTS.map((c) => (
              <Hoverable key={c} disabled={!can} onPress={() => run((b) => b.updateSpace(spaceId, { accent: c }))} style={[styles.swatch, { backgroundColor: c }, space.accent === c && styles.swatchOn]} accessibilityLabel={`Accent ${c}`} />
            ))}
          </View>
        </View>
      </View>
      <Field label="Space name" value={name} onChangeText={setName} editable={can} maxLength={100} />
      <Field label="Description" value={desc} onChangeText={setDesc} editable={can} multiline maxLength={1000} placeholder="What is this Space about?" />
      {dirty && <Button title="Save Changes" onPress={() => run((b) => b.updateSpace(spaceId, { name, description: desc }), 'Saved')} />}
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ico name={space.mode === 'private' ? 'lock-closed' : 'globe-outline'} size={18} color={space.mode === 'private' ? S.success : S.accentLight} />
          <Text style={styles.h2}>{space.mode === 'private' ? 'Private Space — end-to-end encrypted' : 'Community Space'}</Text>
        </View>
        <Text style={styles.muted}>
          {space.mode === 'private'
            ? 'Messages, files and voice are encrypted on members’ devices. Vero servers only see who is a member and which channels exist.'
            : 'Messages are encrypted in transit and at rest but readable by Vero’s servers, which enables search, Guardian and Discover.'}
        </Text>
        {space.mode === 'community' && (
          <ToggleRow title="List in Discover" description="Anyone can find and join this Space." value={space.isDiscoverable} disabled={!can} onChange={(v) => run((b) => b.updateSpace(spaceId, { isDiscoverable: v }))} />
        )}
      </View>
      <SectionLabel>System messages channel</SectionLabel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {textChannels.map((c) => (
          <Hoverable key={c.id} disabled={!can} onPress={() => run((b) => b.updateSpace(spaceId, { systemChannelId: c.id }))} style={[styles.chip, space.systemChannelId === c.id && styles.chipOn]} accessibilityLabel={c.name}>
            <Text style={[styles.chipText, space.systemChannelId === c.id && { color: S.accentLight }]}># {c.name}</Text>
          </Hoverable>
        ))}
      </View>
      <SectionLabel>Default notifications</SectionLabel>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[{ v: 0 as const, l: 'All messages' }, { v: 1 as const, l: 'Only @mentions' }].map((o) => (
          <Hoverable key={o.v} disabled={!can} onPress={() => run((b) => b.updateSpace(spaceId, { defaultNotifications: o.v }))} style={[styles.chip, space.defaultNotifications === o.v && styles.chipOn]} accessibilityLabel={o.l}>
            <Text style={[styles.chipText, space.defaultNotifications === o.v && { color: S.accentLight }]}>{o.l}</Text>
          </Hoverable>
        ))}
      </View>
    </View>
  );
}

// ── Roles ───────────────────────────────────────────────────────────────────
function Roles({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const data = useSpaceData(spaceId);
  const ctx = usePermContext(spaceId)!;
  const me = useMyMember(spaceId);
  const perms = useBasePerms(spaceId);
  const run = useSpacesStore((s) => s.run);
  const [editing, setEditing] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const roles = useMemo(() => data.roles.filter((r) => r.id !== spaceId).sort((a, b) => b.position - a.position), [data.roles, spaceId]);
  const everyone = data.roles.find((r) => r.id === spaceId);
  const canManage = has(perms, P.MANAGE_ROLES);

  if (editing) {
    const role = data.roles.find((r) => r.id === editing);
    if (role) return <RoleEditor spaceId={spaceId} role={role} onBack={() => setEditing(null)} />;
  }

  const move = async (idx: number, dir: -1 | 1) => {
    const ids = roles.map((r) => r.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    await run((b) => b.reorderRoles(spaceId, ids));
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={styles.h1}>Roles</Text>
      <Text style={styles.muted}>Use roles to group members and assign permissions. Members use the color of the highest role they have. Roles higher in the list can manage roles below them.</Text>
      {everyone && (
        <Hoverable onPress={() => setEditing(everyone.id)} style={styles.everyoneCard} accessibilityLabel="Default permissions">
          <Ico name="people" size={22} color={S.text2} />
          <View style={{ flex: 1 }}>
            <Text style={styles.h2}>Default Permissions</Text>
            <Text style={styles.muted}>@everyone · applies to all Space members</Text>
          </View>
          <Ico name="chevron-forward" size={18} color={S.text3} />
        </Hoverable>
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Field placeholder="Search roles" value={q} onChangeText={setQ} /></View>
        {canManage && <Button title="Create Role" icon="add" onPress={async () => { const r = await run((b) => b.createRole(spaceId, { name: 'new role', color: ROLE_COLORS[Math.floor(Math.random() * 10)] })); if (r) setEditing(r.id); }} />}
      </View>
      <View style={styles.table}>
        <View style={styles.tableHead}>
          <Text style={[styles.th, { flex: 1 }]}>ROLES — {roles.length}</Text>
          <Text style={[styles.th, { width: 80, textAlign: 'center' }]}>MEMBERS</Text>
          <View style={{ width: 80 }} />
        </View>
        {roles.filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase())).map((r, idx) => {
          const editable = canManageRole(me, r, ctx);
          const count = data.members.filter((m) => m.roleIds.includes(r.id)).length;
          return (
            <Hoverable container key={r.id} onPress={() => setEditing(r.id)} style={styles.roleRow} accessibilityLabel={`Edit ${r.name}`}>
              <Ico name="shield" size={18} color={roleColorHex(r.color) ?? S.text3} />
              <Text style={[styles.roleName, { color: roleColorHex(r.color) ?? S.text }]} numberOfLines={1}>{r.icon ? r.icon + ' ' : ''}{r.name}</Text>
              {r.hoist && <Pill text="Shown separately" color={S.text2} />}
              {!editable && <Ico name="lock-closed" size={13} color={S.text3} accessibilityLabel="Above your highest role" />}
              <Text style={styles.count}><Ico name="person" size={12} /> {count}</Text>
              <View style={styles.reorder}>
                <IconBtn name="chevron-up" size={16} label="Move up" disabled={!editable || idx === 0 || !canManageRole(me, roles[idx - 1], ctx)} onPress={() => move(idx, -1)} style={{ width: 32, height: 32 }} />
                <IconBtn name="chevron-down" size={16} label="Move down" disabled={!editable || idx === roles.length - 1} onPress={() => move(idx, 1)} style={{ width: 32, height: 32 }} />
              </View>
            </Hoverable>
          );
        })}
      </View>
    </View>
  );
}

function RoleEditor({ spaceId, role, onBack }: { spaceId: string; role: Role; onBack: () => void }) {
  const S = useS();
  const styles = useStyles();
  const ctx = usePermContext(spaceId)!;
  const me = useMyMember(spaceId);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const run = useSpacesStore((s) => s.run);
  const [tab, setTab] = useState<'display' | 'permissions' | 'members' | 'preview'>(role.id === spaceId ? 'permissions' : 'display');
  const [draft, setDraft] = useState(role);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  useEffect(() => setDraft(role), [role.id]);
  const isEveryone = role.id === spaceId;
  const editable = isEveryone ? has(computeBasePermissions(me, ctx), P.MANAGE_ROLES) : canManageRole(me, role, ctx);
  const grantable = computeBasePermissions(me, ctx);
  const dirty = draft.name !== role.name || draft.color !== role.color || draft.permissions !== role.permissions || draft.hoist !== role.hoist || draft.mentionable !== role.mentionable || draft.icon !== role.icon || !!draft.selfAssignable !== !!role.selfAssignable;
  const holders = data.members.filter((m) => m.roleIds.includes(role.id));

  // channel access preview for a hypothetical member with only this role
  const preview = useMemo(() => {
    const fake = { spaceId, userId: '__preview__', roleIds: isEveryone ? [] : [role.id], joinedAt: '' };
    const c2 = { ...ctx, roles: ctx.roles.map((r) => (r.id === role.id ? { ...r, permissions: draft.permissions } : r)) };
    return data.channels
      .filter((c) => c.type !== 'category' && !c.type.includes('thread'))
      .map((c) => ({ c, perms: computeChannelPermissions(fake, c, c2) }));
  }, [data.channels, ctx, draft.permissions, role.id]);

  const save = () => run((b) => b.updateRole(role.id, spaceId, { name: draft.name, color: draft.color, permissions: draft.permissions, hoist: draft.hoist, mentionable: draft.mentionable, icon: draft.icon, selfAssignable: draft.selfAssignable }), 'Role saved');

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <IconBtn name="arrow-back" label="Back to roles" onPress={onBack} color={S.text} />
        <Text style={styles.h1} numberOfLines={1}>Edit role — {isEveryone ? '@everyone' : role.name}</Text>
      </View>
      {!editable && <Text style={styles.warn}><Ico name="lock-closed" size={13} /> This role is at or above your highest role, so you can view it but not change it.</Text>}
      <View style={styles.tabs}>
        {(['display', 'permissions', 'members', 'preview'] as const).filter((t) => !(isEveryone && (t === 'display' || t === 'members'))).map((t) => (
          <Hoverable key={t} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabOn]} accessibilityLabel={t}>
            <Text style={[styles.tabText, tab === t && { color: S.text }]}>{t === 'preview' ? 'View as role' : t[0].toUpperCase() + t.slice(1)}{t === 'members' ? ` (${holders.length})` : ''}</Text>
          </Hoverable>
        ))}
      </View>

      {dirty && editable && (
        <View style={styles.saveBar}>
          <Text style={{ color: S.text, flex: 1, fontWeight: '600' }}>Careful — you have unsaved changes!</Text>
          <Button title="Reset" kind="ghost" small onPress={() => setDraft(role)} />
          <Button title="Save Changes" kind="success" small onPress={save} />
        </View>
      )}

      {tab === 'display' && (
        <View style={{ gap: 14 }}>
          <Field label="Role name" value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} editable={editable} maxLength={100} />
          <SectionLabel>Role color</SectionLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ROLE_COLORS.map((c) => (
              <Hoverable key={c} disabled={!editable} onPress={() => setDraft({ ...draft, color: c })} style={[styles.swatch, { backgroundColor: c ? roleColorHex(c) : S.bg3 }, draft.color === c && styles.swatchOn]} accessibilityLabel={c ? `Color ${roleColorHex(c)}` : 'No color'}>
                {!c ? <Ico name="ban" size={16} color={S.text3} /> : null}
              </Hoverable>
            ))}
          </View>
          <Field label="Role icon (emoji)" value={draft.icon ?? ''} onChangeText={(icon) => setDraft({ ...draft, icon: icon.slice(0, 4) || null })} editable={editable} placeholder="e.g. 🛡️" />
          <View style={styles.previewCard}>
            <Avatar id="preview" name="You" size={36} />
            <View>
              <Text style={{ color: roleColorHex(draft.color) ?? S.text, fontWeight: '800', fontSize: 15 }}>{data.members.length ? 'Member Name' : 'You'} {draft.icon}</Text>
              <Text style={styles.muted}>This is how names look with this role.</Text>
            </View>
          </View>
          <ToggleRow title="Display role members separately from online members" value={draft.hoist} disabled={!editable} onChange={(hoist) => setDraft({ ...draft, hoist })} />
          <ToggleRow title="Allow anyone to @mention this role" description="Members with “Mention @everyone” can always ping all roles." value={draft.mentionable} disabled={!editable} onChange={(mentionable) => setDraft({ ...draft, mentionable })} />
          <ToggleRow title="Self-assignable" description="Members can give themselves this role from their profile." value={!!draft.selfAssignable} disabled={!editable} onChange={(selfAssignable) => setDraft({ ...draft, selfAssignable })} />
          {editable && (confirmDelete ? (
            <View style={styles.dangerBox}>
              <Text style={styles.h2}>Delete “{role.name}”? Members will lose it.</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button title="Cancel" kind="secondary" small onPress={() => setConfirmDelete(false)} />
                <Button title="Delete Role" kind="danger" small onPress={async () => { await run((b) => b.deleteRole(role.id, spaceId), 'Role deleted'); onBack(); }} />
              </View>
            </View>
          ) : (
            <Button title="Delete Role" kind="secondary" icon="trash-outline" onPress={() => setConfirmDelete(true)} style={{ alignSelf: 'flex-start' }} />
          ))}
        </View>
      )}

      {tab === 'permissions' && (
        <RolePermissionList value={draft.permissions} onChange={(permissions) => editable && setDraft({ ...draft, permissions })} grantable={editable ? grantable : NONE} isEveryone={isEveryone} />
      )}

      {tab === 'members' && (
        <View style={{ gap: 8 }}>
          {editable && <Button title="Add Members" icon="person-add" kind="secondary" onPress={() => setAddOpen(true)} style={{ alignSelf: 'flex-start' }} />}
          {holders.length === 0 && <Text style={styles.muted}>No members have this role yet.</Text>}
          {holders.map((m) => {
            const d = memberDisplay(m.userId, data, users);
            return (
              <View key={m.userId} style={styles.memberRow}>
                <Avatar id={m.userId} name={d.name} size={30} url={users[m.userId]?.avatarUrl} />
                <Text style={[styles.h2, { flex: 1, fontSize: 14.5 }]}>{d.name}</Text>
                {editable && <IconBtn name="close-circle" label={`Remove ${d.name}`} onPress={() => run((b) => b.setMemberRoles(spaceId, m.userId, m.roleIds.filter((x) => x !== role.id)))} />}
              </View>
            );
          })}
          <Sheet visible={addOpen} onClose={() => setAddOpen(false)} title={`Add to ${role.name}`}>
            {data.members.filter((m) => !m.roleIds.includes(role.id)).map((m) => {
              const d = memberDisplay(m.userId, data, users);
              return (
                <Hoverable key={m.userId} onPress={() => run((b) => b.setMemberRoles(spaceId, m.userId, [...m.roleIds, role.id]))} style={styles.memberRow} accessibilityLabel={`Add ${d.name}`}>
                  <Avatar id={m.userId} name={d.name} size={30} url={users[m.userId]?.avatarUrl} />
                  <Text style={[styles.h2, { flex: 1, fontSize: 14.5 }]}>{d.name}</Text>
                  <Ico name="add-circle" size={22} color={S.success} />
                </Hoverable>
              );
            })}
          </Sheet>
        </View>
      )}

      {tab === 'preview' && (
        <View style={{ gap: 6 }}>
          <Text style={styles.muted}>Channels a member with {isEveryone ? 'no roles' : `only “${role.name}”`} would see (including unsaved changes):</Text>
          {preview.map(({ c, perms }) => {
            const view = has(perms, P.VIEW_CHANNEL);
            const send = has(perms, c.type === 'voice' || c.type === 'stage' ? P.CONNECT : P.SEND_MESSAGES);
            return (
              <View key={c.id} style={[styles.memberRow, !view && { opacity: 0.4 }]}>
                <ChannelIcon type={c.type} />
                <Text style={[styles.h2, { flex: 1, fontSize: 14 }]}>{c.name}</Text>
                <Pill text={!view ? 'Hidden' : send ? (c.type === 'voice' || c.type === 'stage' ? 'Can join' : 'Can chat') : 'Read-only'} color={!view ? S.text3 : send ? S.success : S.warning} />
              </View>
            );
          })}
        </View>
      )}

    </View>
  );
}

// ── Members ─────────────────────────────────────────────────────────────────
function Members({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const [q, setQ] = useState('');
  const [profile, setProfile] = useState<string | null>(null);
  const list = data.members
    .map((m) => ({ m, d: memberDisplay(m.userId, data, users) }))
    .filter(({ d, m }) => !q || d.name.toLowerCase().includes(q.toLowerCase()) || users[m.userId]?.username.includes(q.toLowerCase()))
    .sort((a, b) => a.d.name.localeCompare(b.d.name));
  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.h1}>Members — {data.members.length}</Text>
      <Field placeholder="Search members" value={q} onChangeText={setQ} />
      {list.map(({ m, d }) => (
        <Hoverable key={m.userId} onPress={() => setProfile(m.userId)} style={styles.memberRow} accessibilityLabel={d.name}>
          <Avatar id={m.userId} name={d.name} size={34} url={users[m.userId]?.avatarUrl} status={users[m.userId]?.status} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.h2, { fontSize: 14.5 }, d.color ? { color: d.color } : null]}>{d.name}</Text>
            <Text style={styles.muted}>Joined {dayjs(m.joinedAt).format('MMM D, YYYY')}</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, maxWidth: 240, justifyContent: 'flex-end' }}>
            {data.roles.filter((r) => m.roleIds.includes(r.id)).sort((a, b) => b.position - a.position).slice(0, 3).map((r) => (
              <Pill key={r.id} text={r.name} color={roleColorHex(r.color) ?? S.text2} />
            ))}
          </View>
        </Hoverable>
      ))}
      <MemberSheet spaceId={spaceId} userId={profile} onClose={() => setProfile(null)} />
    </View>
  );
}

// ── Invites ─────────────────────────────────────────────────────────────────
function Invites({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const backend = useSpacesStore((s) => s.backend);
  const run = useSpacesStore((s) => s.run);
  const toast = useSpacesStore((s) => s.toast);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const [list, setList] = useState<Invite[]>([]);
  const load = () => backend?.listInvites(spaceId).then(setList).catch(() => {});
  useEffect(() => { load(); }, [backend]);
  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.h1}>Invites</Text>
      <Button title="Create Invite (7 days)" icon="add" style={{ alignSelf: 'flex-start' }} onPress={async () => { const i = await run((b) => b.createInvite(spaceId, { maxAgeSec: 604800, maxUses: 0 })); if (i) { await Clipboard.setString(inviteUrl(i.code)); toast('Invite created & copied', 'success'); load(); } }} />
      {list.length === 0 && <Text style={styles.muted}>No active invites.</Text>}
      {list.map((i) => (
        <View key={i.code} style={styles.memberRow}>
          <Ico name="link" size={18} color={S.accentLight} />
          <View style={{ flex: 1 }}>
            <Text style={styles.h2} selectable>{i.code}</Text>
            <Text style={styles.muted}>by {memberDisplay(i.inviterId, data, users).name} · {i.uses}{i.maxUses ? `/${i.maxUses}` : ''} uses · {i.maxAgeSec ? `expires ${dayjs(i.createdAt).add(i.maxAgeSec, 'second').format('MMM D, h:mm A')}` : 'never expires'}</Text>
          </View>
          <IconBtn name="copy-outline" label="Copy invite" onPress={async () => { await Clipboard.setString(inviteUrl(i.code)); toast('Copied', 'success'); }} />
          <IconBtn name="trash-outline" label="Revoke invite" danger onPress={async () => { await run((b) => b.revokeInvite(i.code), 'Invite revoked'); load(); }} />
        </View>
      ))}
    </View>
  );
}

// ── Bans ────────────────────────────────────────────────────────────────────
function Bans({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const backend = useSpacesStore((s) => s.backend);
  const run = useSpacesStore((s) => s.run);
  const users = useSpacesStore((s) => s.users);
  const [list, setList] = useState<Ban[]>([]);
  const load = () => backend?.listBans(spaceId).then(setList).catch(() => {});
  useEffect(() => { load(); }, [backend]);
  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.h1}>Bans — {list.length}</Text>
      {list.length === 0 && <Text style={styles.muted}>No one is banned. Ban members from their profile.</Text>}
      {list.map((b) => (
        <View key={b.userId} style={styles.memberRow}>
          <Avatar id={b.userId} name={users[b.userId]?.displayName ?? '?'} size={32} />
          <View style={{ flex: 1 }}>
            <Text style={styles.h2}>{users[b.userId]?.displayName ?? b.userId}</Text>
            <Text style={styles.muted}>{b.reason || 'No reason given'} · {dayjs(b.createdAt).format('MMM D, YYYY')}</Text>
          </View>
          <Button title="Revoke Ban" kind="secondary" small onPress={async () => { await run((x) => x.unbanMember(spaceId, b.userId), 'Ban revoked'); load(); }} />
        </View>
      ))}
    </View>
  );
}

// ── Guardian ────────────────────────────────────────────────────────────────
const RULE_KINDS: Array<{ kind: GuardianRule['kind']; name: string; desc: string; icon: string }> = [
  { kind: 'keyword', name: 'Block custom words', desc: 'Block messages containing words or phrases you choose.', icon: 'text-outline' },
  { kind: 'mention_spam', name: 'Block mention spam', desc: 'Block messages that ping too many people.', icon: 'at-outline' },
  { kind: 'invites', name: 'Block invite links', desc: 'Stop people advertising other communities.', icon: 'link-outline' },
  { kind: 'links', name: 'Block all links', desc: 'Only allow plain text and media.', icon: 'globe-outline' },
];

function Guardian({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const backend = useSpacesStore((s) => s.backend);
  const run = useSpacesStore((s) => s.run);
  const space = useSpace(spaceId)!;
  const data = useSpaceData(spaceId);
  const [rules, setRules] = useState<GuardianRule[]>([]);
  const [kw, setKw] = useState<Record<string, string>>({});
  const load = () => backend?.listGuardianRules(spaceId).then((r) => { setRules(r); setKw(Object.fromEntries(r.map((x) => [x.id, x.keywords.join(', ')]))); }).catch(() => {});
  useEffect(() => { load(); }, [backend]);
  const save = async (r: GuardianRule) => { await run((b) => b.saveGuardianRule(r), 'Guardian rule saved'); load(); };
  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.h1}>Guardian AutoMod</Text>
      <Text style={styles.muted}>
        Guardian blocks unwanted messages before they’re posted.{' '}
        {space.mode === 'private' ? 'In private Spaces rules run on each member’s device (the server can’t read messages).' : 'In community Spaces rules are enforced on the server.'}
      </Text>
      {RULE_KINDS.map((k) => {
        const rule = rules.find((r) => r.kind === k.kind);
        return (
          <View key={k.kind} style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ico name={k.icon} size={20} color={S.accentLight} />
              <View style={{ flex: 1 }}>
                <Text style={styles.h2}>{k.name}</Text>
                <Text style={styles.muted}>{k.desc}</Text>
              </View>
              {rule ? (
                <ToggleRow title="" value={rule.enabled} onChange={(enabled) => save({ ...rule, enabled })} />
              ) : (
                <Button title="Set up" small onPress={() => save({ id: generateUUID(), spaceId, name: k.name, kind: k.kind, keywords: [], mentionLimit: 5, enabled: true, exemptRoleIds: [] })} />
              )}
            </View>
            {rule && k.kind === 'keyword' && (
              <View style={{ gap: 8 }}>
                <Field label="Blocked words (comma separated)" value={kw[rule.id] ?? ''} onChangeText={(t) => setKw({ ...kw, [rule.id]: t })} placeholder="spoiler, scam, free nitro" />
                <Button title="Save words" small kind="secondary" style={{ alignSelf: 'flex-start' }} onPress={() => save({ ...rule, keywords: (kw[rule.id] ?? '').split(',').map((s) => s.trim()).filter(Boolean) })} />
              </View>
            )}
            {rule && k.kind === 'mention_spam' && (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Text style={styles.muted}>Max mentions per message:</Text>
                {[3, 5, 10, 20].map((n) => (
                  <Hoverable key={n} onPress={() => save({ ...rule, mentionLimit: n })} style={[styles.chip, rule.mentionLimit === n && styles.chipOn]} accessibilityLabel={`${n} mentions`}>
                    <Text style={[styles.chipText, rule.mentionLimit === n && { color: S.accentLight }]}>{n}</Text>
                  </Hoverable>
                ))}
              </View>
            )}
            {rule && (
              <View style={{ gap: 6 }}>
                <Text style={styles.muted}>Exempt roles:</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {data.roles.filter((r) => r.id !== spaceId).map((r) => {
                    const on = rule.exemptRoleIds.includes(r.id);
                    return (
                      <Hoverable key={r.id} onPress={() => save({ ...rule, exemptRoleIds: on ? rule.exemptRoleIds.filter((x) => x !== r.id) : [...rule.exemptRoleIds, r.id] })} style={[styles.chip, on && styles.chipOn]} accessibilityLabel={r.name}>
                        <Text style={[styles.chipText, on && { color: S.accentLight }]}>{r.name}</Text>
                      </Hoverable>
                    );
                  })}
                </View>
                <Button title="Remove rule" kind="ghost" small style={{ alignSelf: 'flex-start' }} onPress={async () => { await run((b) => b.deleteGuardianRule(spaceId, rule.id)); load(); }} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

// ── Audit log ───────────────────────────────────────────────────────────────
function Audit({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const backend = useSpacesStore((s) => s.backend);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const [list, setList] = useState<AuditEntry[]>([]);
  const [filter, setFilter] = useState('');
  useEffect(() => { backend?.listAuditLog(spaceId).then(setList).catch(() => {}); }, [backend]);
  const shown = list.filter((e) => !filter || e.summary.toLowerCase().includes(filter.toLowerCase()) || memberDisplay(e.actorId, data, users).name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.h1}>Audit Log</Text>
      <Field placeholder="Filter by user or action" value={filter} onChangeText={setFilter} />
      {shown.length === 0 && <Text style={styles.muted}>Nothing logged yet.</Text>}
      {shown.map((e) => {
        const d = memberDisplay(e.actorId, data, users);
        return (
          <View key={e.id} style={styles.memberRow}>
            <Avatar id={e.actorId} name={d.name} size={30} url={users[e.actorId]?.avatarUrl} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: S.text2, fontSize: 14 }}>
                <Text style={{ color: d.color ?? S.text, fontWeight: '700' }}>{d.name}</Text> {e.summary}
              </Text>
              <Text style={styles.muted}>{dayjs(e.createdAt).format('MMM D, YYYY h:mm A')}{e.reason ? ` · Reason: ${e.reason}` : ''}</Text>
            </View>
            <Pill text={e.action.replace(/_/g, ' ').toLowerCase()} color={e.action.includes('BAN') || e.action.includes('KICK') || e.action.includes('DELETE') ? S.danger : S.text2} />
          </View>
        );
      })}
    </View>
  );
}

// ── Delete ──────────────────────────────────────────────────────────────────
function DeleteSpace({ spaceId }: { spaceId: string }) {
  const S = useS();
  const styles = useStyles();
  const space = useSpace(spaceId)!;
  const run = useSpacesStore((s) => s.run);
  const [confirm, setConfirm] = useState('');
  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.h1}>Delete “{space.name}”</Text>
      <Text style={styles.muted}>This permanently deletes all channels, messages, roles and invites. This can’t be undone.</Text>
      <Field label="Type the Space name to confirm" value={confirm} onChangeText={setConfirm} />
      <Button title="Delete Space" kind="danger" disabled={confirm !== space.name} onPress={async () => { await run((b) => b.deleteSpace(spaceId), 'Space deleted'); router.replace('/(tabs)/spaces' as any); }} />
    </View>
  );
}


const useStyles = spacesStyles((S) => ({
  root: { flex: 1, backgroundColor: S.bg2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 60, borderBottomWidth: 1, borderBottomColor: S.border, backgroundColor: S.header, zIndex: 2 },
  topTitle: { flex: 1, color: S.text, fontSize: 18, fontWeight: '800', letterSpacing: 0.3 },
  nav: { width: 260, flexGrow: 0, flexShrink: 0, backgroundColor: S.bg1, borderRightWidth: 1, borderRightColor: S.border },
  navHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, marginBottom: 6 },
  navTitle: { color: S.text, fontWeight: '800', fontSize: 15, marginBottom: 2 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  navItemOn: { backgroundColor: S.active, borderColor: S.activeBorder },
  navText: { color: S.text2, fontSize: 15, fontWeight: '600' },
  content: { padding: 20, gap: 14, maxWidth: 760, width: '100%', paddingBottom: 120 },
  h1: { color: S.text, fontSize: 22, fontWeight: '800', flexShrink: 1, letterSpacing: 0.2 },
  h2: { color: S.text, fontSize: 15.5, fontWeight: '700' },
  muted: { color: S.text3, fontSize: 13, lineHeight: 18 },
  warn: { color: S.warning, fontSize: 13 },
  card: { gap: 10, padding: 16, borderRadius: 18, backgroundColor: S.card2, borderWidth: 1, borderColor: S.border },
  swatch: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: S.border },
  swatchOn: { borderWidth: 2.5, borderColor: S.text },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: S.hover, borderWidth: 1, borderColor: S.border },
  chipOn: { backgroundColor: S.active, borderColor: S.activeBorder },
  chipText: { color: S.text2, fontWeight: '700', fontSize: 13 },
  everyoneCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, backgroundColor: S.card, borderWidth: 1, borderColor: S.activeBorder },
  table: { borderRadius: 18, backgroundColor: S.card2, borderWidth: 1, borderColor: S.border, overflow: 'hidden' },
  tableHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: S.border },
  th: { color: S.text3, fontSize: 10.5, fontWeight: '800', letterSpacing: 1 },
  roleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: S.hover },
  roleName: { flex: 1, fontSize: 15, fontWeight: '700' },
  count: { width: 60, textAlign: 'center', color: S.text2, fontSize: 13 },
  reorder: { flexDirection: 'row', width: 72 },
  tabs: { flexDirection: 'row', gap: 4, borderBottomWidth: 1, borderBottomColor: S.border },
  tab: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: S.accent },
  tabText: { color: S.text2, fontWeight: '700', fontSize: 14 },
  previewCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: S.card, borderWidth: 1, borderColor: S.border },
  dangerBox: { gap: 10, padding: 14, borderRadius: 16, backgroundColor: S.dangerTint, borderWidth: 1, borderColor: S.danger },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 11, borderRadius: 16, backgroundColor: S.card2, borderWidth: 1, borderColor: S.border },
  saveBar: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: S.mention, borderWidth: 1, borderColor: S.activeBorder },
}));
