/**
 * Vero Spaces — backend contract.
 *
 * Two implementations:
 *  - LocalSpacesBackend   : demo / offline mode, persisted to AsyncStorage, enforces the same
 *                           permission rules locally and simulates other members.
 *  - SupabaseSpacesBackend: real backend — SECURITY DEFINER RPCs + private Realtime topics.
 *
 * Every mutation is authoritative on the backend: it validates permissions + hierarchy,
 * writes, audits, then emits a SpaceEvent. The store applies events (never optimistic for
 * admin actions; optimistic only for message sends).
 */

import type {
  AuditEntry, Ban, Channel, ChannelMessage, ChannelType, GuardianRule, Invite, Member,
  NotificationSetting, Overwrite, ReadState, Role, Space, SpaceMode, SpaceSnapshot, SpaceUser,
  StageInstance, VoiceState,
} from '../models';

export type SpaceEvent =
  | { type: 'space.upsert'; space: Space }
  | { type: 'space.remove'; spaceId: string }
  | { type: 'snapshot'; snapshot: SpaceSnapshot }
  | { type: 'channel.upsert'; channel: Channel }
  | { type: 'channel.remove'; spaceId: string; channelId: string }
  | { type: 'role.upsert'; role: Role }
  | { type: 'role.remove'; spaceId: string; roleId: string }
  | { type: 'member.upsert'; member: Member; user?: SpaceUser }
  | { type: 'member.remove'; spaceId: string; userId: string }
  | { type: 'user.upsert'; user: SpaceUser }
  | { type: 'message.upsert'; message: ChannelMessage }
  | { type: 'message.remove'; channelId: string; messageId: string }
  | { type: 'typing'; channelId: string; userId: string }
  | { type: 'voice.upsert'; state: VoiceState }
  | { type: 'voice.remove'; userId: string; channelId: string }
  | { type: 'voice.speaking'; userId: string; speaking: boolean }
  | { type: 'stage.upsert'; stage: StageInstance }
  | { type: 'stage.remove'; channelId: string }
  /** Permissions changed in a way that may alter visibility — refetch the snapshot. */
  | { type: 'refresh'; spaceId: string }
  /** New message in a channel you're not watching (ids only, for unread badges). */
  | { type: 'channel.bump'; spaceId: string; channelId: string; lastMessageId: string; authorId: string; mentions: string[]; mentionEveryone: boolean };

export type SpaceEventListener = (e: SpaceEvent) => void;

export interface CreateSpaceInput {
  name: string;
  mode: SpaceMode;
  templateId: string;
  iconUrl?: string | null;
  accent?: string;
}

export interface CreateChannelInput {
  spaceId: string;
  type: ChannelType;
  name: string;
  parentId?: string | null;
  topic?: string | null;
  isPrivate?: boolean;
  /** Roles allowed to view when isPrivate. */
  allowRoleIds?: string[];
  userLimit?: number;
}

export interface ChannelPatch {
  name?: string;
  topic?: string | null;
  parentId?: string | null;
  nsfw?: boolean;
  slowmodeSec?: number;
  userLimit?: number;
  bitrate?: number;
  requireTag?: boolean;
  archived?: boolean;
  locked?: boolean;
}

export interface RolePatch {
  name?: string;
  color?: number;
  icon?: string | null;
  permissions?: bigint;
  hoist?: boolean;
  mentionable?: boolean;
  selfAssignable?: boolean;
}

export interface SendMessageInput {
  channelId: string;
  content: string;
  replyToId?: string | null;
  attachments?: ChannelMessage['attachments'];
  /** client nonce for optimistic reconciliation */
  nonce: string;
}

export interface CreateThreadInput {
  parentChannelId: string;
  name: string;
  fromMessageId?: string | null;
  isPrivate?: boolean;
  /** forum posts */
  content?: string;
  tagIds?: string[];
}

export interface VoicePatch {
  selfMute?: boolean;
  selfDeaf?: boolean;
  selfVideo?: boolean;
  selfStream?: boolean;
  requestToSpeak?: boolean;
}

export interface VoiceJoinResult {
  state: VoiceState;
  /** LiveKit connection info — null in demo mode (simulated media). */
  livekit: { url: string; token: string } | null;
}

export interface InvitePreview {
  code: string;
  space: Pick<Space, 'id' | 'name' | 'iconUrl' | 'accent' | 'mode' | 'description'>;
  memberCount: number;
  onlineCount: number;
  alreadyMember: boolean;
}

export interface SpacesBackend {
  readonly kind: 'local' | 'supabase';

  init(me: SpaceUser): Promise<void>;
  dispose(): void;
  subscribe(listener: SpaceEventListener): () => void;

  // Spaces
  listSpaces(): Promise<Space[]>;
  getSnapshot(spaceId: string): Promise<SpaceSnapshot>;
  createSpace(input: CreateSpaceInput): Promise<Space>;
  updateSpace(spaceId: string, patch: Partial<Pick<Space, 'name' | 'description' | 'iconUrl' | 'accent' | 'isDiscoverable' | 'verificationLevel' | 'defaultNotifications' | 'systemChannelId' | 'afkChannelId'>>): Promise<void>;
  deleteSpace(spaceId: string): Promise<void>;
  leaveSpace(spaceId: string): Promise<void>;
  /** Called when a Space is opened — backend starts realtime for it. */
  watchSpace(spaceId: string): void;

  // Channels
  createChannel(input: CreateChannelInput): Promise<Channel>;
  updateChannel(channelId: string, patch: ChannelPatch): Promise<void>;
  deleteChannel(channelId: string): Promise<void>;
  /** Full ordering for a space: [{id, parentId, position}] */
  reorderChannels(spaceId: string, order: Array<{ id: string; parentId: string | null; position: number }>): Promise<void>;
  setOverwrite(channelId: string, ow: Overwrite): Promise<void>;
  removeOverwrite(channelId: string, type: 0 | 1, targetId: string): Promise<void>;
  syncWithCategory(channelId: string): Promise<void>;

  // Roles
  createRole(spaceId: string, patch: RolePatch): Promise<Role>;
  updateRole(roleId: string, spaceId: string, patch: RolePatch): Promise<void>;
  deleteRole(roleId: string, spaceId: string): Promise<void>;
  /** ids ordered from HIGHEST to LOWEST (excluding @everyone). */
  reorderRoles(spaceId: string, orderedIds: string[]): Promise<void>;
  setMemberRoles(spaceId: string, userId: string, roleIds: string[]): Promise<void>;
  setNickname(spaceId: string, userId: string, nickname: string | null): Promise<void>;

  // Messages
  fetchMessages(channelId: string, before?: string | null, limit?: number): Promise<ChannelMessage[]>;
  sendMessage(input: SendMessageInput): Promise<ChannelMessage>;
  editMessage(messageId: string, channelId: string, content: string): Promise<void>;
  deleteMessage(messageId: string, channelId: string): Promise<void>;
  toggleReaction(messageId: string, channelId: string, emoji: string): Promise<void>;
  setPinned(messageId: string, channelId: string, pinned: boolean): Promise<void>;
  sendTyping(channelId: string): void;
  createThread(input: CreateThreadInput): Promise<Channel>;
  searchMessages(spaceId: string, query: string): Promise<ChannelMessage[]>;

  // Read state & notifications
  ackChannel(channelId: string, messageId: string): Promise<void>;
  getReadStates(): Promise<ReadState[]>;
  getNotificationSettings(): Promise<NotificationSetting[]>;
  setNotificationSetting(setting: NotificationSetting): Promise<void>;

  // Invites & membership
  createInvite(spaceId: string, opts: { maxUses: number; maxAgeSec: number; channelId?: string | null }): Promise<Invite>;
  listInvites(spaceId: string): Promise<Invite[]>;
  revokeInvite(code: string): Promise<void>;
  previewInvite(code: string): Promise<InvitePreview | null>;
  acceptInvite(code: string): Promise<Space>;
  listDiscoverable(query?: string): Promise<Array<InvitePreview['space'] & { memberCount: number; onlineCount: number }>>;
  joinDiscoverable(spaceId: string): Promise<Space>;

  // Moderation
  kickMember(spaceId: string, userId: string, reason?: string): Promise<void>;
  banMember(spaceId: string, userId: string, opts: { reason?: string; purgeSeconds?: number }): Promise<void>;
  unbanMember(spaceId: string, userId: string): Promise<void>;
  listBans(spaceId: string): Promise<Ban[]>;
  timeoutMember(spaceId: string, userId: string, untilIso: string | null, reason?: string): Promise<void>;
  listAuditLog(spaceId: string): Promise<AuditEntry[]>;
  listGuardianRules(spaceId: string): Promise<GuardianRule[]>;
  saveGuardianRule(rule: GuardianRule): Promise<void>;
  deleteGuardianRule(spaceId: string, ruleId: string): Promise<void>;

  // Voice & Stage
  joinVoice(channelId: string): Promise<VoiceJoinResult>;
  leaveVoice(): Promise<void>;
  updateVoice(patch: VoicePatch): Promise<void>;
  /** Moderator actions: server mute/deafen, move (channelId) or disconnect (channelId null). */
  moderateVoice(spaceId: string, userId: string, action: { serverMute?: boolean; serverDeaf?: boolean; moveTo?: string | null; suppress?: boolean }): Promise<void>;
  startStage(channelId: string, topic: string): Promise<void>;
  endStage(channelId: string): Promise<void>;
}
