/**
 * LocalSpacesBackend — demo / offline implementation of SpacesBackend.
 *
 * - Persists to AsyncStorage (bigint-safe JSON).
 * - Enforces the SAME permission + hierarchy rules as the server, so the UI behaves exactly
 *   like production (a Member can't open #mod-chat, can't kick, etc.).
 * - Simulates other members: replies, typing, speaking in voice, stage hand-raise approval.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { generateUUID } from '../../../shared/utils/uuid';
import {
  ALL, NONE, P, has,
} from '../permissions/bits';
import { computeBasePermissions, computeChannelPermissions, highestPosition, PermContext } from '../permissions/resolve';
import { canGrant, canManageRole, canModerate } from '../permissions/hierarchy';
import type {
  AuditAction, AuditEntry, Ban, Channel, ChannelMessage, GuardianRule, Invite, Member,
  NotificationSetting, Overwrite, ReadState, Role, Space, SpaceSnapshot, SpaceUser,
  StageInstance, VoiceState,
} from '../models';
import { isThread, isVoiceLike } from '../models';
import { parseMentions } from '../utils/mentions';
import { instantiateTemplate } from './templateFactory';
import { buildDemoSeed, CANNED_REPLIES, DEMO_FORUM_POSTS, DEMO_USERS } from './demoSeed';
import type {
  ChannelPatch, CreateChannelInput, CreateSpaceInput, CreateThreadInput, InvitePreview,
  RolePatch, SendMessageInput, SpaceEvent, SpaceEventListener, SpacesBackend, VoiceJoinResult,
  VoicePatch,
} from './SpacesBackend';

const STORAGE_KEY = 'vero_spaces_demo_v2';

export class SpacesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpacesError';
  }
}

interface DB {
  meId: string;
  users: Record<string, SpaceUser>;
  spaces: Record<string, Space>;
  roles: Record<string, Role[]>;
  members: Record<string, Member[]>;
  channels: Record<string, Channel[]>;
  messages: Record<string, ChannelMessage[]>;
  voice: VoiceState[];
  stages: StageInstance[];
  invites: Invite[];
  bans: Ban[];
  audit: AuditEntry[];
  guardian: GuardianRule[];
  readStates: Record<string, ReadState>;
  notif: NotificationSetting[];
  slowmode: Record<string, number>; // `${channelId}:${userId}` -> last send ms
  /** spaces the demo user isn't in but can discover */
  discoverable: string[];
}

// bigint-safe JSON
const replacer = (_k: string, v: unknown) => (typeof v === 'bigint' ? { $big: v.toString() } : v);
const reviver = (_k: string, v: any) => (v && typeof v === 'object' && typeof v.$big === 'string' ? BigInt(v.$big) : v);

const nowIso = () => new Date().toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const randomCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
};

export class LocalSpacesBackend implements SpacesBackend {
  readonly kind = 'local' as const;
  private db!: DB;
  private listeners = new Set<SpaceEventListener>();
  private saveTimer: any = null;
  private speakTimer: any = null;
  private timers = new Set<any>();

  // ── lifecycle ──────────────────────────────────────────────────────────
  async init(me: SpaceUser): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw, reviver) as DB;
        if (parsed.meId === me.id) this.db = parsed;
      }
    } catch (e) {
      console.warn('[Spaces] failed to load demo db, reseeding', e);
    }
    if (!this.db) this.db = this.seed(me);
    this.db.users[me.id] = { ...this.db.users[me.id], ...me, status: 'online' };
    this.startSpeakingSim();
  }

  dispose() {
    clearInterval(this.speakTimer);
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.listeners.clear();
  }

  subscribe(listener: SpaceEventListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(e: SpaceEvent) {
    this.listeners.forEach((l) => {
      try {
        l(e);
      } catch (err) {
        console.error('[Spaces] listener error', err);
      }
    });
  }

  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private persist() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(this.db, replacer)).catch(() => {});
    }, 400);
  }

  // ── seed ───────────────────────────────────────────────────────────────
  private seed(me: SpaceUser): DB {
    const db: DB = {
      meId: me.id,
      users: {},
      spaces: {},
      roles: {},
      members: {},
      channels: {},
      messages: {},
      voice: [],
      stages: [],
      invites: [],
      bans: [],
      audit: [],
      guardian: [],
      readStates: {},
      notif: [],
      slowmode: {},
      discoverable: [],
    };
    for (const u of DEMO_USERS) db.users[u.id] = u;
    db.users[me.id] = me;
    const seeded = buildDemoSeed(me.id);
    for (const s of seeded) {
      const id = s.inst.space.id;
      s.inst.space.memberCount = s.members.length;
      db.spaces[id] = s.inst.space;
      db.roles[id] = s.inst.roles;
      db.members[id] = s.members;
      db.channels[id] = s.inst.channels;
      for (const m of s.messages) {
        (db.messages[m.channelId] ||= []).push(m);
        const ch = s.inst.channels.find((c) => c.id === m.channelId);
        if (ch) {
          ch.lastMessageId = m.id;
          ch.lastActivityAt = m.createdAt;
        }
      }
      db.voice.push(...s.voice);
      db.stages.push(...s.stages);
      db.guardian.push({
        id: generateUUID(), spaceId: id, name: 'Block invite links', kind: 'invites', keywords: [],
        enabled: true, exemptRoleIds: [],
      });
    }
    // Mark most channels read so unread badges are meaningful
    for (const s of seeded) {
      for (const ch of s.inst.channels) {
        const list = db.messages[ch.id];
        if (!list?.length) continue;
        const isGeneral = ch.name === 'general' || ch.name === 'announcements';
        db.readStates[ch.id] = {
          channelId: ch.id,
          lastReadMessageId: isGeneral ? list[Math.max(0, list.length - 3)].id : list[list.length - 1].id,
          mentionCount: isGeneral ? list.slice(-2).filter((m) => m.mentions.includes(me.id) || m.mentionEveryone).length : 0,
        };
      }
    }
    // Forum posts
    for (const fp of DEMO_FORUM_POSTS) {
      const s = seeded[fp.space];
      const forum = s.inst.channels.find((c) => c.id === s.inst.channelIds[fp.forumKey]);
      if (!forum) continue;
      const postId = generateUUID();
      const created = new Date(Date.now() - Math.random() * 1000 * 60 * 60 * 20).toISOString();
      const post: Channel = {
        id: postId, spaceId: s.inst.space.id, type: 'public_thread', parentId: forum.id, name: fp.title,
        position: 0, overwrites: [], ownerId: fp.author, appliedTags: forum.tags?.[fp.tag] ? [forum.tags[fp.tag].id] : [],
        messageCount: fp.replies.length, createdAt: created, lastActivityAt: created,
      };
      db.channels[s.inst.space.id].push(post);
      const mk = (author: string, content: string, i: number): ChannelMessage => ({
        id: generateUUID(), channelId: postId, spaceId: s.inst.space.id, authorId: author, kind: 'default', content,
        mentions: [], mentionRoles: [], mentionEveryone: false, attachments: [], reactions: i === 0 ? [{ emoji: '👍', userIds: ['u_kai', 'u_sol'] }] : [],
        pinned: false, createdAt: new Date(new Date(created).getTime() + i * 60000 * 7).toISOString(),
      });
      const msgs = [mk(fp.author, fp.body, 0), ...fp.replies.map((r, i) => mk(pick(['u_aria', 'u_kai', 'u_zane', 'u_mira']), r, i + 1))];
      post.starterMessageId = msgs[0].id;
      post.lastMessageId = msgs[msgs.length - 1].id;
      db.messages[postId] = msgs;
      db.readStates[postId] = { channelId: postId, lastReadMessageId: post.lastMessageId, mentionCount: 0 };
    }
    // A discoverable community the user isn't in yet
    const disc = instantiateTemplate({ templateId: 'community', name: 'Open Source Lounge', ownerId: 'u_kai', accent: '#3F5A73', mode: 'community' });
    disc.space.description = 'Contributors, maintainers and curious people building in public.';
    disc.space.isDiscoverable = true;
    disc.space.memberCount = 4;
    db.spaces[disc.space.id] = disc.space;
    db.roles[disc.space.id] = disc.roles;
    db.channels[disc.space.id] = disc.channels;
    db.members[disc.space.id] = [disc.owner, ...['u_aria', 'u_rex', 'u_ivy'].map((u) => ({ spaceId: disc.space.id, userId: u, roleIds: [], joinedAt: nowIso() }))];
    db.discoverable.push(disc.space.id);
    const gen = disc.channels.find((c) => c.name === 'general')!;
    db.messages[gen.id] = [{
      id: generateUUID(), channelId: gen.id, spaceId: disc.space.id, authorId: 'u_kai', kind: 'default',
      content: 'Welcome! Share what you are hacking on 🚀', mentions: [], mentionRoles: [], mentionEveryone: false,
      attachments: [], reactions: [], pinned: false, createdAt: nowIso(),
    }];
    return db;
  }

  // ── helpers ────────────────────────────────────────────────────────────
  private get me() {
    return this.db.meId;
  }
  private space(spaceId: string): Space {
    const s = this.db.spaces[spaceId];
    if (!s) throw new SpacesError('Space not found');
    return s;
  }
  private ctx(spaceId: string): PermContext {
    return { space: this.space(spaceId), roles: this.db.roles[spaceId] || [], channels: this.db.channels[spaceId] || [] };
  }
  private memberOf(spaceId: string, userId = this.me): Member | undefined {
    return this.db.members[spaceId]?.find((m) => m.userId === userId);
  }
  private findChannel(channelId: string): Channel {
    for (const list of Object.values(this.db.channels)) {
      const c = list.find((x) => x.id === channelId);
      if (c) return c;
    }
    throw new SpacesError('Channel not found');
  }
  private basePerms(spaceId: string, userId = this.me) {
    return computeBasePermissions(this.memberOf(spaceId, userId), this.ctx(spaceId));
  }
  private chanPerms(channel: Channel, userId = this.me) {
    return computeChannelPermissions(this.memberOf(channel.spaceId, userId), channel, this.ctx(channel.spaceId));
  }
  private requireBase(spaceId: string, flag: bigint, what: string) {
    if (!has(this.basePerms(spaceId), flag)) throw new SpacesError(`You need the ${what} permission.`);
  }
  private requireChan(channel: Channel, flag: bigint, what: string) {
    if (!has(this.chanPerms(channel), flag)) throw new SpacesError(`You need the ${what} permission in #${channel.name}.`);
  }
  private audit(spaceId: string, action: AuditAction, summary: string, targetId?: string | null, reason?: string | null) {
    const e: AuditEntry = { id: generateUUID(), spaceId, actorId: this.me, action, summary, targetId, reason, createdAt: nowIso() };
    this.db.audit.unshift(e);
    if (this.db.audit.length > 500) this.db.audit.length = 500;
  }
  private isMember(spaceId: string) {
    return !!this.memberOf(spaceId);
  }
  private emitChannel(c: Channel) {
    this.emit({ type: 'channel.upsert', channel: { ...c } });
  }

  // ── spaces ─────────────────────────────────────────────────────────────
  async listSpaces(): Promise<Space[]> {
    return Object.values(this.db.spaces).filter((s) => this.isMember(s.id)).map((s) => ({ ...s }));
  }

  async getSnapshot(spaceId: string): Promise<SpaceSnapshot> {
    const space = this.space(spaceId);
    const members = this.db.members[spaceId] || [];
    const userIds = new Set(members.map((m) => m.userId));
    return {
      space: { ...space, memberCount: members.length },
      roles: (this.db.roles[spaceId] || []).map((r) => ({ ...r })),
      members: members.map((m) => ({ ...m, roleIds: [...m.roleIds] })),
      channels: (this.db.channels[spaceId] || []).filter((c) => has(this.chanPerms(c), P.VIEW_CHANNEL) || c.type === 'category').map((c) => ({ ...c, overwrites: c.overwrites.map((o) => ({ ...o })) })),
      voiceStates: this.db.voice.filter((v) => v.spaceId === spaceId).map((v) => ({ ...v })),
      stages: this.db.stages.filter((s) => this.db.channels[spaceId]?.some((c) => c.id === s.channelId)),
      users: [...userIds].map((id) => this.db.users[id]).filter(Boolean),
    };
  }

  watchSpace() {}

  async createSpace(input: CreateSpaceInput): Promise<Space> {
    if (!input.name.trim()) throw new SpacesError('Give your Space a name.');
    const inst = instantiateTemplate({ templateId: input.templateId, name: input.name, mode: input.mode, ownerId: this.me, iconUrl: input.iconUrl, accent: input.accent });
    const id = inst.space.id;
    this.db.spaces[id] = inst.space;
    this.db.roles[id] = inst.roles;
    this.db.channels[id] = inst.channels;
    this.db.members[id] = [inst.owner];
    if (inst.space.systemChannelId) {
      const welcome: ChannelMessage = {
        id: generateUUID(), channelId: inst.space.systemChannelId, spaceId: id, authorId: this.me, kind: 'system',
        content: `Welcome to **${inst.space.name}**! This is the beginning of your Space. Invite friends to get started.`,
        mentions: [], mentionRoles: [], mentionEveryone: false, attachments: [], reactions: [], pinned: false, createdAt: nowIso(),
      };
      this.db.messages[welcome.channelId] = [welcome];
      this.db.readStates[welcome.channelId] = { channelId: welcome.channelId, lastReadMessageId: welcome.id, mentionCount: 0 };
    }
    this.audit(id, 'SPACE_UPDATE', `created the Space ${inst.space.name}`);
    this.persist();
    this.emit({ type: 'space.upsert', space: { ...inst.space } });
    return { ...inst.space };
  }

  async updateSpace(spaceId: string, patch: Partial<Space>) {
    this.requireBase(spaceId, P.MANAGE_SPACE, 'Manage Space');
    const s = this.space(spaceId);
    Object.assign(s, patch);
    this.audit(spaceId, 'SPACE_UPDATE', `updated ${Object.keys(patch).join(', ')}`);
    this.persist();
    this.emit({ type: 'space.upsert', space: { ...s } });
  }

  async deleteSpace(spaceId: string) {
    if (this.space(spaceId).ownerId !== this.me) throw new SpacesError('Only the owner can delete a Space.');
    const chans = this.db.channels[spaceId] || [];
    chans.forEach((c) => delete this.db.messages[c.id]);
    delete this.db.spaces[spaceId];
    delete this.db.channels[spaceId];
    delete this.db.roles[spaceId];
    delete this.db.members[spaceId];
    this.db.voice = this.db.voice.filter((v) => v.spaceId !== spaceId);
    this.persist();
    this.emit({ type: 'space.remove', spaceId });
  }

  async leaveSpace(spaceId: string) {
    if (this.space(spaceId).ownerId === this.me) throw new SpacesError('Transfer ownership or delete the Space before leaving.');
    this.db.members[spaceId] = (this.db.members[spaceId] || []).filter((m) => m.userId !== this.me);
    this.db.voice = this.db.voice.filter((v) => !(v.userId === this.me && v.spaceId === spaceId));
    this.persist();
    this.emit({ type: 'space.remove', spaceId });
  }

  // ── channels ───────────────────────────────────────────────────────────
  async createChannel(input: CreateChannelInput): Promise<Channel> {
    const spaceId = input.spaceId;
    const parent = input.parentId ? this.findChannel(input.parentId) : null;
    if (parent) this.requireChan(parent, P.MANAGE_CHANNELS, 'Manage Channels');
    else this.requireBase(spaceId, P.MANAGE_CHANNELS, 'Manage Channels');
    const name = input.type === 'category' || isVoiceLike(input.type)
      ? input.name.trim()
      : input.name.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9_\-À-￿]/g, '');
    if (!name) throw new SpacesError('Channel name is required.');
    const list = (this.db.channels[spaceId] ||= []);
    const siblings = list.filter((c) => (c.parentId ?? null) === (input.parentId ?? null) && !isThread(c.type));
    let overwrites: Overwrite[] = parent ? parent.overwrites.map((o) => ({ ...o })) : [];
    if (input.isPrivate) {
      overwrites = overwrites.filter((o) => !(o.type === 0 && o.id === spaceId));
      overwrites.push({ type: 0, id: spaceId, allow: NONE, deny: P.VIEW_CHANNEL });
      for (const rid of input.allowRoleIds || []) overwrites.push({ type: 0, id: rid, allow: P.VIEW_CHANNEL, deny: NONE });
      // creator always keeps access
      overwrites.push({ type: 1, id: this.me, allow: P.VIEW_CHANNEL, deny: NONE });
    }
    const ch: Channel = {
      id: generateUUID(), spaceId, type: input.type, parentId: input.parentId ?? null, name, topic: input.topic ?? null,
      position: siblings.length, overwrites, synced: !input.isPrivate && !!parent, userLimit: input.userLimit ?? 0,
      bitrate: 64000, slowmodeSec: 0, createdAt: nowIso(), lastActivityAt: nowIso(),
      tags: input.type === 'forum' ? [{ id: generateUUID(), name: 'Question', emoji: '❓' }, { id: generateUUID(), name: 'Discussion', emoji: '💬' }] : undefined,
    };
    list.push(ch);
    this.audit(spaceId, 'CHANNEL_CREATE', `created ${input.type} channel ${name}`, ch.id);
    this.persist();
    this.emitChannel(ch);
    return { ...ch };
  }

  async updateChannel(channelId: string, patch: ChannelPatch) {
    const ch = this.findChannel(channelId);
    if (isThread(ch.type) && ch.ownerId === this.me && !('locked' in patch)) {
      // thread owners can rename / archive their own threads
    } else if (isThread(ch.type)) {
      this.requireChan(ch, P.MANAGE_THREADS, 'Manage Threads');
    } else {
      this.requireChan(ch, P.MANAGE_CHANNELS, 'Manage Channels');
    }
    Object.assign(ch, patch);
    this.audit(ch.spaceId, 'CHANNEL_UPDATE', `updated #${ch.name} (${Object.keys(patch).join(', ')})`, ch.id);
    this.persist();
    this.emitChannel(ch);
  }

  async deleteChannel(channelId: string) {
    const ch = this.findChannel(channelId);
    this.requireChan(ch, isThread(ch.type) ? P.MANAGE_THREADS : P.MANAGE_CHANNELS, 'Manage Channels');
    const list = this.db.channels[ch.spaceId];
    // children of a category move to root; threads are deleted
    for (const c of list) {
      if (c.parentId === ch.id) {
        if (isThread(c.type)) {
          delete this.db.messages[c.id];
        } else c.parentId = null;
      }
    }
    this.db.channels[ch.spaceId] = list.filter((c) => c.id !== ch.id && !(isThread(c.type) && c.parentId === ch.id));
    delete this.db.messages[ch.id];
    this.db.voice = this.db.voice.filter((v) => v.channelId !== ch.id);
    this.audit(ch.spaceId, 'CHANNEL_DELETE', `deleted #${ch.name}`, ch.id);
    this.persist();
    this.emit({ type: 'channel.remove', spaceId: ch.spaceId, channelId });
    for (const c of this.db.channels[ch.spaceId]) if (c.parentId === null) this.emitChannel(c);
  }

  async reorderChannels(spaceId: string, order: Array<{ id: string; parentId: string | null; position: number }>) {
    this.requireBase(spaceId, P.MANAGE_CHANNELS, 'Manage Channels');
    const list = this.db.channels[spaceId] || [];
    for (const o of order) {
      const c = list.find((x) => x.id === o.id);
      if (!c) continue;
      const parentChanged = (c.parentId ?? null) !== o.parentId;
      c.parentId = o.parentId;
      c.position = o.position;
      if (parentChanged && c.synced !== false && o.parentId) {
        const parent = list.find((x) => x.id === o.parentId);
        if (parent) c.overwrites = parent.overwrites.map((ow) => ({ ...ow }));
      }
      this.emitChannel(c);
    }
    this.persist();
  }

  async setOverwrite(channelId: string, ow: Overwrite) {
    const ch = this.findChannel(channelId);
    this.requireChan(ch, P.MANAGE_ROLES, 'Manage Permissions');
    if (!canGrant(this.memberOf(ch.spaceId), ow.allow | ow.deny, this.ctx(ch.spaceId))) {
      throw new SpacesError("You can't allow or deny permissions you don't have yourself.");
    }
    ow = { ...ow, deny: ow.deny & ~ow.allow };
    const list = ch.overwrites.filter((o) => !(o.type === ow.type && o.id === ow.id));
    if (ow.allow !== NONE || ow.deny !== NONE) list.push(ow);
    ch.overwrites = list;
    if (ch.type !== 'category') ch.synced = false;
    // Category edits propagate to synced children
    if (ch.type === 'category') {
      for (const c of this.db.channels[ch.spaceId]) {
        if (c.parentId === ch.id && c.synced) {
          c.overwrites = ch.overwrites.map((o) => ({ ...o }));
          this.emitChannel(c);
        }
      }
    }
    this.audit(ch.spaceId, 'OVERWRITE_UPDATE', `changed permissions on #${ch.name}`, ch.id);
    this.persist();
    this.emitChannel(ch);
  }

  async removeOverwrite(channelId: string, type: 0 | 1, targetId: string) {
    await this.setOverwrite(channelId, { type, id: targetId, allow: NONE, deny: NONE });
  }

  async syncWithCategory(channelId: string) {
    const ch = this.findChannel(channelId);
    this.requireChan(ch, P.MANAGE_ROLES, 'Manage Permissions');
    const parent = ch.parentId ? this.findChannel(ch.parentId) : null;
    if (!parent) throw new SpacesError('This channel is not in a category.');
    ch.overwrites = parent.overwrites.map((o) => ({ ...o }));
    ch.synced = true;
    this.persist();
    this.emitChannel(ch);
  }

  // ── roles ──────────────────────────────────────────────────────────────
  async createRole(spaceId: string, patch: RolePatch): Promise<Role> {
    this.requireBase(spaceId, P.MANAGE_ROLES, 'Manage Roles');
    const roles = this.db.roles[spaceId];
    if (roles.length >= 250) throw new SpacesError('Role limit reached (250).');
    const myTop = highestPosition(this.memberOf(spaceId), this.ctx(spaceId));
    // new role goes just below the actor's highest role (or top for owner)
    const pos = Number.isFinite(myTop) ? Math.max(1, myTop) : roles.length;
    for (const r of roles) if (r.position >= pos && r.position !== 0) r.position += 1;
    const role: Role = {
      id: generateUUID(), spaceId, name: patch.name?.trim() || 'new role', color: patch.color ?? 0,
      icon: patch.icon ?? null, position: pos, permissions: patch.permissions ?? NONE,
      hoist: patch.hoist ?? false, mentionable: patch.mentionable ?? false, selfAssignable: patch.selfAssignable ?? false,
    };
    if (!canGrant(this.memberOf(spaceId), role.permissions, this.ctx(spaceId))) role.permissions = NONE;
    roles.push(role);
    this.audit(spaceId, 'ROLE_CREATE', `created role ${role.name}`, role.id);
    this.persist();
    roles.forEach((r) => this.emit({ type: 'role.upsert', role: { ...r } }));
    return { ...role };
  }

  async updateRole(roleId: string, spaceId: string, patch: RolePatch) {
    const role = this.db.roles[spaceId]?.find((r) => r.id === roleId);
    if (!role) throw new SpacesError('Role not found');
    const ctx = this.ctx(spaceId);
    const actor = this.memberOf(spaceId);
    const isEveryone = role.id === spaceId;
    if (!isEveryone && !canManageRole(actor, role, ctx)) throw new SpacesError("You can only edit roles below your highest role.");
    if (isEveryone) this.requireBase(spaceId, P.MANAGE_ROLES, 'Manage Roles');
    if (patch.permissions !== undefined) {
      const changed = patch.permissions ^ role.permissions;
      if (!canGrant(actor, changed, ctx)) throw new SpacesError("You can't change permissions you don't have yourself.");
    }
    if (isEveryone) {
      delete patch.name;
      delete patch.color;
      delete patch.hoist;
    }
    Object.assign(role, patch);
    this.audit(spaceId, 'ROLE_UPDATE', `updated role ${role.name}`, role.id);
    this.persist();
    this.emit({ type: 'role.upsert', role: { ...role } });
  }

  async deleteRole(roleId: string, spaceId: string) {
    const roles = this.db.roles[spaceId];
    const role = roles?.find((r) => r.id === roleId);
    if (!role || role.id === spaceId) throw new SpacesError("@everyone can't be deleted.");
    if (!canManageRole(this.memberOf(spaceId), role, this.ctx(spaceId))) throw new SpacesError('You can only delete roles below your highest role.');
    this.db.roles[spaceId] = roles.filter((r) => r.id !== roleId);
    for (const r of this.db.roles[spaceId]) if (r.position > role.position) r.position -= 1;
    for (const m of this.db.members[spaceId]) {
      if (m.roleIds.includes(roleId)) {
        m.roleIds = m.roleIds.filter((x) => x !== roleId);
        this.emit({ type: 'member.upsert', member: { ...m } });
      }
    }
    for (const c of this.db.channels[spaceId]) {
      const before = c.overwrites.length;
      c.overwrites = c.overwrites.filter((o) => !(o.type === 0 && o.id === roleId));
      if (c.overwrites.length !== before) this.emitChannel(c);
    }
    this.audit(spaceId, 'ROLE_DELETE', `deleted role ${role.name}`, roleId);
    this.persist();
    this.emit({ type: 'role.remove', spaceId, roleId });
    this.db.roles[spaceId].forEach((r) => this.emit({ type: 'role.upsert', role: { ...r } }));
  }

  async reorderRoles(spaceId: string, orderedIds: string[]) {
    this.requireBase(spaceId, P.MANAGE_ROLES, 'Manage Roles');
    const ctx = this.ctx(spaceId);
    const actor = this.memberOf(spaceId);
    const myTop = highestPosition(actor, ctx);
    const roles = this.db.roles[spaceId];
    const n = orderedIds.length;
    const newPos = new Map<string, number>();
    orderedIds.forEach((id, i) => newPos.set(id, n - i));
    for (const r of roles) {
      if (r.id === spaceId) continue;
      const np = newPos.get(r.id);
      if (np === undefined || np === r.position) continue;
      if (r.position >= myTop || np >= myTop) throw new SpacesError("You can't move roles at or above your highest role.");
    }
    for (const r of roles) {
      const np = newPos.get(r.id);
      if (np !== undefined) r.position = np;
    }
    this.audit(spaceId, 'ROLE_UPDATE', 'reordered roles');
    this.persist();
    roles.forEach((r) => this.emit({ type: 'role.upsert', role: { ...r } }));
  }

  async setMemberRoles(spaceId: string, userId: string, roleIds: string[]) {
    const ctx = this.ctx(spaceId);
    const actor = this.memberOf(spaceId);
    const target = this.memberOf(spaceId, userId);
    if (!target) throw new SpacesError('Member not found');
    const before = new Set(target.roleIds);
    const after = new Set(roleIds.filter((r) => r !== spaceId));
    const changed = [...before].filter((r) => !after.has(r)).concat([...after].filter((r) => !before.has(r)));
    for (const rid of changed) {
      const role = ctx.roles.find((r) => r.id === rid);
      if (!role) continue;
      const selfServe = userId === this.me && role.selfAssignable;
      if (!selfServe && !canManageRole(actor, role, ctx)) throw new SpacesError(`You can't assign or remove ${role.name}.`);
    }
    target.roleIds = [...after];
    this.audit(spaceId, 'MEMBER_ROLE_UPDATE', `updated roles for ${this.db.users[userId]?.displayName ?? 'member'}`, userId);
    this.persist();
    this.emit({ type: 'member.upsert', member: { ...target } });
    // visibility may have changed — resend snapshot for me
    if (userId === this.me) this.emit({ type: 'snapshot', snapshot: await this.getSnapshot(spaceId) });
  }

  async setNickname(spaceId: string, userId: string, nickname: string | null) {
    const target = this.memberOf(spaceId, userId);
    if (!target) throw new SpacesError('Member not found');
    if (userId === this.me) this.requireBase(spaceId, P.CHANGE_NICKNAME, 'Change Nickname');
    else if (!canModerate(this.memberOf(spaceId), target, P.MANAGE_NICKNAMES, this.ctx(spaceId))) throw new SpacesError("You can't change this member's nickname.");
    target.nickname = nickname?.trim() || null;
    this.persist();
    this.emit({ type: 'member.upsert', member: { ...target } });
  }

  // ── messages ───────────────────────────────────────────────────────────
  async fetchMessages(channelId: string, before?: string | null, limit = 50): Promise<ChannelMessage[]> {
    const ch = this.findChannel(channelId);
    const perms = this.chanPerms(ch);
    if (!has(perms, P.VIEW_CHANNEL)) throw new SpacesError('You do not have access to this channel.');
    let list = [...(this.db.messages[channelId] || [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (!has(perms, P.READ_MESSAGE_HISTORY)) {
      const joined = this.memberOf(ch.spaceId)?.joinedAt ?? nowIso();
      list = list.filter((m) => m.createdAt >= joined);
    }
    if (before) {
      const idx = list.findIndex((m) => m.id === before);
      if (idx >= 0) list = list.slice(0, idx);
    }
    return list.slice(-limit).map((m) => ({ ...m, reactions: m.reactions.map((r) => ({ ...r, userIds: [...r.userIds] })) }));
  }

  private guardianCheck(ch: Channel, content: string) {
    const rules = this.db.guardian.filter((r) => r.spaceId === ch.spaceId && r.enabled);
    const member = this.memberOf(ch.spaceId);
    if (has(this.basePerms(ch.spaceId), P.ADMINISTRATOR)) return;
    for (const r of rules) {
      if (member && r.exemptRoleIds.some((id) => member.roleIds.includes(id))) continue;
      const lower = content.toLowerCase();
      let hit = false;
      if (r.kind === 'keyword') hit = r.keywords.some((k) => k && lower.includes(k.toLowerCase()));
      if (r.kind === 'invites') hit = /(vero\.app\/s\/|discord\.gg\/)/i.test(content);
      if (r.kind === 'links') hit = /https?:\/\//i.test(content);
      if (r.kind === 'mention_spam') hit = parseMentions(content).users.length > (r.mentionLimit ?? 5);
      if (hit) {
        this.audit(ch.spaceId, 'GUARDIAN_BLOCK', `Guardian blocked a message in #${ch.name} (rule: ${r.name})`);
        throw new SpacesError(`🛡️ Blocked by Guardian: “${r.name}”.`);
      }
    }
  }

  async sendMessage(input: SendMessageInput): Promise<ChannelMessage> {
    const ch = this.findChannel(input.channelId);
    const perms = this.chanPerms(ch);
    const member = this.memberOf(ch.spaceId);
    if (member?.timedOutUntil && new Date(member.timedOutUntil).getTime() > Date.now()) {
      throw new SpacesError('You are timed out and can’t send messages right now.');
    }
    if (isThread(ch.type)) {
      if (!has(perms, P.SEND_MESSAGES_IN_THREADS)) throw new SpacesError('You can’t send messages in threads here.');
      if (ch.locked && !has(perms, P.MANAGE_THREADS)) throw new SpacesError('This thread is locked.');
    } else if (!has(perms, P.SEND_MESSAGES)) {
      throw new SpacesError('You do not have permission to send messages in this channel.');
    }
    const content = input.content.trim();
    if (!content && !input.attachments?.length) throw new SpacesError('Message is empty.');
    if (content.length > 4000) throw new SpacesError('Message is too long (4000 max).');
    if (ch.slowmodeSec && !has(perms, P.BYPASS_SLOWMODE) && !has(perms, P.MANAGE_MESSAGES)) {
      const key = `${ch.id}:${this.me}`;
      const last = this.db.slowmode[key] || 0;
      const wait = ch.slowmodeSec * 1000 - (Date.now() - last);
      if (wait > 0) throw new SpacesError(`Slowmode is on. Wait ${Math.ceil(wait / 1000)}s.`);
      this.db.slowmode[key] = Date.now();
    }
    this.guardianCheck(ch, content);
    const mentions = parseMentions(content);
    if (mentions.everyone && !has(perms, P.MENTION_EVERYONE)) mentions.everyone = false;
    const roles = this.db.roles[ch.spaceId] || [];
    mentions.roles = mentions.roles.filter((rid) => roles.find((r) => r.id === rid)?.mentionable || has(perms, P.MENTION_EVERYONE));
    const space = this.space(ch.spaceId);
    const m: ChannelMessage = {
      id: generateUUID(), channelId: ch.id, spaceId: ch.spaceId, authorId: this.me,
      kind: input.replyToId ? 'reply' : 'default', content, replyToId: input.replyToId ?? null,
      mentions: mentions.users, mentionRoles: mentions.roles, mentionEveryone: mentions.everyone,
      attachments: has(perms, P.ATTACH_FILES) ? input.attachments ?? [] : [], reactions: [], pinned: false,
      createdAt: nowIso(), encrypted: space.mode === 'private',
    };
    (this.db.messages[ch.id] ||= []).push(m);
    ch.lastMessageId = m.id;
    ch.lastActivityAt = m.createdAt;
    if (isThread(ch.type)) ch.messageCount = (ch.messageCount || 0) + 1;
    this.db.readStates[ch.id] = { channelId: ch.id, lastReadMessageId: m.id, mentionCount: 0 };
    this.persist();
    this.emit({ type: 'message.upsert', message: { ...m } });
    this.emitChannel(ch);
    this.simulateReply(ch, content);
    return { ...m };
  }

  private simulateReply(ch: Channel, content: string) {
    if (Math.random() < 0.25 && !/\?|@|hey|hi|yo/i.test(content)) return;
    const candidates = (this.db.members[ch.spaceId] || [])
      .map((m) => m.userId)
      .filter((u) => u !== this.me && this.db.users[u]?.status !== 'offline' && !this.db.users[u]?.isBot)
      .filter((u) => has(this.chanPerms(ch, u), P.SEND_MESSAGES) || has(this.chanPerms(ch, u), P.SEND_MESSAGES_IN_THREADS));
    if (!candidates.length) return;
    const who = pick(candidates);
    this.later(700 + Math.random() * 900, () => this.emit({ type: 'typing', channelId: ch.id, userId: who }));
    this.later(2600 + Math.random() * 2200, () => {
      if (!this.db.channels[ch.spaceId]?.some((c) => c.id === ch.id)) return;
      const mentionMe = /\?/.test(content) && Math.random() < 0.5;
      const reply: ChannelMessage = {
        id: generateUUID(), channelId: ch.id, spaceId: ch.spaceId, authorId: who, kind: 'default',
        content: (mentionMe ? `<@${this.me}> ` : '') + pick(CANNED_REPLIES),
        mentions: mentionMe ? [this.me] : [], mentionRoles: [], mentionEveryone: false, attachments: [],
        reactions: [], pinned: false, createdAt: nowIso(), encrypted: this.db.spaces[ch.spaceId]?.mode === 'private',
      };
      (this.db.messages[ch.id] ||= []).push(reply);
      ch.lastMessageId = reply.id;
      ch.lastActivityAt = reply.createdAt;
      const rs = (this.db.readStates[ch.id] ||= { channelId: ch.id, mentionCount: 0 });
      if (mentionMe) rs.mentionCount += 1;
      this.persist();
      this.emit({ type: 'message.upsert', message: { ...reply } });
      this.emitChannel(ch);
      // Sometimes someone reacts to my last message
      const mine = [...(this.db.messages[ch.id] || [])].reverse().find((x) => x.authorId === this.me);
      if (mine && Math.random() < 0.6) {
        const emoji = pick(['👍', '🔥', '😂', '❤️', '💯']);
        const r = mine.reactions.find((x) => x.emoji === emoji);
        if (r) {
          if (!r.userIds.includes(who)) r.userIds.push(who);
        } else mine.reactions.push({ emoji, userIds: [who] });
        this.emit({ type: 'message.upsert', message: { ...mine, reactions: mine.reactions.map((x) => ({ ...x, userIds: [...x.userIds] })) } });
      }
    });
  }

  private findMessage(channelId: string, messageId: string) {
    const m = this.db.messages[channelId]?.find((x) => x.id === messageId);
    if (!m) throw new SpacesError('Message not found');
    return m;
  }

  async editMessage(messageId: string, channelId: string, content: string) {
    const m = this.findMessage(channelId, messageId);
    if (m.authorId !== this.me) throw new SpacesError('You can only edit your own messages.');
    const ch = this.findChannel(channelId);
    this.guardianCheck(ch, content);
    m.content = content.trim();
    m.editedAt = nowIso();
    const mentions = parseMentions(m.content);
    m.mentions = mentions.users;
    this.persist();
    this.emit({ type: 'message.upsert', message: { ...m } });
  }

  async deleteMessage(messageId: string, channelId: string) {
    const m = this.findMessage(channelId, messageId);
    const ch = this.findChannel(channelId);
    if (m.authorId !== this.me) {
      this.requireChan(ch, P.MANAGE_MESSAGES, 'Manage Messages');
      this.audit(ch.spaceId, 'MESSAGE_DELETE', `deleted a message by ${this.db.users[m.authorId]?.displayName} in #${ch.name}`, m.authorId);
    }
    this.db.messages[channelId] = this.db.messages[channelId].filter((x) => x.id !== messageId);
    this.persist();
    this.emit({ type: 'message.remove', channelId, messageId });
  }

  async toggleReaction(messageId: string, channelId: string, emoji: string) {
    const m = this.findMessage(channelId, messageId);
    const ch = this.findChannel(channelId);
    const existing = m.reactions.find((r) => r.emoji === emoji);
    if (!existing) this.requireChan(ch, P.ADD_REACTIONS, 'Add Reactions');
    if (existing?.userIds.includes(this.me)) {
      existing.userIds = existing.userIds.filter((u) => u !== this.me);
      if (!existing.userIds.length) m.reactions = m.reactions.filter((r) => r !== existing);
    } else if (existing) existing.userIds.push(this.me);
    else m.reactions.push({ emoji, userIds: [this.me] });
    this.persist();
    this.emit({ type: 'message.upsert', message: { ...m, reactions: m.reactions.map((r) => ({ ...r, userIds: [...r.userIds] })) } });
  }

  async setPinned(messageId: string, channelId: string, pinned: boolean) {
    const ch = this.findChannel(channelId);
    const perms = this.chanPerms(ch);
    if (!has(perms, P.PIN_MESSAGES) && !has(perms, P.MANAGE_MESSAGES)) throw new SpacesError('You need the Pin Messages permission.');
    const m = this.findMessage(channelId, messageId);
    m.pinned = pinned;
    this.audit(ch.spaceId, 'MESSAGE_PIN', `${pinned ? 'pinned' : 'unpinned'} a message in #${ch.name}`, m.id);
    this.persist();
    this.emit({ type: 'message.upsert', message: { ...m } });
  }

  sendTyping() {}

  async createThread(input: CreateThreadInput): Promise<Channel> {
    const parent = this.findChannel(input.parentChannelId);
    const perms = this.chanPerms(parent);
    const isForum = parent.type === 'forum';
    if (isForum) {
      if (!has(perms, P.SEND_MESSAGES)) throw new SpacesError('You can’t create posts in this forum.');
      if (parent.requireTag && !input.tagIds?.length) throw new SpacesError('This forum requires at least one tag.');
    } else if (!has(perms, input.isPrivate ? P.CREATE_PRIVATE_THREADS : P.CREATE_PUBLIC_THREADS)) {
      throw new SpacesError('You can’t create threads here.');
    }
    const name = input.name.trim();
    if (!name) throw new SpacesError('Give it a title.');
    const th: Channel = {
      id: generateUUID(), spaceId: parent.spaceId, type: input.isPrivate ? 'private_thread' : 'public_thread',
      parentId: parent.id, name, position: 0, overwrites: [], ownerId: this.me, appliedTags: input.tagIds ?? [],
      messageCount: 0, createdAt: nowIso(), lastActivityAt: nowIso(), starterMessageId: input.fromMessageId ?? null,
    };
    this.db.channels[parent.spaceId].push(th);
    if (input.fromMessageId) {
      const src = this.db.messages[parent.id]?.find((m) => m.id === input.fromMessageId);
      if (src) {
        src.threadId = th.id;
        this.emit({ type: 'message.upsert', message: { ...src } });
      }
    }
    this.audit(parent.spaceId, 'THREAD_CREATE', `created thread ${name} in #${parent.name}`, th.id);
    this.persist();
    this.emitChannel(th);
    if (input.content?.trim()) await this.sendMessage({ channelId: th.id, content: input.content, nonce: generateUUID() });
    return { ...th };
  }

  async searchMessages(spaceId: string, query: string): Promise<ChannelMessage[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const fromMatch = q.match(/from:(\S+)/);
    const text = q.replace(/from:\S+/, '').trim();
    const out: ChannelMessage[] = [];
    for (const ch of this.db.channels[spaceId] || []) {
      if (!has(this.chanPerms(ch), P.VIEW_CHANNEL)) continue;
      for (const m of this.db.messages[ch.id] || []) {
        if (fromMatch) {
          const u = this.db.users[m.authorId];
          if (!u || !(u.username.toLowerCase().includes(fromMatch[1]) || u.displayName.toLowerCase().includes(fromMatch[1]))) continue;
        }
        if (text && !m.content.toLowerCase().includes(text)) continue;
        out.push({ ...m });
      }
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50);
  }

  // ── read state & notifications ─────────────────────────────────────────
  async ackChannel(channelId: string, messageId: string) {
    this.db.readStates[channelId] = { channelId, lastReadMessageId: messageId, mentionCount: 0 };
    this.persist();
  }
  async getReadStates() {
    return Object.values(this.db.readStates).map((r) => ({ ...r }));
  }
  async getNotificationSettings() {
    return this.db.notif.map((n) => ({ ...n }));
  }
  async setNotificationSetting(setting: NotificationSetting) {
    this.db.notif = this.db.notif.filter((n) => !(n.spaceId === setting.spaceId && (n.channelId ?? null) === (setting.channelId ?? null)));
    this.db.notif.push(setting);
    this.persist();
  }

  // ── invites & membership ───────────────────────────────────────────────
  async createInvite(spaceId: string, opts: { maxUses: number; maxAgeSec: number; channelId?: string | null }) {
    this.requireBase(spaceId, P.CREATE_INVITE, 'Create Invite');
    const inv: Invite = { code: randomCode(), spaceId, channelId: opts.channelId ?? null, inviterId: this.me, maxUses: opts.maxUses, uses: 0, maxAgeSec: opts.maxAgeSec, createdAt: nowIso() };
    this.db.invites.push(inv);
    this.audit(spaceId, 'INVITE_CREATE', `created invite ${inv.code}`);
    this.persist();
    return { ...inv };
  }
  async listInvites(spaceId: string) {
    return this.db.invites.filter((i) => i.spaceId === spaceId && !this.inviteExpired(i)).map((i) => ({ ...i }));
  }
  private inviteExpired(i: Invite) {
    if (i.maxUses && i.uses >= i.maxUses) return true;
    if (i.maxAgeSec && Date.now() - new Date(i.createdAt).getTime() > i.maxAgeSec * 1000) return true;
    return false;
  }
  async revokeInvite(code: string) {
    const inv = this.db.invites.find((i) => i.code === code);
    if (!inv) return;
    if (inv.inviterId !== this.me) this.requireBase(inv.spaceId, P.MANAGE_SPACE, 'Manage Space');
    this.db.invites = this.db.invites.filter((i) => i.code !== code);
    this.audit(inv.spaceId, 'INVITE_DELETE', `revoked invite ${code}`);
    this.persist();
  }
  private onlineCount(spaceId: string) {
    return (this.db.members[spaceId] || []).filter((m) => (this.db.users[m.userId]?.status ?? 'offline') !== 'offline').length;
  }
  async previewInvite(code: string): Promise<InvitePreview | null> {
    const clean = code.trim().replace(/^.*\/s\//, '');
    const inv = this.db.invites.find((i) => i.code === clean);
    if (!inv || this.inviteExpired(inv)) return null;
    const s = this.db.spaces[inv.spaceId];
    if (!s) return null;
    return {
      code: inv.code,
      space: { id: s.id, name: s.name, iconUrl: s.iconUrl, accent: s.accent, mode: s.mode, description: s.description },
      memberCount: this.db.members[s.id]?.length ?? 0,
      onlineCount: this.onlineCount(s.id),
      alreadyMember: this.isMember(s.id),
    };
  }
  private join(spaceId: string): Space {
    if (this.db.bans.some((b) => b.spaceId === spaceId && b.userId === this.me)) throw new SpacesError('You are banned from this Space.');
    if (!this.isMember(spaceId)) {
      this.db.members[spaceId].push({ spaceId, userId: this.me, roleIds: [], joinedAt: nowIso() });
      const s = this.db.spaces[spaceId];
      s.memberCount = this.db.members[spaceId].length;
      if (s.systemChannelId) {
        const j: ChannelMessage = {
          id: generateUUID(), channelId: s.systemChannelId, spaceId, authorId: this.me, kind: 'join', content: '',
          mentions: [], mentionRoles: [], mentionEveryone: false, attachments: [], reactions: [], pinned: false, createdAt: nowIso(),
        };
        (this.db.messages[s.systemChannelId] ||= []).push(j);
      }
      this.db.discoverable = this.db.discoverable.filter((d) => d !== spaceId);
    }
    this.persist();
    const s = { ...this.db.spaces[spaceId] };
    this.emit({ type: 'space.upsert', space: s });
    return s;
  }
  async acceptInvite(code: string) {
    const clean = code.trim().replace(/^.*\/s\//, '');
    const inv = this.db.invites.find((i) => i.code === clean);
    if (!inv || this.inviteExpired(inv)) throw new SpacesError('This invite is invalid or has expired.');
    inv.uses += 1;
    return this.join(inv.spaceId);
  }
  async listDiscoverable(query?: string) {
    const q = (query || '').toLowerCase();
    return Object.values(this.db.spaces)
      .filter((s) => s.isDiscoverable && s.mode === 'community')
      .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q))
      .map((s) => ({ id: s.id, name: s.name, iconUrl: s.iconUrl, accent: s.accent, mode: s.mode, description: s.description, memberCount: this.db.members[s.id]?.length ?? 0, onlineCount: this.onlineCount(s.id) }));
  }
  async joinDiscoverable(spaceId: string) {
    const s = this.space(spaceId);
    if (!s.isDiscoverable) throw new SpacesError('This Space is invite-only.');
    return this.join(spaceId);
  }

  // ── moderation ─────────────────────────────────────────────────────────
  private requireModerate(spaceId: string, userId: string, flag: bigint, what: string) {
    const ok = canModerate(this.memberOf(spaceId), this.memberOf(spaceId, userId), flag, this.ctx(spaceId));
    if (!ok) throw new SpacesError(`You can't ${what} this member (missing permission or they have an equal/higher role).`);
  }
  private removeMember(spaceId: string, userId: string) {
    this.db.members[spaceId] = this.db.members[spaceId].filter((m) => m.userId !== userId);
    this.db.spaces[spaceId].memberCount = this.db.members[spaceId].length;
    const vs = this.db.voice.find((v) => v.userId === userId && v.spaceId === spaceId);
    if (vs) {
      this.db.voice = this.db.voice.filter((v) => v !== vs);
      this.emit({ type: 'voice.remove', userId, channelId: vs.channelId });
    }
    this.emit({ type: 'member.remove', spaceId, userId });
  }
  async kickMember(spaceId: string, userId: string, reason?: string) {
    this.requireModerate(spaceId, userId, P.KICK_MEMBERS, 'kick');
    this.removeMember(spaceId, userId);
    this.audit(spaceId, 'MEMBER_KICK', `kicked ${this.db.users[userId]?.displayName}`, userId, reason);
    this.persist();
  }
  async banMember(spaceId: string, userId: string, opts: { reason?: string; purgeSeconds?: number }) {
    this.requireModerate(spaceId, userId, P.BAN_MEMBERS, 'ban');
    this.removeMember(spaceId, userId);
    this.db.bans.push({ spaceId, userId, reason: opts.reason ?? null, bannedBy: this.me, createdAt: nowIso() });
    if (opts.purgeSeconds) {
      const cutoff = Date.now() - opts.purgeSeconds * 1000;
      for (const ch of this.db.channels[spaceId]) {
        const list = this.db.messages[ch.id];
        if (!list) continue;
        const removed = list.filter((m) => m.authorId === userId && new Date(m.createdAt).getTime() >= cutoff);
        this.db.messages[ch.id] = list.filter((m) => !removed.includes(m));
        removed.forEach((m) => this.emit({ type: 'message.remove', channelId: ch.id, messageId: m.id }));
      }
    }
    this.audit(spaceId, 'MEMBER_BAN_ADD', `banned ${this.db.users[userId]?.displayName}`, userId, opts.reason);
    this.persist();
  }
  async unbanMember(spaceId: string, userId: string) {
    this.requireBase(spaceId, P.BAN_MEMBERS, 'Ban Members');
    this.db.bans = this.db.bans.filter((b) => !(b.spaceId === spaceId && b.userId === userId));
    this.audit(spaceId, 'MEMBER_BAN_REMOVE', `unbanned ${this.db.users[userId]?.displayName}`, userId);
    this.persist();
  }
  async listBans(spaceId: string) {
    this.requireBase(spaceId, P.BAN_MEMBERS, 'Ban Members');
    return this.db.bans.filter((b) => b.spaceId === spaceId).map((b) => ({ ...b }));
  }
  async timeoutMember(spaceId: string, userId: string, untilIso: string | null, reason?: string) {
    this.requireModerate(spaceId, userId, P.MODERATE_MEMBERS, 'timeout');
    const m = this.memberOf(spaceId, userId)!;
    m.timedOutUntil = untilIso;
    this.audit(spaceId, 'MEMBER_TIMEOUT', untilIso ? `timed out ${this.db.users[userId]?.displayName}` : `removed timeout from ${this.db.users[userId]?.displayName}`, userId, reason);
    this.persist();
    this.emit({ type: 'member.upsert', member: { ...m } });
  }
  async listAuditLog(spaceId: string) {
    this.requireBase(spaceId, P.VIEW_AUDIT_LOG, 'View Audit Log');
    return this.db.audit.filter((a) => a.spaceId === spaceId).map((a) => ({ ...a }));
  }
  async listGuardianRules(spaceId: string) {
    return this.db.guardian.filter((g) => g.spaceId === spaceId).map((g) => ({ ...g }));
  }
  async saveGuardianRule(rule: GuardianRule) {
    this.requireBase(rule.spaceId, P.MANAGE_SPACE, 'Manage Space');
    this.db.guardian = this.db.guardian.filter((g) => g.id !== rule.id);
    this.db.guardian.push({ ...rule });
    this.audit(rule.spaceId, 'GUARDIAN_RULE_UPDATE', `saved Guardian rule ${rule.name}`);
    this.persist();
  }
  async deleteGuardianRule(spaceId: string, ruleId: string) {
    this.requireBase(spaceId, P.MANAGE_SPACE, 'Manage Space');
    this.db.guardian = this.db.guardian.filter((g) => g.id !== ruleId);
    this.persist();
  }

  // ── voice & stage ──────────────────────────────────────────────────────
  async joinVoice(channelId: string): Promise<VoiceJoinResult> {
    const ch = this.findChannel(channelId);
    const perms = this.chanPerms(ch);
    if (!has(perms, P.CONNECT)) throw new SpacesError('You don’t have permission to connect to this channel.');
    const inRoom = this.db.voice.filter((v) => v.channelId === channelId && v.userId !== this.me);
    if (ch.type === 'voice' && ch.userLimit && inRoom.length >= ch.userLimit && !has(perms, P.MOVE_MEMBERS)) {
      throw new SpacesError(`This channel is full (${ch.userLimit}/${ch.userLimit}).`);
    }
    const prev = this.db.voice.find((v) => v.userId === this.me);
    if (prev) {
      this.db.voice = this.db.voice.filter((v) => v !== prev);
      this.emit({ type: 'voice.remove', userId: this.me, channelId: prev.channelId });
    }
    const isStageMod = ch.type === 'stage' && has(perms, P.MUTE_MEMBERS) && has(perms, P.MOVE_MEMBERS);
    const stage = this.db.stages.find((s) => s.channelId === channelId);
    const state: VoiceState = {
      userId: this.me, spaceId: ch.spaceId, channelId, selfMute: ch.type === 'stage' ? true : !has(perms, P.SPEAK),
      selfDeaf: false, serverMute: false, serverDeaf: false, selfVideo: false, selfStream: false,
      suppress: ch.type === 'stage' ? !(isStageMod && (!stage || stage.startedBy === this.me)) : false,
      joinedAt: nowIso(),
    };
    this.db.voice.push(state);
    this.persist();
    this.emit({ type: 'voice.upsert', state: { ...state } });
    return { state: { ...state }, livekit: null };
  }

  async leaveVoice() {
    const prev = this.db.voice.find((v) => v.userId === this.me);
    if (!prev) return;
    this.db.voice = this.db.voice.filter((v) => v !== prev);
    this.persist();
    this.emit({ type: 'voice.remove', userId: this.me, channelId: prev.channelId });
  }

  async updateVoice(patch: VoicePatch) {
    const vs = this.db.voice.find((v) => v.userId === this.me);
    if (!vs) return;
    const ch = this.findChannel(vs.channelId);
    const perms = this.chanPerms(ch);
    if (patch.selfMute === false && vs.serverMute) throw new SpacesError('You were muted by a moderator.');
    if (patch.selfMute === false && ch.type === 'voice' && !has(perms, P.SPEAK)) throw new SpacesError('You don’t have permission to speak here.');
    if ((patch.selfVideo || patch.selfStream) && !has(perms, P.STREAM)) throw new SpacesError('You don’t have the Video permission here.');
    if (patch.selfMute !== undefined) vs.selfMute = patch.selfMute;
    if (patch.selfDeaf !== undefined) {
      vs.selfDeaf = patch.selfDeaf;
      if (patch.selfDeaf) vs.selfMute = true;
    }
    if (patch.selfVideo !== undefined) vs.selfVideo = patch.selfVideo;
    if (patch.selfStream !== undefined) vs.selfStream = patch.selfStream;
    if (patch.requestToSpeak !== undefined) {
      if (patch.requestToSpeak && !has(perms, P.REQUEST_TO_SPEAK)) throw new SpacesError('You can’t request to speak here.');
      vs.requestToSpeakAt = patch.requestToSpeak ? nowIso() : null;
      if (patch.requestToSpeak) {
        // Demo: a stage moderator approves after a moment
        this.later(3500, () => {
          const cur = this.db.voice.find((v) => v.userId === this.me && v.channelId === vs.channelId);
          if (cur && cur.requestToSpeakAt) {
            cur.suppress = false;
            cur.requestToSpeakAt = null;
            this.persist();
            this.emit({ type: 'voice.upsert', state: { ...cur } });
          }
        });
      }
    }
    this.persist();
    this.emit({ type: 'voice.upsert', state: { ...vs } });
  }

  async moderateVoice(spaceId: string, userId: string, action: { serverMute?: boolean; serverDeaf?: boolean; moveTo?: string | null; suppress?: boolean }) {
    const vs = this.db.voice.find((v) => v.userId === userId && v.spaceId === spaceId);
    if (!vs) throw new SpacesError('That member is not in voice.');
    const ch = this.findChannel(vs.channelId);
    const perms = this.chanPerms(ch);
    const name = this.db.users[userId]?.displayName ?? 'member';
    const isSelf = userId === this.me;
    if (!isSelf) {
      const targetTop = highestPosition(this.memberOf(spaceId, userId), this.ctx(spaceId));
      const myTop = highestPosition(this.memberOf(spaceId), this.ctx(spaceId));
      if (targetTop >= myTop && perms !== ALL) throw new SpacesError('They have an equal or higher role.');
    }
    if (action.serverMute !== undefined) {
      if (!has(perms, P.MUTE_MEMBERS)) throw new SpacesError('You need Mute Members.');
      vs.serverMute = action.serverMute;
      this.audit(spaceId, 'MEMBER_VOICE_MUTE', `${action.serverMute ? 'server muted' : 'unmuted'} ${name}`, userId);
    }
    if (action.serverDeaf !== undefined) {
      if (!has(perms, P.DEAFEN_MEMBERS)) throw new SpacesError('You need Deafen Members.');
      vs.serverDeaf = action.serverDeaf;
    }
    if (action.suppress !== undefined) {
      if (!isSelf && !has(perms, P.MUTE_MEMBERS)) throw new SpacesError('Only stage moderators can do that.');
      if (isSelf && action.suppress === false && !has(perms, P.MUTE_MEMBERS)) throw new SpacesError('Raise your hand to ask to speak.');
      vs.suppress = action.suppress;
      vs.requestToSpeakAt = null;
      if (!action.suppress && !isSelf) vs.selfMute = false;
    }
    if (action.moveTo !== undefined) {
      if (!has(perms, P.MOVE_MEMBERS)) throw new SpacesError('You need Move Members.');
      if (action.moveTo === null) {
        this.db.voice = this.db.voice.filter((v) => v !== vs);
        this.audit(spaceId, 'MEMBER_DISCONNECT', `disconnected ${name} from voice`, userId);
        this.persist();
        this.emit({ type: 'voice.remove', userId, channelId: ch.id });
        return;
      }
      const target = this.findChannel(action.moveTo);
      if (!has(this.chanPerms(target), P.CONNECT)) throw new SpacesError('You can’t move people to a channel you can’t join.');
      this.emit({ type: 'voice.remove', userId, channelId: vs.channelId });
      vs.channelId = target.id;
      this.audit(spaceId, 'MEMBER_MOVE', `moved ${name} to ${target.name}`, userId);
    }
    this.persist();
    this.emit({ type: 'voice.upsert', state: { ...vs } });
  }

  async startStage(channelId: string, topic: string) {
    const ch = this.findChannel(channelId);
    const perms = this.chanPerms(ch);
    if (!has(perms, P.MUTE_MEMBERS) || !has(perms, P.MOVE_MEMBERS)) throw new SpacesError('Only stage moderators can start a stage.');
    if (!topic.trim()) throw new SpacesError('Add a topic for your stage.');
    const stage: StageInstance = { channelId, topic: topic.trim(), startedBy: this.me, startedAt: nowIso() };
    this.db.stages = this.db.stages.filter((s) => s.channelId !== channelId);
    this.db.stages.push(stage);
    const mine = this.db.voice.find((v) => v.userId === this.me && v.channelId === channelId);
    if (mine) {
      mine.suppress = false;
      this.emit({ type: 'voice.upsert', state: { ...mine } });
    }
    this.audit(ch.spaceId, 'STAGE_START', `started stage “${stage.topic}”`, channelId);
    this.persist();
    this.emit({ type: 'stage.upsert', stage: { ...stage } });
    // Demo: audience trickles in
    const others = (this.db.members[ch.spaceId] || []).map((m) => m.userId).filter((u) => u !== this.me && this.db.users[u]?.status !== 'offline' && !this.db.voice.some((v) => v.userId === u));
    others.slice(0, 4).forEach((u, i) => this.later(1200 * (i + 1), () => {
      if (!this.db.stages.some((s) => s.channelId === channelId)) return;
      const st: VoiceState = { userId: u, spaceId: ch.spaceId, channelId, selfMute: true, selfDeaf: false, serverMute: false, serverDeaf: false, selfVideo: false, selfStream: false, suppress: true, joinedAt: nowIso(), requestToSpeakAt: i === 1 ? nowIso() : null };
      this.db.voice.push(st);
      this.emit({ type: 'voice.upsert', state: { ...st } });
    }));
  }

  async endStage(channelId: string) {
    const ch = this.findChannel(channelId);
    const perms = this.chanPerms(ch);
    if (!has(perms, P.MUTE_MEMBERS)) throw new SpacesError('Only stage moderators can end a stage.');
    this.db.stages = this.db.stages.filter((s) => s.channelId !== channelId);
    const leaving = this.db.voice.filter((v) => v.channelId === channelId && v.userId !== this.me);
    this.db.voice = this.db.voice.filter((v) => !leaving.includes(v));
    leaving.forEach((v) => this.emit({ type: 'voice.remove', userId: v.userId, channelId }));
    this.audit(ch.spaceId, 'STAGE_END', 'ended the stage', channelId);
    this.persist();
    this.emit({ type: 'stage.remove', channelId });
  }

  /** Fake speaking indicators for people in voice (and me if unmuted, via VoiceService). */
  private startSpeakingSim() {
    const speaking = new Set<string>();
    this.speakTimer = setInterval(() => {
      const mine = this.db.voice.find((v) => v.userId === this.me);
      const pool = this.db.voice.filter((v) => v.userId !== this.me && !v.selfMute && !v.serverMute && !v.suppress && (!mine || v.channelId === mine.channelId || Math.random() < 0.3));
      for (const v of pool) {
        const on = Math.random() < 0.35;
        if (on !== speaking.has(v.userId)) {
          if (on) speaking.add(v.userId);
          else speaking.delete(v.userId);
          this.emit({ type: 'voice.speaking', userId: v.userId, speaking: on });
        }
      }
      for (const id of [...speaking]) {
        if (!pool.some((v) => v.userId === id)) {
          speaking.delete(id);
          this.emit({ type: 'voice.speaking', userId: id, speaking: false });
        }
      }
    }, 650);
  }
}

