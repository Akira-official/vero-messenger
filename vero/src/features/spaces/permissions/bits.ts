/**
 * Vero Spaces — permission bits.
 *
 * 64-bit bitfield. ALWAYS handled as `bigint` (bit 53+ would be lost as `number`).
 * The SQL mirror lives in supabase/migrations/002_spaces.sql — keep both in sync.
 * See CHANNELS_PLAN.md §5.
 */

const b = (n: number): bigint => BigInt(1) << BigInt(n);

export const P = {
  CREATE_INVITE: b(0),
  KICK_MEMBERS: b(1),
  BAN_MEMBERS: b(2),
  ADMINISTRATOR: b(3),
  MANAGE_CHANNELS: b(4),
  MANAGE_SPACE: b(5),
  ADD_REACTIONS: b(6),
  VIEW_AUDIT_LOG: b(7),
  PRIORITY_SPEAKER: b(8),
  STREAM: b(9),
  VIEW_CHANNEL: b(10),
  SEND_MESSAGES: b(11),
  SEND_TTS_MESSAGES: b(12),
  MANAGE_MESSAGES: b(13),
  EMBED_LINKS: b(14),
  ATTACH_FILES: b(15),
  READ_MESSAGE_HISTORY: b(16),
  MENTION_EVERYONE: b(17),
  USE_EXTERNAL_EMOJIS: b(18),
  VIEW_INSIGHTS: b(19),
  CONNECT: b(20),
  SPEAK: b(21),
  MUTE_MEMBERS: b(22),
  DEAFEN_MEMBERS: b(23),
  MOVE_MEMBERS: b(24),
  USE_VAD: b(25),
  CHANGE_NICKNAME: b(26),
  MANAGE_NICKNAMES: b(27),
  MANAGE_ROLES: b(28),
  MANAGE_WEBHOOKS: b(29),
  MANAGE_EXPRESSIONS: b(30),
  USE_APP_COMMANDS: b(31),
  REQUEST_TO_SPEAK: b(32),
  MANAGE_EVENTS: b(33),
  MANAGE_THREADS: b(34),
  CREATE_PUBLIC_THREADS: b(35),
  CREATE_PRIVATE_THREADS: b(36),
  USE_EXTERNAL_STICKERS: b(37),
  SEND_MESSAGES_IN_THREADS: b(38),
  USE_SOUNDBOARD: b(39),
  MODERATE_MEMBERS: b(40),
  SEND_VOICE_MESSAGES: b(41),
  CREATE_POLLS: b(42),
  PIN_MESSAGES: b(43),
  BYPASS_SLOWMODE: b(44),
} as const;

export type PermissionName = keyof typeof P;

export const NONE = BigInt(0);
export const ALL: bigint = Object.values(P).reduce((acc, v) => acc | v, NONE);

export function has(perms: bigint, flag: bigint): boolean {
  return (perms & flag) === flag;
}

export function toggle(perms: bigint, flag: bigint, on: boolean): bigint {
  return on ? perms | flag : perms & ~flag;
}

/** Serialize for storage / JSON (bigint is not JSON-safe). */
export const permsToString = (p: bigint): string => p.toString();
export const permsFromString = (s: string | number | bigint | null | undefined): bigint => {
  if (s === null || s === undefined || s === '') return NONE;
  try {
    return BigInt(s as any);
  } catch {
    return NONE;
  }
};

export const DEFAULT_EVERYONE: bigint = [
  P.VIEW_CHANNEL, P.SEND_MESSAGES, P.READ_MESSAGE_HISTORY, P.ADD_REACTIONS, P.EMBED_LINKS,
  P.ATTACH_FILES, P.USE_EXTERNAL_EMOJIS, P.USE_EXTERNAL_STICKERS, P.CREATE_INVITE,
  P.CHANGE_NICKNAME, P.CONNECT, P.SPEAK, P.STREAM, P.USE_VAD, P.REQUEST_TO_SPEAK,
  P.CREATE_PUBLIC_THREADS, P.CREATE_PRIVATE_THREADS, P.SEND_MESSAGES_IN_THREADS,
  P.USE_SOUNDBOARD, P.SEND_VOICE_MESSAGES, P.CREATE_POLLS,
].reduce((a, v) => a | v, NONE);

export const MODERATOR_PRESET: bigint = DEFAULT_EVERYONE | [
  P.KICK_MEMBERS, P.MANAGE_MESSAGES, P.MODERATE_MEMBERS, P.MUTE_MEMBERS, P.DEAFEN_MEMBERS,
  P.MOVE_MEMBERS, P.MANAGE_THREADS, P.MANAGE_NICKNAMES, P.VIEW_AUDIT_LOG, P.PIN_MESSAGES,
  P.BYPASS_SLOWMODE, P.MENTION_EVERYONE, P.MANAGE_EVENTS, P.PRIORITY_SPEAKER,
].reduce((a, v) => a | v, NONE);

export const ADMIN_PRESET: bigint = P.ADMINISTRATOR | MODERATOR_PRESET;

/** Voice-only permissions removed when CONNECT is missing. */
export const VOICE_DEPENDENT: bigint = [
  P.SPEAK, P.STREAM, P.MUTE_MEMBERS, P.DEAFEN_MEMBERS, P.MOVE_MEMBERS, P.USE_VAD,
  P.PRIORITY_SPEAKER, P.USE_SOUNDBOARD, P.REQUEST_TO_SPEAK,
].reduce((a, v) => a | v, NONE);

/** Text-only permissions removed when SEND_MESSAGES is missing. */
export const SEND_DEPENDENT: bigint = [
  P.MENTION_EVERYONE, P.ATTACH_FILES, P.EMBED_LINKS, P.SEND_TTS_MESSAGES, P.CREATE_POLLS,
  P.SEND_VOICE_MESSAGES,
].reduce((a, v) => a | v, NONE);

/** What a timed-out member keeps. */
export const TIMEOUT_ALLOWED: bigint = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;

export type PermScope = 'space' | 'text' | 'voice' | 'stage';

export interface PermissionMeta {
  key: PermissionName;
  label: string;
  description: string;
  group: 'General' | 'Membership' | 'Text' | 'Voice' | 'Stage' | 'Events' | 'Advanced';
  /** Shown in channel override editors of these channel kinds. Empty = space-level only. */
  channel: Array<'text' | 'voice' | 'stage'>;
  dangerous?: boolean;
}

const T: PermissionMeta['channel'] = ['text'];
const V: PermissionMeta['channel'] = ['voice'];
const S: PermissionMeta['channel'] = ['stage'];
const TVS: PermissionMeta['channel'] = ['text', 'voice', 'stage'];

export const PERMISSION_META: PermissionMeta[] = [
  // General
  { key: 'VIEW_CHANNEL', label: 'View Channels', description: 'Lets members see channels and read messages by default.', group: 'General', channel: TVS },
  { key: 'MANAGE_CHANNELS', label: 'Manage Channels', description: 'Create, edit and delete channels.', group: 'General', channel: TVS },
  { key: 'MANAGE_ROLES', label: 'Manage Roles', description: 'Create and edit roles below their highest role, and edit channel permissions.', group: 'General', channel: TVS, dangerous: true },
  { key: 'MANAGE_EXPRESSIONS', label: 'Manage Expressions', description: 'Add or remove custom emoji, stickers and sounds.', group: 'General', channel: [] },
  { key: 'VIEW_AUDIT_LOG', label: 'View Audit Log', description: 'See a record of who made which changes in this Space.', group: 'General', channel: [] },
  { key: 'MANAGE_WEBHOOKS', label: 'Manage Webhooks', description: 'Create, edit and delete webhooks.', group: 'General', channel: T },
  { key: 'MANAGE_SPACE', label: 'Manage Space', description: 'Change the Space name, icon, banner and settings.', group: 'General', channel: [], dangerous: true },
  { key: 'VIEW_INSIGHTS', label: 'View Insights', description: 'See community analytics.', group: 'General', channel: [] },
  // Membership
  { key: 'CREATE_INVITE', label: 'Create Invite', description: 'Invite new people to this Space.', group: 'Membership', channel: TVS },
  { key: 'CHANGE_NICKNAME', label: 'Change Nickname', description: 'Change their own nickname in this Space.', group: 'Membership', channel: [] },
  { key: 'MANAGE_NICKNAMES', label: 'Manage Nicknames', description: "Change other members' nicknames.", group: 'Membership', channel: [] },
  { key: 'KICK_MEMBERS', label: 'Kick Members', description: 'Remove members below them. They can rejoin with an invite.', group: 'Membership', channel: [], dangerous: true },
  { key: 'BAN_MEMBERS', label: 'Ban Members', description: 'Permanently remove members below them and delete their recent messages.', group: 'Membership', channel: [], dangerous: true },
  { key: 'MODERATE_MEMBERS', label: 'Timeout Members', description: 'Temporarily stop members from chatting, reacting or speaking.', group: 'Membership', channel: [], dangerous: true },
  // Text
  { key: 'SEND_MESSAGES', label: 'Send Messages', description: 'Send messages and create forum posts.', group: 'Text', channel: TVS },
  { key: 'SEND_MESSAGES_IN_THREADS', label: 'Send Messages in Threads', description: 'Reply inside threads.', group: 'Text', channel: T },
  { key: 'CREATE_PUBLIC_THREADS', label: 'Create Public Threads', description: 'Start threads everyone in the channel can see.', group: 'Text', channel: T },
  { key: 'CREATE_PRIVATE_THREADS', label: 'Create Private Threads', description: 'Start invite-only threads.', group: 'Text', channel: T },
  { key: 'EMBED_LINKS', label: 'Embed Links', description: 'Show previews for links they share.', group: 'Text', channel: TVS },
  { key: 'ATTACH_FILES', label: 'Attach Files', description: 'Upload files and media.', group: 'Text', channel: TVS },
  { key: 'ADD_REACTIONS', label: 'Add Reactions', description: 'Add new emoji reactions to messages.', group: 'Text', channel: TVS },
  { key: 'USE_EXTERNAL_EMOJIS', label: 'Use External Emoji', description: 'Use custom emoji from other Spaces.', group: 'Text', channel: TVS },
  { key: 'USE_EXTERNAL_STICKERS', label: 'Use External Stickers', description: 'Use stickers from other Spaces.', group: 'Text', channel: TVS },
  { key: 'MENTION_EVERYONE', label: 'Mention @everyone, @here and All Roles', description: 'Ping everyone, online members, or any role.', group: 'Text', channel: TVS, dangerous: true },
  { key: 'MANAGE_MESSAGES', label: 'Manage Messages', description: 'Delete messages by others and pin messages.', group: 'Text', channel: TVS },
  { key: 'PIN_MESSAGES', label: 'Pin Messages', description: 'Pin and unpin messages.', group: 'Text', channel: T },
  { key: 'BYPASS_SLOWMODE', label: 'Bypass Slowmode', description: 'Ignore slowmode limits.', group: 'Text', channel: T },
  { key: 'MANAGE_THREADS', label: 'Manage Threads', description: 'Rename, lock, archive and delete threads.', group: 'Text', channel: T },
  { key: 'READ_MESSAGE_HISTORY', label: 'Read Message History', description: 'Read messages sent before they opened the channel.', group: 'Text', channel: TVS },
  { key: 'SEND_TTS_MESSAGES', label: 'Send Text-to-Speech Messages', description: 'Send /tts messages.', group: 'Text', channel: T },
  { key: 'SEND_VOICE_MESSAGES', label: 'Send Voice Messages', description: 'Record and send voice messages.', group: 'Text', channel: TVS },
  { key: 'CREATE_POLLS', label: 'Create Polls', description: 'Create polls in channels.', group: 'Text', channel: TVS },
  // Voice
  { key: 'CONNECT', label: 'Connect', description: 'Join voice and stage channels.', group: 'Voice', channel: ['voice', 'stage'] },
  { key: 'SPEAK', label: 'Speak', description: 'Talk in voice channels.', group: 'Voice', channel: V },
  { key: 'STREAM', label: 'Video', description: 'Share camera, screen or game streams.', group: 'Voice', channel: ['voice', 'stage'] },
  { key: 'USE_SOUNDBOARD', label: 'Use Soundboard', description: 'Play sounds from the soundboard.', group: 'Voice', channel: V },
  { key: 'USE_VAD', label: 'Use Voice Activity', description: 'Talk without push-to-talk.', group: 'Voice', channel: V },
  { key: 'PRIORITY_SPEAKER', label: 'Priority Speaker', description: 'Lower everyone else’s volume while they talk.', group: 'Voice', channel: V },
  { key: 'MUTE_MEMBERS', label: 'Mute Members', description: 'Mute others for everyone in voice and stage.', group: 'Voice', channel: ['voice', 'stage'] },
  { key: 'DEAFEN_MEMBERS', label: 'Deafen Members', description: 'Deafen others in voice.', group: 'Voice', channel: V },
  { key: 'MOVE_MEMBERS', label: 'Move Members', description: 'Move or disconnect members from voice. Also bypasses user limits.', group: 'Voice', channel: ['voice', 'stage'] },
  // Stage
  { key: 'REQUEST_TO_SPEAK', label: 'Request to Speak', description: 'Raise their hand on stage.', group: 'Stage', channel: S },
  // Events
  { key: 'MANAGE_EVENTS', label: 'Manage Events', description: 'Create, edit and cancel scheduled events.', group: 'Events', channel: ['voice', 'stage'] },
  // Advanced
  { key: 'USE_APP_COMMANDS', label: 'Use App Commands', description: 'Use slash commands from apps.', group: 'Advanced', channel: TVS },
  { key: 'ADMINISTRATOR', label: 'Administrator', description: 'Every permission and bypasses all channel overrides. Dangerous!', group: 'Advanced', channel: [], dangerous: true },
];

export const PERMISSION_GROUPS: PermissionMeta['group'][] = [
  'General', 'Membership', 'Text', 'Voice', 'Stage', 'Events', 'Advanced',
];
