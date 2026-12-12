/**
 * Space templates (CHANNELS_PLAN.md §14). Used by both backends when creating a Space.
 * Channel `parent` refers to a category `key` in the same template.
 * Role/overwrite references use role `key`s; '@everyone' is the everyone role.
 */
import { ADMIN_PRESET, DEFAULT_EVERYONE, MODERATOR_PRESET, NONE, P } from './permissions/bits';
import type { ChannelType, SpaceMode } from './models';

export interface TemplateRole {
  key: string;
  name: string;
  color: number;
  icon?: string;
  permissions: bigint;
  hoist: boolean;
  mentionable: boolean;
  selfAssignable?: boolean;
}

export interface TemplateOverwrite {
  role: string; // role key or '@everyone'
  allow: bigint;
  deny: bigint;
}

export interface TemplateChannel {
  key: string;
  type: ChannelType;
  name: string;
  parent?: string;
  topic?: string;
  userLimit?: number;
  overwrites?: TemplateOverwrite[];
  tags?: Array<{ name: string; emoji?: string }>;
}

export interface SpaceTemplate {
  id: string;
  name: string;
  emoji: string;
  description: string;
  defaultMode: SpaceMode;
  everyonePermissions: bigint;
  roles: TemplateRole[]; // highest first
  channels: TemplateChannel[];
  systemChannel?: string;
  afkChannel?: string;
  /** role key given to the creator in addition to ownership */
  creatorRole?: string;
}

const READ_ONLY: TemplateOverwrite = { role: '@everyone', allow: NONE, deny: P.SEND_MESSAGES | P.CREATE_PUBLIC_THREADS | P.CREATE_PRIVATE_THREADS };
const PRIVATE: TemplateOverwrite = { role: '@everyone', allow: NONE, deny: P.VIEW_CHANNEL };

export const SPACE_TEMPLATES: SpaceTemplate[] = [
  {
    id: 'friends',
    name: 'Friends',
    emoji: '🎉',
    description: 'Hang out, share clips, jump in voice.',
    defaultMode: 'private',
    everyonePermissions: DEFAULT_EVERYONE,
    roles: [],
    channels: [
      { key: 'text', type: 'category', name: 'Text Channels' },
      { key: 'general', type: 'text', name: 'general', parent: 'text', topic: 'Say hi 👋' },
      { key: 'clips', type: 'text', name: 'clips-and-highlights', parent: 'text' },
      { key: 'voice', type: 'category', name: 'Voice Channels' },
      { key: 'lounge', type: 'voice', name: 'Lounge', parent: 'voice' },
      { key: 'gaming', type: 'voice', name: 'Gaming', parent: 'voice' },
    ],
    systemChannel: 'general',
  },
  {
    id: 'gaming',
    name: 'Gaming',
    emoji: '🎮',
    description: 'Squads, LFG, clips and ranked grind.',
    defaultMode: 'private',
    everyonePermissions: DEFAULT_EVERYONE,
    creatorRole: 'admin',
    roles: [
      { key: 'admin', name: 'Admin', color: 0xe0694a, icon: '🛡️', permissions: ADMIN_PRESET, hoist: true, mentionable: false },
      { key: 'mod', name: 'Moderator', color: 0xd6a657, icon: '⚔️', permissions: MODERATOR_PRESET, hoist: true, mentionable: true },
      { key: 'member', name: 'Member', color: 0x86c09f, permissions: NONE, hoist: false, mentionable: false, selfAssignable: true },
    ],
    channels: [
      { key: 'info', type: 'category', name: 'Information' },
      { key: 'rules', type: 'text', name: 'rules', parent: 'info', overwrites: [READ_ONLY] },
      { key: 'ann', type: 'announcement', name: 'announcements', parent: 'info', overwrites: [READ_ONLY] },
      { key: 'text', type: 'category', name: 'Text Channels' },
      { key: 'general', type: 'text', name: 'general', parent: 'text' },
      { key: 'lfg', type: 'text', name: 'looking-for-group', parent: 'text', topic: 'Post your rank + game + time' },
      { key: 'clips', type: 'text', name: 'clips', parent: 'text' },
      { key: 'voice', type: 'category', name: 'Voice' },
      { key: 'lounge', type: 'voice', name: 'Lounge', parent: 'voice' },
      { key: 'squad1', type: 'voice', name: 'Squad 1', parent: 'voice', userLimit: 5 },
      { key: 'squad2', type: 'voice', name: 'Squad 2', parent: 'voice', userLimit: 5 },
      { key: 'afk', type: 'voice', name: 'AFK', parent: 'voice', overwrites: [{ role: '@everyone', allow: NONE, deny: P.SPEAK }] },
      { key: 'staff', type: 'category', name: 'Staff', overwrites: [PRIVATE, { role: 'mod', allow: P.VIEW_CHANNEL, deny: NONE }] },
      { key: 'modchat', type: 'text', name: 'mod-chat', parent: 'staff', overwrites: [PRIVATE, { role: 'mod', allow: P.VIEW_CHANNEL, deny: NONE }] },
    ],
    systemChannel: 'general',
    afkChannel: 'afk',
  },
  {
    id: 'study',
    name: 'Study Group',
    emoji: '📚',
    description: 'Resources, homework help, focus rooms.',
    defaultMode: 'private',
    everyonePermissions: DEFAULT_EVERYONE,
    creatorRole: 'teacher',
    roles: [
      { key: 'teacher', name: 'Teacher', color: 0x86c09f, icon: '🎓', permissions: MODERATOR_PRESET | P.MANAGE_CHANNELS, hoist: true, mentionable: true },
      { key: 'student', name: 'Student', color: 0x8fa7c0, permissions: NONE, hoist: false, mentionable: true, selfAssignable: true },
    ],
    channels: [
      { key: 'info', type: 'category', name: 'Info' },
      { key: 'resources', type: 'text', name: 'resources', parent: 'info', overwrites: [READ_ONLY, { role: 'teacher', allow: P.SEND_MESSAGES, deny: NONE }] },
      { key: 'text', type: 'category', name: 'Study' },
      { key: 'general', type: 'text', name: 'general', parent: 'text' },
      { key: 'help', type: 'forum', name: 'homework-help', parent: 'text', topic: 'One post per question. Tag your subject!', tags: [{ name: 'Math', emoji: '➗' }, { name: 'Science', emoji: '🔬' }, { name: 'Code', emoji: '💻' }, { name: 'Solved', emoji: '✅' }] },
      { key: 'voice', type: 'category', name: 'Rooms' },
      { key: 'room', type: 'voice', name: 'Study Room', parent: 'voice' },
      { key: 'office', type: 'stage', name: 'Office Hours', parent: 'voice' },
    ],
    systemChannel: 'general',
  },
  {
    id: 'community',
    name: 'Community',
    emoji: '🌐',
    description: 'Public community with onboarding, stage & forum.',
    defaultMode: 'community',
    everyonePermissions: DEFAULT_EVERYONE & ~P.CREATE_INVITE,
    creatorRole: 'admin',
    roles: [
      { key: 'admin', name: 'Admin', color: 0xe0694a, icon: '👑', permissions: ADMIN_PRESET, hoist: true, mentionable: false },
      { key: 'mod', name: 'Moderator', color: 0xd6a657, icon: '🛡️', permissions: MODERATOR_PRESET, hoist: true, mentionable: true },
      { key: 'verified', name: 'Verified', color: 0x86c09f, icon: '✔️', permissions: P.CREATE_INVITE, hoist: false, mentionable: false },
    ],
    channels: [
      { key: 'info', type: 'category', name: 'Start Here' },
      { key: 'welcome', type: 'text', name: 'welcome', parent: 'info', overwrites: [READ_ONLY] },
      { key: 'rules', type: 'text', name: 'rules', parent: 'info', overwrites: [READ_ONLY] },
      { key: 'ann', type: 'announcement', name: 'announcements', parent: 'info', overwrites: [READ_ONLY] },
      { key: 'chat', type: 'category', name: 'Community' },
      { key: 'general', type: 'text', name: 'general', parent: 'chat' },
      { key: 'intro', type: 'text', name: 'introductions', parent: 'chat', topic: 'Tell us about yourself!' },
      { key: 'help', type: 'forum', name: 'help-forum', parent: 'chat', tags: [{ name: 'Question', emoji: '❓' }, { name: 'Bug', emoji: '🐞' }, { name: 'Idea', emoji: '💡' }, { name: 'Resolved', emoji: '✅' }] },
      { key: 'voice', type: 'category', name: 'Voice' },
      { key: 'hangout', type: 'voice', name: 'Hangout', parent: 'voice' },
      { key: 'townhall', type: 'stage', name: 'Town Hall', parent: 'voice' },
      { key: 'staff', type: 'category', name: 'Staff', overwrites: [PRIVATE, { role: 'mod', allow: P.VIEW_CHANNEL, deny: NONE }] },
      { key: 'modchat', type: 'text', name: 'mod-chat', parent: 'staff', overwrites: [PRIVATE, { role: 'mod', allow: P.VIEW_CHANNEL, deny: NONE }] },
      { key: 'modlog', type: 'text', name: 'mod-log', parent: 'staff', overwrites: [PRIVATE, { role: 'mod', allow: P.VIEW_CHANNEL, deny: NONE }] },
    ],
    systemChannel: 'general',
  },
  {
    id: 'creator',
    name: 'Creator',
    emoji: '🎨',
    description: 'Updates for fans, feedback forum, live Q&A stage.',
    defaultMode: 'community',
    everyonePermissions: DEFAULT_EVERYONE,
    creatorRole: 'creator',
    roles: [
      { key: 'creator', name: 'Creator', color: 0xc98a6b, icon: '⭐', permissions: ADMIN_PRESET, hoist: true, mentionable: true },
      { key: 'mod', name: 'Moderator', color: 0xd6a657, permissions: MODERATOR_PRESET, hoist: true, mentionable: true },
      { key: 'supporter', name: 'Supporter', color: 0xd6a657, icon: '💎', permissions: NONE, hoist: true, mentionable: false },
    ],
    channels: [
      { key: 'main', type: 'category', name: 'Main' },
      { key: 'updates', type: 'announcement', name: 'updates', parent: 'main', overwrites: [READ_ONLY] },
      { key: 'chat', type: 'text', name: 'chat', parent: 'main' },
      { key: 'feedback', type: 'forum', name: 'feedback', parent: 'main', tags: [{ name: 'Suggestion', emoji: '💡' }, { name: 'Love it', emoji: '❤️' }] },
      { key: 'supporters', type: 'text', name: 'supporters-lounge', parent: 'main', overwrites: [PRIVATE, { role: 'supporter', allow: P.VIEW_CHANNEL, deny: NONE }] },
      { key: 'live', type: 'category', name: 'Live' },
      { key: 'qa', type: 'stage', name: 'Live Q&A', parent: 'live' },
      { key: 'hang', type: 'voice', name: 'Fan Hangout', parent: 'live' },
    ],
    systemChannel: 'chat',
  },
  {
    id: 'blank',
    name: 'Start from scratch',
    emoji: '✨',
    description: 'One text and one voice channel.',
    defaultMode: 'private',
    everyonePermissions: DEFAULT_EVERYONE,
    roles: [],
    channels: [
      { key: 'text', type: 'category', name: 'Text Channels' },
      { key: 'general', type: 'text', name: 'general', parent: 'text' },
      { key: 'voice', type: 'category', name: 'Voice Channels' },
      { key: 'gvoice', type: 'voice', name: 'General', parent: 'voice' },
    ],
    systemChannel: 'general',
  },
];

export const getTemplate = (id: string) => SPACE_TEMPLATES.find((t) => t.id === id) ?? SPACE_TEMPLATES[SPACE_TEMPLATES.length - 1];

// Vero's muted tones (brass, pine, clay, slate, olive, plum, teal, indigo) — solid, never neon.
export const SPACE_ACCENTS = ['#D6A657', '#1F4E40', '#9C5B43', '#3F5A73', '#5E6B3A', '#6B4A5E', '#2F5F5F', '#4D4A73'];
