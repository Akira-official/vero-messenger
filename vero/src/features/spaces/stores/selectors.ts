/**
 * Derived data hooks for Spaces UI. Memoized per input to keep lists at 60fps.
 */
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSpacesStore, SpaceData } from './useSpacesStore';
import type { Channel, Member, Role, Space, SpaceUser, VoiceState } from '../models';
import { isThread } from '../models';
import { has, NONE, P } from '../permissions/bits';
import { computeBasePermissions, computeChannelPermissions, displayRole, PermContext } from '../permissions/resolve';
import { roleColorHex } from '../models';

const EMPTY: SpaceData = { roles: [], members: [], channels: [], voiceStates: [], stages: [], loaded: false };

export function useSpace(spaceId: string | null | undefined): Space | undefined {
  return useSpacesStore((s) => (spaceId ? s.spaces[spaceId] : undefined));
}

export function useSpaceData(spaceId: string | null | undefined): SpaceData {
  return useSpacesStore((s) => (spaceId ? s.data[spaceId] ?? EMPTY : EMPTY));
}

export function useMyId(): string {
  return useSpacesStore((s) => s.me?.id ?? '');
}

export function useMyMember(spaceId: string | null | undefined): Member | undefined {
  const me = useMyId();
  const data = useSpaceData(spaceId);
  return useMemo(() => data.members.find((m) => m.userId === me), [data.members, me]);
}

export function usePermContext(spaceId: string | null | undefined): PermContext | null {
  const space = useSpace(spaceId);
  const data = useSpaceData(spaceId);
  return useMemo(() => (space ? { space, roles: data.roles, channels: data.channels } : null), [space, data.roles, data.channels]);
}

export function useBasePerms(spaceId: string | null | undefined): bigint {
  const ctx = usePermContext(spaceId);
  const me = useMyMember(spaceId);
  return useMemo(() => (ctx ? computeBasePermissions(me, ctx) : NONE), [ctx, me]);
}

export function useChannelPerms(spaceId: string | null | undefined, channelId: string | null | undefined): bigint {
  const ctx = usePermContext(spaceId);
  const me = useMyMember(spaceId);
  const data = useSpaceData(spaceId);
  return useMemo(() => {
    if (!ctx || !channelId) return NONE;
    const ch = data.channels.find((c) => c.id === channelId);
    return computeChannelPermissions(me, ch, ctx);
  }, [ctx, me, data.channels, channelId]);
}

export function useChannel(spaceId: string | null | undefined, channelId: string | null | undefined): Channel | undefined {
  const data = useSpaceData(spaceId);
  return useMemo(() => data.channels.find((c) => c.id === channelId), [data.channels, channelId]);
}

export interface ChannelGroup {
  category: Channel | null;
  channels: Channel[];
}

/** Category tree: uncategorized first, then categories by position; hides channels you can't view. */
export function useChannelTree(spaceId: string | null | undefined): ChannelGroup[] {
  const ctx = usePermContext(spaceId);
  const me = useMyMember(spaceId);
  const data = useSpaceData(spaceId);
  const canManage = useMemo(() => (ctx ? has(computeBasePermissions(me, ctx), P.MANAGE_CHANNELS) : false), [ctx, me]);
  return useMemo(() => {
    if (!ctx) return [];
    const visible = data.channels.filter((c) => !isThread(c.type) && (c.type === 'category' || has(computeChannelPermissions(me, c, ctx), P.VIEW_CHANNEL)));
    const cats = visible.filter((c) => c.type === 'category').sort((a, b) => a.position - b.position);
    const byParent = (pid: string | null) =>
      visible
        .filter((c) => c.type !== 'category' && (c.parentId ?? null) === pid)
        .sort((a, b) => (voiceRank(a) - voiceRank(b)) || a.position - b.position);
    const groups: ChannelGroup[] = [];
    const root = byParent(null);
    if (root.length) groups.push({ category: null, channels: root });
    for (const cat of cats) {
      const children = byParent(cat.id);
      // Hide empty categories you can't see into (unless you can manage channels)
      const catVisible = has(computeChannelPermissions(me, cat, ctx), P.VIEW_CHANNEL);
      if (children.length || (canManage && catVisible)) groups.push({ category: cat, channels: children });
    }
    return groups;
  }, [ctx, me, data.channels, canManage]);
}
const voiceRank = (c: Channel) => (c.type === 'voice' || c.type === 'stage' ? 1 : 0);

export function useThreads(spaceId: string | null | undefined, parentId: string | null | undefined): Channel[] {
  const data = useSpaceData(spaceId);
  return useMemo(
    () => data.channels.filter((c) => isThread(c.type) && c.parentId === parentId).sort((a, b) => (b.lastActivityAt ?? b.createdAt).localeCompare(a.lastActivityAt ?? a.createdAt)),
    [data.channels, parentId],
  );
}

export function useVoiceMembers(spaceId: string | null | undefined, channelId: string): VoiceState[] {
  const data = useSpaceData(spaceId);
  return useMemo(() => data.voiceStates.filter((v) => v.channelId === channelId).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt)), [data.voiceStates, channelId]);
}

export function useMyVoice(): (VoiceState & { channel?: Channel; space?: Space }) | null {
  const me = useMyId();
  return useSpacesStore(
    useShallow((s) => {
      for (const [sid, d] of Object.entries(s.data)) {
        const v = d.voiceStates.find((x) => x.userId === me);
        if (v) return { ...v, channel: d.channels.find((c) => c.id === v.channelId), space: s.spaces[sid] } as any;
      }
      return null;
    }),
  );
}

export function useUser(userId: string | null | undefined): SpaceUser | undefined {
  return useSpacesStore((s) => (userId ? s.users[userId] : undefined));
}

export interface MemberDisplay {
  name: string;
  color?: string;
  role?: Role;
}

export function memberDisplay(userId: string, data: SpaceData, users: Record<string, SpaceUser>): MemberDisplay {
  const member = data.members.find((m) => m.userId === userId);
  const user = users[userId];
  const role = displayRole(member, data.roles);
  return {
    name: member?.nickname || user?.displayName || 'Unknown',
    color: role ? roleColorHex(role.color) : undefined,
    role,
  };
}

export function useMemberDisplay(spaceId: string | null | undefined, userId: string): MemberDisplay {
  const data = useSpaceData(spaceId);
  const user = useUser(userId);
  return useMemo(() => memberDisplay(userId, data, user ? { [userId]: user } : {}), [data, userId, user]);
}

/** Unread & mention counts per channel / per space. */
export function useUnread(spaceId: string | null | undefined) {
  const me = useMyId();
  const data = useSpaceData(spaceId);
  const readStates = useSpacesStore((s) => s.readStates);
  const notif = useSpacesStore((s) => s.notif);
  return useMemo(() => {
    const byChannel: Record<string, { unread: boolean; mentions: number }> = {};
    let unread = false;
    let mentions = 0;
    const spaceMuted = notif.some((n) => n.spaceId === spaceId && !n.channelId && (n.level === 'nothing' || (n.mutedUntil && new Date(n.mutedUntil) > new Date())));
    // "Only @mentions" Spaces show mention badges but no unread dots (a channel can override with its own level).
    const spaceMentionsOnly = notif.some((n) => n.spaceId === spaceId && !n.channelId && n.level === 'mentions');
    for (const c of data.channels) {
      if (c.type === 'category' || c.type === 'voice' || c.type === 'stage') continue;
      const rs = readStates[c.id];
      const isUnread = !!c.lastMessageId && rs?.lastReadMessageId !== c.lastMessageId && !!rs;
      const m = rs?.mentionCount ?? 0;
      const chMuted = notif.some((n) => n.channelId === c.id && (n.level === 'nothing' || (n.mutedUntil && new Date(n.mutedUntil) > new Date())));
      const chLevel = notif.find((n) => n.channelId === c.id)?.level;
      const quiet = chLevel === 'mentions' || (spaceMentionsOnly && chLevel !== 'all');
      byChannel[c.id] = { unread: isUnread && !chMuted, mentions: m };
      if (isUnread && !chMuted && !quiet && !isThread(c.type)) unread = true;
      mentions += m;
    }
    return { byChannel, unread: unread && !spaceMuted, mentions };
  }, [data.channels, readStates, notif, spaceId, me]);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const AVATAR_COLORS = ['#8B5CF6', '#06B6D4', '#10B981', '#F43F5E', '#F59E0B', '#EC4899', '#3B82F6', '#14B8A6', '#A855F7', '#EF4444'];
export function colorFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
