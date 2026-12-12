/**
 * SupabaseSpacesBackend — production implementation of SpacesBackend.
 *  - Reads: get_space_snapshot RPC + RLS-protected selects.
 *  - Writes: SECURITY DEFINER RPCs (supabase/migrations/002_spaces.sql).
 *  - Realtime: private broadcast topics space:<id>, chan:<id>, user:<id>.
 *  - Private Spaces: messages sealed with SpaceCryptoManager before they leave the device.
 *  - Voice: `voice-token` Edge Function mints LiveKit tokens; falls back to join_voice RPC
 *    (presence only) when LiveKit isn't configured.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../../core/network/supabase';
import { useAuthStore } from '../../auth/useAuthStore';
import { privateChannel } from '../../../core/network/realtime';
import { permsFromString } from '../permissions/bits';
import type {
  AuditEntry, Ban, Channel, ChannelMessage, GuardianRule, Invite, Member, NotificationSetting,
  Overwrite, ReadState, Role, Space, SpaceSnapshot, SpaceUser, StageInstance, VoiceState,
} from '../models';
import { parseMentions } from '../utils/mentions';
import { spaceCrypto } from '../crypto/SpaceCryptoManager';
import { instantiateTemplate } from './templateFactory';
import type {
  ChannelPatch, CreateChannelInput, CreateSpaceInput, CreateThreadInput, InvitePreview, RolePatch,
  SendMessageInput, SpaceEvent, SpaceEventListener, SpacesBackend, VoiceJoinResult, VoicePatch,
} from './SpacesBackend';

import { isSupabaseConfigured as configured } from '../../../core/network/supabase';

export function isSupabaseConfigured(): boolean {
  return configured;
}

// ── wire → model mappers ────────────────────────────────────────────────────
const toRole = (r: any): Role => ({ ...r, permissions: permsFromString(r.permissions) });
const toOverwrite = (o: any): Overwrite => ({ type: o.type, id: o.id, allow: permsFromString(o.allow), deny: permsFromString(o.deny) });
const toChannel = (c: any): Channel => ({ ...c, overwrites: (c.overwrites ?? []).map(toOverwrite), tags: c.tags ?? [], appliedTags: c.appliedTags ?? [] });
const toMember = (m: any): Member => ({ ...m, roleIds: m.roleIds ?? [] });

async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Request failed');
  return data as T;
}

export class SupabaseSpacesBackend implements SpacesBackend {
  readonly kind = 'supabase' as const;
  private me!: SpaceUser;
  private deviceId: string | null = null;
  private listeners = new Set<SpaceEventListener>();
  private topics = new Map<string, RealtimeChannel>();
  private spaces = new Map<string, Space & { keyVersion?: number }>();
  private channelSpace = new Map<string, string>();

  async init(me: SpaceUser) {
    this.me = me;
    this.deviceId = useAuthStore.getState().deviceId;
    spaceCrypto.setUser(me.id);
    await supabase.realtime.setAuth();
    this.listen(`spuser:${me.id}`);
  }

  dispose() {
    this.topics.forEach((ch) => supabase.removeChannel(ch));
    this.topics.clear();
    this.listeners.clear();
  }

  subscribe(listener: SpaceEventListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(e: SpaceEvent) {
    this.listeners.forEach((l) => l(e));
  }

  private listen(topic: string) {
    if (this.topics.has(topic)) return;
    const ch = privateChannel(topic);
    ch.on('broadcast', { event: 'ev' }, ({ payload }) => this.onWire(payload)).on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (payload?.channelId && payload?.userId) this.emit({ type: 'typing', channelId: payload.channelId, userId: payload.userId });
    });
    ch.subscribe();
    this.topics.set(topic, ch);
  }

  /** Convert wire events (bigints as strings, ciphertext) to SpaceEvents. */
  private async onWire(p: any) {
    if (!p?.type) return;
    switch (p.type) {
      case 'space.upsert':
        this.spaces.set(p.space.id, p.space);
        return this.emit({ type: 'space.upsert', space: p.space });
      case 'channel.upsert':
        this.channelSpace.set(p.channel.id, p.channel.spaceId);
        return this.emit({ type: 'channel.upsert', channel: toChannel(p.channel) });
      case 'role.upsert':
        return this.emit({ type: 'role.upsert', role: toRole(p.role) });
      case 'member.upsert':
        return this.emit({ type: 'member.upsert', member: toMember(p.member), user: p.user ?? undefined });
      case 'message.upsert':
        return this.emit({ type: 'message.upsert', message: await this.decode(p.message) });
      default:
        return this.emit(p as SpaceEvent);
    }
  }

  private async decode(m: any): Promise<ChannelMessage> {
    const base: ChannelMessage = { ...m, mentions: m.mentions ?? [], mentionRoles: m.mentionRoles ?? [], attachments: m.attachments ?? [], reactions: m.reactions ?? [] };
    if (m.ciphertext) {
      const pt = await spaceCrypto.open(m.spaceId, m.keyVersion ?? 1, m.ciphertext, this.deviceId);
      base.content = pt ?? '🔒 *Encrypted message — waiting for the key from another member.*';
      base.encrypted = true;
    }
    return base;
  }

  private keyVersion(spaceId: string) {
    return this.spaces.get(spaceId)?.keyVersion ?? 1;
  }

  // ── spaces ──────────────────────────────────────────────────────────────
  async listSpaces(): Promise<Space[]> {
    const { data, error } = await supabase.from('space_members').select('space_id').eq('user_id', this.me.id);
    if (error) throw new Error(error.message);
    const ids = (data ?? []).map((r: any) => r.space_id);
    if (!ids.length) return [];
    const { data: rows, error: e2 } = await supabase.from('spaces').select('*').in('id', ids).order('created_at');
    if (e2) throw new Error(e2.message);
    return (rows ?? []).map((s: any) => {
      const space: Space & { keyVersion: number } = {
        id: s.id, ownerId: s.owner_id, name: s.name, description: s.description, iconUrl: s.icon_url, bannerUrl: s.banner_url,
        accent: s.accent, mode: s.mode, isDiscoverable: s.is_discoverable, verificationLevel: s.verification_level,
        defaultNotifications: s.default_notifications, systemChannelId: s.system_channel_id, rulesChannelId: s.rules_channel_id,
        afkChannelId: s.afk_channel_id, memberCount: s.member_count, createdAt: s.created_at, keyVersion: s.key_version,
      };
      this.spaces.set(space.id, space);
      return space;
    });
  }

  async getSnapshot(spaceId: string): Promise<SpaceSnapshot> {
    const s = await rpc('space_get_snapshot', { p_space: spaceId });
    this.spaces.set(spaceId, s.space);
    this.listen(`space:${spaceId}`);
    const channels = (s.channels ?? []).map(toChannel);
    channels.forEach((c: Channel) => this.channelSpace.set(c.id, spaceId));
    if (s.space.mode === 'private') {
      spaceCrypto.ensureKeys(spaceId, s.space.keyVersion ?? 1, this.deviceId).catch(() => {});
    }
    return {
      space: s.space,
      roles: (s.roles ?? []).map(toRole),
      members: (s.members ?? []).map(toMember),
      channels,
      voiceStates: s.voiceStates ?? [],
      stages: (s.stages ?? []) as StageInstance[],
      users: (s.users ?? []).filter(Boolean),
    };
  }

  watchSpace(spaceId: string) {
    this.listen(`space:${spaceId}`);
  }

  async createSpace(input: CreateSpaceInput): Promise<Space> {
    const inst = instantiateTemplate({ templateId: input.templateId, name: input.name, mode: input.mode, ownerId: this.me.id, iconUrl: input.iconUrl, accent: input.accent });
    const payload = {
      space: { ...inst.space },
      roles: inst.roles.map((r) => ({ ...r, permissions: r.permissions.toString() })),
      channels: inst.channels.map((c) => ({ ...c, overwrites: c.overwrites.map((o) => ({ ...o, allow: o.allow.toString(), deny: o.deny.toString() })) })),
      creatorRoleIds: inst.owner.roleIds,
    };
    const space = await rpc<Space>('space_create', { p_payload: payload });
    this.spaces.set(space.id, space);
    if (space.mode === 'private') await spaceCrypto.ensureKeys(space.id, 1, this.deviceId).catch(() => {});
    this.emit({ type: 'space.upsert', space });
    return space;
  }

  async updateSpace(spaceId: string, patch: Partial<Space>) {
    await rpc('space_update', { p_space: spaceId, p_patch: patch });
  }
  async deleteSpace(spaceId: string) {
    await rpc('space_delete', { p_space: spaceId });
    this.emit({ type: 'space.remove', spaceId });
  }
  async leaveSpace(spaceId: string) {
    await rpc('space_leave', { p_space: spaceId });
    this.emit({ type: 'space.remove', spaceId });
  }

  // ── channels ────────────────────────────────────────────────────────────
  async createChannel(input: CreateChannelInput): Promise<Channel> {
    const c = await rpc('space_create_channel', {
      p_space: input.spaceId, p_type: input.type, p_name: input.name, p_parent: input.parentId ?? null, p_topic: input.topic ?? null,
      p_private: !!input.isPrivate, p_allow_roles: input.allowRoleIds ?? [], p_user_limit: input.userLimit ?? 0,
    });
    const ch = toChannel(c);
    this.emit({ type: 'channel.upsert', channel: ch });
    return ch;
  }
  async updateChannel(channelId: string, patch: ChannelPatch) {
    await rpc('space_update_channel', { p_channel: channelId, p_patch: patch });
  }
  async deleteChannel(channelId: string) {
    await rpc('space_delete_channel', { p_channel: channelId });
  }
  async reorderChannels(spaceId: string, order: Array<{ id: string; parentId: string | null; position: number }>) {
    await rpc('space_reorder_channels', { p_space: spaceId, p_order: order });
  }
  async setOverwrite(channelId: string, ow: Overwrite) {
    await rpc('space_set_overwrite', { p_channel: channelId, p_type: ow.type, p_target: ow.id, p_allow: ow.allow.toString(), p_deny: ow.deny.toString() });
  }
  async removeOverwrite(channelId: string, type: 0 | 1, targetId: string) {
    await rpc('space_set_overwrite', { p_channel: channelId, p_type: type, p_target: targetId, p_allow: '0', p_deny: '0' });
  }
  async syncWithCategory(channelId: string) {
    await rpc('space_sync_channel', { p_channel: channelId });
  }

  // ── roles ───────────────────────────────────────────────────────────────
  private rolePatch(p: RolePatch) {
    return { ...p, permissions: p.permissions !== undefined ? p.permissions.toString() : undefined };
  }
  async createRole(spaceId: string, patch: RolePatch): Promise<Role> {
    return toRole(await rpc('space_create_role', { p_space: spaceId, p_patch: this.rolePatch(patch) }));
  }
  async updateRole(roleId: string, _spaceId: string, patch: RolePatch) {
    await rpc('space_update_role', { p_role: roleId, p_patch: this.rolePatch(patch) });
  }
  async deleteRole(roleId: string) {
    await rpc('space_delete_role', { p_role: roleId });
  }
  async reorderRoles(spaceId: string, orderedIds: string[]) {
    await rpc('space_reorder_roles', { p_space: spaceId, p_ids: orderedIds });
  }
  async setMemberRoles(spaceId: string, userId: string, roleIds: string[]) {
    await rpc('space_set_member_roles', { p_space: spaceId, p_user: userId, p_roles: roleIds });
  }
  async setNickname(spaceId: string, userId: string, nickname: string | null) {
    await rpc('space_set_nickname', { p_space: spaceId, p_user: userId, p_nick: nickname ?? '' });
  }

  // ── messages ────────────────────────────────────────────────────────────
  async fetchMessages(channelId: string, before?: string | null, limit = 50): Promise<ChannelMessage[]> {
    this.listen(`spch:${channelId}`);
    let q = supabase.from('space_messages').select('id').eq('channel_id', channelId).order('created_at', { ascending: false }).limit(limit);
    if (before) {
      const { data: b } = await supabase.from('space_messages').select('created_at').eq('id', before).maybeSingle();
      if (b?.created_at) q = q.lt('created_at', b.created_at);
    }
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const ids = (data ?? []).map((r: any) => r.id);
    if (!ids.length) return [];
    // hydrate through the JSON shaper (reactions etc.) via a single select of rows
    const { data: rows, error: e2 } = await supabase
      .from('space_messages')
      .select('*, space_message_reactions(emoji, user_id, created_at)')
      .in('id', ids)
      .order('created_at', { ascending: true });
    if (e2) throw new Error(e2.message);
    return Promise.all((rows ?? []).map((r: any) => this.decode(this.rowToWire(r))));
  }

  private rowToWire(r: any) {
    const byEmoji = new Map<string, string[]>();
    for (const x of (r.space_message_reactions ?? []).sort((a: any, b: any) => a.created_at.localeCompare(b.created_at))) {
      byEmoji.set(x.emoji, [...(byEmoji.get(x.emoji) ?? []), x.user_id]);
    }
    return {
      id: r.id, channelId: r.channel_id, spaceId: r.space_id, authorId: r.author_id, kind: r.kind, content: r.content ?? '',
      ciphertext: r.ciphertext, keyVersion: r.key_version, replyToId: r.reply_to_id, threadId: r.thread_id, mentions: r.mentions,
      mentionRoles: r.mention_roles, mentionEveryone: r.mention_everyone, attachments: r.attachments, pinned: r.pinned,
      editedAt: r.edited_at, createdAt: r.created_at, reactions: [...byEmoji.entries()].map(([emoji, userIds]) => ({ emoji, userIds })),
    };
  }

  private async uploadAttachments(spaceId: string, atts: ChannelMessage['attachments'] = []) {
    const out: ChannelMessage['attachments'] = [];
    for (const a of atts) {
      if (/^https?:/.test(a.url)) {
        out.push(a);
        continue;
      }
      // Community media → Supabase Storage bucket `space-media` (private Spaces: encrypted pipeline TBD).
      const blob = await (await fetch(a.url)).blob();
      const path = `${spaceId}/${a.id}-${a.name.replace(/[^\w.\-]/g, '_')}`;
      const { error } = await supabase.storage.from('space-media').upload(path, blob, { contentType: a.mime, upsert: false });
      if (error) throw new Error(`Upload failed: ${error.message}`);
      const { data } = supabase.storage.from('space-media').getPublicUrl(path);
      out.push({ ...a, url: data.publicUrl });
    }
    return out;
  }

  async sendMessage(input: SendMessageInput): Promise<ChannelMessage> {
    const spaceId = this.channelSpace.get(input.channelId) ?? '';
    const space = this.spaces.get(spaceId);
    const mentions = parseMentions(input.content);
    const isPrivate = space?.mode === 'private';
    if (isPrivate && input.attachments?.length) throw new Error('Encrypted attachments in private Spaces are coming soon.');
    const version = this.keyVersion(spaceId);
    const ciphertext = isPrivate ? await spaceCrypto.seal(spaceId, version, input.content, this.deviceId) : null;
    const attachments = isPrivate ? [] : await this.uploadAttachments(spaceId, input.attachments);
    const m = await rpc('space_send_message', {
      p_channel: input.channelId, p_content: isPrivate ? null : input.content, p_ciphertext: ciphertext, p_key_version: isPrivate ? version : null,
      p_reply_to: input.replyToId ?? null, p_attachments: attachments, p_mentions: mentions.users, p_mention_roles: mentions.roles,
      p_mention_everyone: mentions.everyone, p_nonce: input.nonce,
    });
    return this.decode(m);
  }

  async editMessage(messageId: string, channelId: string, content: string) {
    const spaceId = this.channelSpace.get(channelId) ?? '';
    const isPrivate = this.spaces.get(spaceId)?.mode === 'private';
    const ct = isPrivate ? await spaceCrypto.seal(spaceId, this.keyVersion(spaceId), content, this.deviceId) : null;
    await rpc('space_edit_message', { p_message: messageId, p_content: isPrivate ? null : content, p_ciphertext: ct });
  }
  async deleteMessage(messageId: string) {
    await rpc('space_delete_message', { p_message: messageId });
  }
  async toggleReaction(messageId: string, _channelId: string, emoji: string) {
    await rpc('space_toggle_reaction', { p_message: messageId, p_emoji: emoji });
  }
  async setPinned(messageId: string, _channelId: string, pinned: boolean) {
    await rpc('space_set_pinned', { p_message: messageId, p_pinned: pinned });
  }
  sendTyping(channelId: string) {
    const topic = `spch:${channelId}`;
    this.listen(topic);
    this.topics.get(topic)?.send({ type: 'broadcast', event: 'typing', payload: { channelId, userId: this.me.id } });
  }
  async createThread(input: CreateThreadInput): Promise<Channel> {
    const t = toChannel(await rpc('space_create_thread', { p_parent: input.parentChannelId, p_name: input.name, p_from: input.fromMessageId ?? null, p_private: !!input.isPrivate, p_tags: input.tagIds ?? [] }));
    this.channelSpace.set(t.id, t.spaceId);
    this.emit({ type: 'channel.upsert', channel: t });
    if (input.content?.trim()) await this.sendMessage({ channelId: t.id, content: input.content, nonce: `${Date.now()}` });
    return t;
  }
  async searchMessages(spaceId: string, query: string): Promise<ChannelMessage[]> {
    const from = query.match(/from:(\S+)/)?.[1] ?? null;
    const text = query.replace(/from:\S+/, '').trim();
    if (this.spaces.get(spaceId)?.mode === 'private') return []; // server can't search ciphertext; local search lives in DatabaseService
    const rows = await rpc<any[]>('space_search_messages', { p_space: spaceId, p_query: text, p_from: from });
    return Promise.all((rows ?? []).map((r) => this.decode(r)));
  }

  // ── read state ──────────────────────────────────────────────────────────
  async ackChannel(channelId: string, messageId: string) {
    await rpc('space_ack_channel', { p_channel: channelId, p_message: messageId });
  }
  async getReadStates(): Promise<ReadState[]> {
    const { data } = await supabase.from('space_read_states').select('*').eq('user_id', this.me.id);
    return (data ?? []).map((r: any) => ({ channelId: r.channel_id, lastReadMessageId: r.last_read_message_id, mentionCount: r.mention_count }));
  }
  async getNotificationSettings(): Promise<NotificationSetting[]> {
    const { data } = await supabase.from('space_notification_settings').select('*').eq('user_id', this.me.id);
    return (data ?? []).map((r: any) => ({ spaceId: r.space_id, channelId: r.channel_id, level: r.level, mutedUntil: r.muted_until }));
  }
  async setNotificationSetting(s: NotificationSetting) {
    await rpc('space_set_notification', { p_space: s.spaceId, p_channel: s.channelId ?? null, p_level: s.level ?? null, p_muted_until: s.mutedUntil ?? null });
  }

  // ── invites ─────────────────────────────────────────────────────────────
  async createInvite(spaceId: string, opts: { maxUses: number; maxAgeSec: number; channelId?: string | null }): Promise<Invite> {
    return rpc('space_create_invite', { p_space: spaceId, p_channel: opts.channelId ?? null, p_max_uses: opts.maxUses, p_max_age: opts.maxAgeSec });
  }
  async listInvites(spaceId: string): Promise<Invite[]> {
    const { data } = await supabase.from('space_invites').select('*').eq('space_id', spaceId).order('created_at', { ascending: false });
    return (data ?? [])
      .map((i: any) => ({ code: i.code, spaceId: i.space_id, channelId: i.channel_id, inviterId: i.inviter_id, maxUses: i.max_uses, uses: i.uses, maxAgeSec: i.max_age_sec, createdAt: i.created_at }))
      .filter((i: Invite) => (!i.maxUses || i.uses < i.maxUses) && (!i.maxAgeSec || Date.now() - new Date(i.createdAt).getTime() < i.maxAgeSec * 1000));
  }
  async revokeInvite(code: string) {
    await rpc('space_revoke_invite', { p_code: code });
  }
  async previewInvite(code: string): Promise<InvitePreview | null> {
    return rpc('space_preview_invite', { p_code: code.trim().replace(/^.*\/s\//, '') });
  }
  async acceptInvite(code: string): Promise<Space> {
    const s = await rpc<Space>('space_accept_invite', { p_code: code.trim().replace(/^.*\/s\//, '') });
    this.spaces.set(s.id, s);
    this.emit({ type: 'space.upsert', space: s });
    return s;
  }
  async listDiscoverable(query?: string) {
    return rpc<any[]>('space_list_discoverable', { p_query: query ?? '' });
  }
  async joinDiscoverable(spaceId: string): Promise<Space> {
    const s = await rpc<Space>('space_join_discoverable', { p_space: spaceId });
    this.spaces.set(s.id, s);
    this.emit({ type: 'space.upsert', space: s });
    return s;
  }

  // ── moderation ──────────────────────────────────────────────────────────
  async kickMember(spaceId: string, userId: string, reason?: string) {
    await rpc('space_kick_member', { p_space: spaceId, p_user: userId, p_reason: reason ?? null });
  }
  async banMember(spaceId: string, userId: string, opts: { reason?: string; purgeSeconds?: number }) {
    await rpc('space_ban_member', { p_space: spaceId, p_user: userId, p_reason: opts.reason ?? null, p_purge_seconds: opts.purgeSeconds ?? 0 });
  }
  async unbanMember(spaceId: string, userId: string) {
    await rpc('space_unban_member', { p_space: spaceId, p_user: userId });
  }
  async listBans(spaceId: string): Promise<Ban[]> {
    const { data, error } = await supabase.from('space_bans').select('*').eq('space_id', spaceId);
    if (error) throw new Error(error.message);
    return (data ?? []).map((b: any) => ({ spaceId: b.space_id, userId: b.user_id, reason: b.reason, bannedBy: b.banned_by, createdAt: b.created_at }));
  }
  async timeoutMember(spaceId: string, userId: string, untilIso: string | null, reason?: string) {
    await rpc('space_timeout_member', { p_space: spaceId, p_user: userId, p_until: untilIso, p_reason: reason ?? null });
  }
  async listAuditLog(spaceId: string): Promise<AuditEntry[]> {
    const { data, error } = await supabase.from('space_audit_log').select('*').eq('space_id', spaceId).order('created_at', { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []).map((a: any) => ({ id: a.id, spaceId: a.space_id, actorId: a.actor_id, action: a.action, targetId: a.target_id, summary: a.summary, reason: a.reason, createdAt: a.created_at }));
  }
  async listGuardianRules(spaceId: string): Promise<GuardianRule[]> {
    const { data } = await supabase.from('space_guardian_rules').select('*').eq('space_id', spaceId);
    return (data ?? []).map((g: any) => ({ id: g.id, spaceId: g.space_id, name: g.name, kind: g.kind, keywords: g.keywords ?? [], mentionLimit: g.mention_limit, enabled: g.enabled, exemptRoleIds: g.exempt_role_ids ?? [] }));
  }
  async saveGuardianRule(rule: GuardianRule) {
    await rpc('space_save_guardian_rule', { p_rule: rule });
  }
  async deleteGuardianRule(spaceId: string, ruleId: string) {
    await rpc('space_delete_guardian_rule', { p_space: spaceId, p_rule: ruleId });
  }

  // ── voice ───────────────────────────────────────────────────────────────
  async joinVoice(channelId: string): Promise<VoiceJoinResult> {
    // Preferred: edge function (permission check + LiveKit token).
    const { data, error } = await supabase.functions.invoke('voice-token', { body: { channelId } });
    if (!error && data?.state) return { state: data.state as VoiceState, livekit: data.livekit ?? null };
    if (error && (error as any)?.context?.status && (error as any).context.status !== 404 && (error as any).context.status !== 501) {
      let msg = error.message;
      try {
        msg = (await (error as any).context.json())?.error ?? msg;
      } catch {}
      throw new Error(msg);
    }
    // Fallback: presence-only voice (no media server configured).
    const res = await rpc('space_join_voice', { p_channel: channelId });
    return { state: res.state, livekit: null };
  }
  async leaveVoice() {
    await rpc('space_leave_voice');
  }
  async updateVoice(patch: VoicePatch) {
    await rpc('space_update_voice', { p_patch: patch });
  }
  async moderateVoice(spaceId: string, userId: string, action: { serverMute?: boolean; serverDeaf?: boolean; moveTo?: string | null; suppress?: boolean }) {
    // voice-moderate applies the change in Postgres AND enforces it on the LiveKit SFU.
    const { error } = await supabase.functions.invoke('voice-moderate', { body: { spaceId, userId, action } });
    if (error) await rpc('space_moderate_voice', { p_space: spaceId, p_user: userId, p_action: action });
  }
  async startStage(channelId: string, topic: string) {
    await rpc('space_start_stage', { p_channel: channelId, p_topic: topic });
  }
  async endStage(channelId: string) {
    await rpc('space_end_stage', { p_channel: channelId });
  }
}
