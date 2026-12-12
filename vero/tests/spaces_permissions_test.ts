/**
 * Vero Spaces permission engine tests (mirror of vero_channel_permissions in SQL).
 * Run: npx tsx tests/permissions_test.ts
 */
import { ALL, DEFAULT_EVERYONE, MODERATOR_PRESET, NONE, P, has } from '../src/features/spaces/permissions/bits';
import { computeBasePermissions, computeChannelPermissions, PermContext } from '../src/features/spaces/permissions/resolve';
import { canGrant, canManageRole, canModerate } from '../src/features/spaces/permissions/hierarchy';
import type { Channel, Member, Role } from '../src/features/spaces/models';
import { tokenize, parseMentions } from '../src/features/spaces/utils/mentions';

let passed = 0;
let failed = 0;
function assert(cond: boolean, name: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}`);
  }
}

const SPACE = 'space-1';
const role = (id: string, position: number, permissions: bigint, extra: Partial<Role> = {}): Role => ({
  id, spaceId: SPACE, name: id, color: 0, position, permissions, hoist: false, mentionable: false, ...extra,
});
const member = (userId: string, roleIds: string[] = [], extra: Partial<Member> = {}): Member => ({ spaceId: SPACE, userId, roleIds, joinedAt: '', ...extra });
const channel = (id: string, overwrites: Channel['overwrites'] = [], extra: Partial<Channel> = {}): Channel => ({
  id, spaceId: SPACE, type: 'text', name: id, position: 0, overwrites, createdAt: '', ...extra,
});

const roles: Role[] = [
  role(SPACE, 0, DEFAULT_EVERYONE),
  role('admin', 3, P.ADMINISTRATOR),
  role('mod', 2, MODERATOR_PRESET),
  role('muted', 1, NONE),
];
const general = channel('general');
const staff = channel('staff', [
  { type: 0, id: SPACE, allow: NONE, deny: P.VIEW_CHANNEL },
  { type: 0, id: 'mod', allow: P.VIEW_CHANNEL, deny: NONE },
]);
const readonly = channel('rules', [{ type: 0, id: SPACE, allow: NONE, deny: P.SEND_MESSAGES }]);
const lounge = channel('lounge', [{ type: 0, id: 'muted', allow: NONE, deny: P.CONNECT }], { type: 'voice' });
const thread = channel('thread', [], { type: 'public_thread', parentId: 'staff' });
const ctx: PermContext = { space: { id: SPACE, ownerId: 'owner' }, roles, channels: [general, staff, readonly, lounge, thread] };

console.log('\n🔐 Vero Spaces permission tests\n');

const owner = member('owner');
const alice = member('alice');
const mod = member('mod', ['mod']);
const admin = member('admin', ['admin']);
const muted = member('muted', ['muted']);

assert(computeBasePermissions(owner, ctx) === ALL, 'owner has ALL');
assert(computeBasePermissions(admin, ctx) === ALL, 'ADMINISTRATOR resolves to ALL');
assert(computeBasePermissions(alice, ctx) === DEFAULT_EVERYONE, 'plain member gets @everyone perms');
assert(computeBasePermissions(undefined, ctx) === NONE, 'non-member gets nothing');

assert(has(computeChannelPermissions(alice, general, ctx), P.SEND_MESSAGES), 'member can send in #general');
assert(computeChannelPermissions(alice, staff, ctx) === NONE, '@everyone deny VIEW hides #staff completely');
assert(has(computeChannelPermissions(mod, staff, ctx), P.VIEW_CHANNEL), 'role allow beats @everyone deny');
assert(computeChannelPermissions(admin, staff, ctx) === ALL, 'admin bypasses overwrites');
assert(!has(computeChannelPermissions(alice, readonly, ctx), P.SEND_MESSAGES), 'read-only channel denies send');
assert(!has(computeChannelPermissions(alice, readonly, ctx), P.ATTACH_FILES), 'no SEND strips ATTACH_FILES');
assert(has(computeChannelPermissions(alice, readonly, ctx), P.READ_MESSAGE_HISTORY), 'read-only keeps history');
assert(!has(computeChannelPermissions(muted, lounge, ctx), P.SPEAK), 'no CONNECT strips SPEAK');
assert(has(computeChannelPermissions(alice, lounge, ctx), P.CONNECT | P.SPEAK), 'member can join & speak');
assert(computeChannelPermissions(alice, thread, ctx) === NONE, 'threads inherit parent visibility');
assert(has(computeChannelPermissions(mod, thread, ctx), P.VIEW_CHANNEL), 'mod sees thread in #staff');

// member overwrite beats role overwrites
const special = channel('special', [
  { type: 0, id: 'mod', allow: NONE, deny: P.SEND_MESSAGES },
  { type: 1, id: 'mod', allow: P.SEND_MESSAGES, deny: NONE },
]);
assert(has(computeChannelPermissions(mod, special, { ...ctx, channels: [special] }), P.SEND_MESSAGES), 'member overwrite beats role deny');

// allow wins between roles at same level
const both = member('both', ['mod', 'muted']);
const mixed = channel('mixed', [
  { type: 0, id: 'muted', allow: NONE, deny: P.ADD_REACTIONS },
  { type: 0, id: 'mod', allow: P.ADD_REACTIONS, deny: NONE },
]);
assert(has(computeChannelPermissions(both, mixed, { ...ctx, channels: [mixed] }), P.ADD_REACTIONS), 'allow wins over deny across roles');

// timeout
const timed = member('timed', [], { timedOutUntil: new Date(Date.now() + 60000).toISOString() });
const tp = computeChannelPermissions(timed, general, ctx);
assert(has(tp, P.VIEW_CHANNEL) && !has(tp, P.SEND_MESSAGES) && !has(tp, P.ADD_REACTIONS), 'timeout keeps view, removes send/react');

// hierarchy
const managerRoles = [...roles, role('manager', 2, MODERATOR_PRESET | P.MANAGE_ROLES)];
const mctx: PermContext = { ...ctx, roles: managerRoles };
const manager = member('manager', ['manager']);
assert(canManageRole(manager, managerRoles[3], mctx), 'MANAGE_ROLES can manage a lower role');
assert(!canManageRole(manager, managerRoles[4], mctx), 'cannot manage your own (equal) role');
assert(!canManageRole(manager, managerRoles[1], mctx), 'cannot manage a higher role');
assert(!canManageRole(mod, roles[3], ctx), 'moderator preset lacks MANAGE_ROLES');
assert(!canManageRole(alice, roles[3], ctx), 'member without MANAGE_ROLES cannot manage roles');
assert(canModerate(mod, alice, P.KICK_MEMBERS, ctx), 'mod can kick plain member');
assert(!canModerate(mod, admin, P.KICK_MEMBERS, ctx), 'mod cannot kick higher admin');
assert(!canModerate(admin, owner, P.KICK_MEMBERS, ctx), 'nobody can kick the owner');
assert(!canModerate(mod, mod, P.KICK_MEMBERS, ctx), 'cannot kick yourself');
assert(canGrant(mod, P.KICK_MEMBERS, ctx), 'mod can grant perms they have');
assert(!canGrant(mod, P.ADMINISTRATOR, ctx), 'mod cannot grant ADMINISTRATOR');

// bigint safety for high bits
assert((P.BYPASS_SLOWMODE & ALL) === P.BYPASS_SLOWMODE && P.BYPASS_SLOWMODE > BigInt(Number.MAX_SAFE_INTEGER) === false, 'bit 44 survives bigint ops');
assert(ALL === (BigInt(1) << BigInt(45)) - BigInt(1), 'ALL matches SQL vero_all_perms()');

// mentions / markdown
const pm = parseMentions('hi <@u1> and <@&r1> @everyone');
assert(pm.users[0] === 'u1' && pm.roles[0] === 'r1' && pm.everyone, 'parseMentions finds users, roles, everyone');
const segs = tokenize('**bold** `code` ||secret|| <#c1> https://vero.app');
assert(segs.some((s) => s.t === 'bold') && segs.some((s) => s.t === 'code') && segs.some((s) => s.t === 'spoiler') && segs.some((s) => s.t === 'channel') && segs.some((s) => s.t === 'link'), 'tokenize handles markdown + mentions + links');

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) (globalThis as any).process?.exit(1);
