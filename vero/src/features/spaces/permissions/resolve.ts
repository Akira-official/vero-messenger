/**
 * Vero Spaces — permission resolution (client mirror of vero_channel_permissions()).
 *
 * UI-only: hides buttons, disables composers. The server re-checks EVERYTHING.
 * Algorithm (CHANNELS_PLAN.md §5.2):
 *   base = @everyone | member roles; owner/ADMINISTRATOR => ALL
 *   apply @everyone overwrite -> combined role overwrites -> member overwrite
 *   implicit: no VIEW => 0; no SEND strips send-dependent; no CONNECT strips voice;
 *   timeout keeps only view/history; threads use their parent's overwrites.
 */

import {
  ALL, NONE, P, SEND_DEPENDENT, TIMEOUT_ALLOWED, VOICE_DEPENDENT,
} from './bits';
import type { Channel, Member, Role, Space } from '../models';

export interface PermContext {
  space: Pick<Space, 'id' | 'ownerId'>;
  roles: Role[];
  channels?: Channel[];
  now?: number;
}

const roleMap = (roles: Role[]) => {
  const m = new Map<string, Role>();
  for (const r of roles) m.set(r.id, r);
  return m;
};

export function computeBasePermissions(member: Member | undefined, ctx: PermContext): bigint {
  if (!member) return NONE;
  if (member.userId === ctx.space.ownerId) return ALL;
  const roles = roleMap(ctx.roles);
  const everyone = roles.get(ctx.space.id);
  let perms = everyone?.permissions ?? NONE;
  for (const rid of member.roleIds) {
    const r = roles.get(rid);
    if (r) perms |= r.permissions;
  }
  if ((perms & P.ADMINISTRATOR) !== NONE) return ALL;
  return perms;
}

function isTimedOut(member: Member, now: number): boolean {
  return !!member.timedOutUntil && new Date(member.timedOutUntil).getTime() > now;
}

export function computeChannelPermissions(
  member: Member | undefined,
  channel: Channel | undefined,
  ctx: PermContext,
): bigint {
  if (!member || !channel) return NONE;
  const base0 = computeBasePermissions(member, ctx);
  if (base0 === ALL) return ALL;

  // Threads resolve against their parent channel's overwrites.
  let source = channel;
  if ((channel.type === 'public_thread' || channel.type === 'private_thread') && channel.parentId) {
    const parent = ctx.channels?.find((c) => c.id === channel.parentId);
    if (parent) source = parent;
  }

  let perms = base0;
  const ows = source.overwrites || [];

  const everyoneOw = ows.find((o) => o.type === 0 && o.id === ctx.space.id);
  if (everyoneOw) perms = (perms & ~everyoneOw.deny) | everyoneOw.allow;

  let allow = NONE;
  let deny = NONE;
  for (const ow of ows) {
    if (ow.type === 0 && ow.id !== ctx.space.id && member.roleIds.includes(ow.id)) {
      allow |= ow.allow;
      deny |= ow.deny;
    }
  }
  perms = (perms & ~deny) | allow;

  const memberOw = ows.find((o) => o.type === 1 && o.id === member.userId);
  if (memberOw) perms = (perms & ~memberOw.deny) | memberOw.allow;

  if ((perms & P.VIEW_CHANNEL) === NONE) return NONE;

  const textLike = source.type !== 'voice' && source.type !== 'stage' && source.type !== 'category';
  const voiceLike = source.type === 'voice' || source.type === 'stage';
  if (textLike && (perms & P.SEND_MESSAGES) === NONE) perms &= ~SEND_DEPENDENT;
  if (voiceLike && (perms & P.CONNECT) === NONE) perms &= ~VOICE_DEPENDENT;

  if (isTimedOut(member, ctx.now ?? Date.now())) perms &= TIMEOUT_ALLOWED;

  // Private threads: only the owner, thread members, or MANAGE_THREADS can view.
  return perms;
}

/** Highest role position of a member (owner = Infinity). */
export function highestPosition(member: Member | undefined, ctx: PermContext): number {
  if (!member) return -1;
  if (member.userId === ctx.space.ownerId) return Number.POSITIVE_INFINITY;
  const roles = roleMap(ctx.roles);
  let max = 0;
  for (const rid of member.roleIds) {
    const r = roles.get(rid);
    if (r && r.position > max) max = r.position;
  }
  return max;
}

/** Highest-positioned role with a color — used for name colors. */
export function displayRole(member: Member | undefined, roles: Role[]): Role | undefined {
  if (!member) return undefined;
  let best: Role | undefined;
  for (const r of roles) {
    if (r.color && member.roleIds.includes(r.id) && (!best || r.position > best.position)) best = r;
  }
  return best;
}

/** Highest hoisted role — used for member list grouping. */
export function hoistRole(member: Member | undefined, roles: Role[]): Role | undefined {
  if (!member) return undefined;
  let best: Role | undefined;
  for (const r of roles) {
    if (r.hoist && member.roleIds.includes(r.id) && (!best || r.position > best.position)) best = r;
  }
  return best;
}
