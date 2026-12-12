/**
 * Role-hierarchy rules (CHANNELS_PLAN.md §5.2). Mirrored server-side in every RPC.
 */
import { ALL, NONE, P } from './bits';
import { computeBasePermissions, highestPosition, PermContext } from './resolve';
import type { Member, Role } from '../models';

/** Can `actor` edit `role` at all (rename, recolor, reorder, assign)? */
export function canManageRole(actor: Member | undefined, role: Role, ctx: PermContext): boolean {
  if (!actor) return false;
  const perms = computeBasePermissions(actor, ctx);
  if (perms === ALL && actor.userId === ctx.space.ownerId) return true;
  if ((perms & P.MANAGE_ROLES) === NONE) return false;
  return role.position < highestPosition(actor, ctx);
}

/** Can `actor` grant this permission set (on a role or overwrite)? You can't grant what you lack. */
export function canGrant(actor: Member | undefined, perms: bigint, ctx: PermContext): boolean {
  const mine = computeBasePermissions(actor, ctx);
  return (perms & ~mine) === NONE;
}

/** Kick / ban / timeout / nickname — target must be strictly below the actor. */
export function canModerate(
  actor: Member | undefined,
  target: Member | undefined,
  needed: bigint,
  ctx: PermContext,
): boolean {
  if (!actor || !target) return false;
  if (actor.userId === target.userId) return false;
  if (target.userId === ctx.space.ownerId) return false;
  const perms = computeBasePermissions(actor, ctx);
  if ((perms & needed) !== needed) return false;
  return highestPosition(target, ctx) < highestPosition(actor, ctx);
}
