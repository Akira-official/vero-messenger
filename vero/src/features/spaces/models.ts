/**
 * Vero Spaces — domain models (client side).
 * Mirrors supabase/migrations/002_spaces.sql. Permissions are bigint in memory,
 * strings on the wire.
 */

export type SpaceMode = 'private' | 'community';

export type ChannelType =
  | 'category'
  | 'text'
  | 'announcement'
  | 'forum'
  | 'voice'
  | 'stage'
  | 'public_thread'
  | 'private_thread';

export const TEXT_LIKE: ChannelType[] = ['text', 'announcement', 'forum', 'public_thread', 'private_thread'];
export const VOICE_LIKE: ChannelType[] = ['voice', 'stage'];
export const isThread = (t: ChannelType) => t === 'public_thread' || t === 'private_thread';
export const isVoiceLike = (t: ChannelType) => t === 'voice' || t === 'stage';
export const isTextLike = (t: ChannelType) => TEXT_LIKE.includes(t);

export interface SpaceUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  /** Presence, best-effort. */
  status?: 'online' | 'idle' | 'dnd' | 'offline';
  activity?: string | null;
  isBot?: boolean;
}

export interface Space {
  id: string;
  ownerId: string;
  name: string;
  description?: string | null;
  iconUrl?: string | null;
  bannerUrl?: string | null;
  /** Fallback accent when no icon. */
  accent: string;
  mode: SpaceMode;
  isDiscoverable: boolean;
  verificationLevel: number;
  defaultNotifications: 0 | 1;
  systemChannelId?: string | null;
  rulesChannelId?: string | null;
  afkChannelId?: string | null;
  memberCount: number;
  createdAt: string;
}

export interface Role {
  id: string; // @everyone: id === spaceId
  spaceId: string;
  name: string;
  color: number; // 0xRRGGBB, 0 = none
  icon?: string | null; // unicode emoji
  position: number; // 0 = @everyone, higher = more powerful
  permissions: bigint;
  hoist: boolean;
  mentionable: boolean;
  selfAssignable?: boolean;
}

export interface Member {
  spaceId: string;
  userId: string;
  nickname?: string | null;
  roleIds: string[];
  joinedAt: string;
  timedOutUntil?: string | null;
  isPending?: boolean;
}

export interface Overwrite {
  /** 0 = role, 1 = member */
  type: 0 | 1;
  id: string;
  allow: bigint;
  deny: bigint;
}

export interface ForumTag {
  id: string;
  name: string;
  emoji?: string | null;
}

export interface Channel {
  id: string;
  spaceId: string;
  type: ChannelType;
  parentId?: string | null;
  name: string;
  topic?: string | null;
  position: number;
  overwrites: Overwrite[];
  synced?: boolean;
  nsfw?: boolean;
  slowmodeSec?: number;
  // voice / stage
  bitrate?: number;
  userLimit?: number;
  // forum
  tags?: ForumTag[];
  requireTag?: boolean;
  // threads & forum posts
  ownerId?: string | null;
  appliedTags?: string[];
  archived?: boolean;
  locked?: boolean;
  messageCount?: number;
  starterMessageId?: string | null;
  lastMessageId?: string | null;
  lastActivityAt?: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  url: string;
  name: string;
  mime: string;
  width?: number;
  height?: number;
  size?: number;
  spoiler?: boolean;
}

export interface Reaction {
  emoji: string;
  userIds: string[];
}

export type MessageKind = 'default' | 'reply' | 'join' | 'pin' | 'thread_created' | 'stage_start' | 'system';

export interface ChannelMessage {
  id: string;
  channelId: string;
  spaceId: string;
  authorId: string;
  kind: MessageKind;
  content: string;
  replyToId?: string | null;
  threadId?: string | null;
  mentions: string[];
  mentionRoles: string[];
  mentionEveryone: boolean;
  attachments: Attachment[];
  reactions: Reaction[];
  pinned: boolean;
  editedAt?: string | null;
  createdAt: string;
  /** client-only */
  pending?: boolean;
  failed?: boolean;
  /** true if this message was end-to-end encrypted on the wire */
  encrypted?: boolean;
}

export interface VoiceState {
  userId: string;
  spaceId: string;
  channelId: string;
  selfMute: boolean;
  selfDeaf: boolean;
  serverMute: boolean;
  serverDeaf: boolean;
  selfVideo: boolean;
  selfStream: boolean;
  /** Stage: true = audience. */
  suppress: boolean;
  requestToSpeakAt?: string | null;
  joinedAt: string;
  /** client-only, from media engine */
  speaking?: boolean;
}

export interface StageInstance {
  channelId: string;
  topic: string;
  startedBy: string;
  startedAt: string;
}

export interface Invite {
  code: string;
  spaceId: string;
  channelId?: string | null;
  inviterId: string;
  maxUses: number; // 0 = unlimited
  uses: number;
  maxAgeSec: number; // 0 = never
  createdAt: string;
}

export interface Ban {
  spaceId: string;
  userId: string;
  reason?: string | null;
  bannedBy: string;
  createdAt: string;
}

export type AuditAction =
  | 'SPACE_UPDATE'
  | 'CHANNEL_CREATE' | 'CHANNEL_UPDATE' | 'CHANNEL_DELETE'
  | 'OVERWRITE_UPDATE'
  | 'ROLE_CREATE' | 'ROLE_UPDATE' | 'ROLE_DELETE'
  | 'MEMBER_ROLE_UPDATE' | 'MEMBER_UPDATE' | 'MEMBER_KICK' | 'MEMBER_BAN_ADD' | 'MEMBER_BAN_REMOVE'
  | 'MEMBER_TIMEOUT' | 'MEMBER_MOVE' | 'MEMBER_DISCONNECT' | 'MEMBER_VOICE_MUTE'
  | 'INVITE_CREATE' | 'INVITE_DELETE'
  | 'MESSAGE_DELETE' | 'MESSAGE_PIN'
  | 'STAGE_START' | 'STAGE_END'
  | 'THREAD_CREATE'
  | 'GUARDIAN_RULE_UPDATE' | 'GUARDIAN_BLOCK';

export interface AuditEntry {
  id: string;
  spaceId: string;
  actorId: string;
  action: AuditAction;
  targetId?: string | null;
  summary: string;
  reason?: string | null;
  createdAt: string;
}

export interface GuardianRule {
  id: string;
  spaceId: string;
  name: string;
  kind: 'keyword' | 'mention_spam' | 'links' | 'invites';
  keywords: string[];
  mentionLimit?: number;
  enabled: boolean;
  exemptRoleIds: string[];
}

export interface ReadState {
  channelId: string;
  lastReadMessageId?: string | null;
  mentionCount: number;
}

export type NotifyLevel = 'all' | 'mentions' | 'nothing';

export interface NotificationSetting {
  spaceId: string;
  channelId?: string | null;
  level?: NotifyLevel | null; // null = inherit
  mutedUntil?: string | null;
}

/** Everything a client needs to render one Space. */
export interface SpaceSnapshot {
  space: Space;
  roles: Role[];
  members: Member[];
  channels: Channel[];
  voiceStates: VoiceState[];
  stages: StageInstance[];
  users: SpaceUser[];
}

export function roleColorHex(color: number): string | undefined {
  if (!color) return undefined;
  return '#' + color.toString(16).padStart(6, '0');
}
