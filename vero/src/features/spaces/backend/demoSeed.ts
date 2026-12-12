/**
 * Demo data for LocalSpacesBackend: three Spaces with roles, channels, history,
 * people in voice, and a live stage — so every feature is explorable offline.
 */
import { generateUUID } from '../../../shared/utils/uuid';
import type { ChannelMessage, Member, SpaceUser, StageInstance, VoiceState } from '../models';
import { instantiateTemplate, InstantiatedSpace } from './templateFactory';

export const DEMO_USERS: SpaceUser[] = [
  { id: 'u_aria', username: 'aria', displayName: 'Aria', status: 'online', activity: '🎮 Playing Valorant' },
  { id: 'u_kai', username: 'kai.dev', displayName: 'Kai', status: 'online', activity: '💻 Coding in VS Code' },
  { id: 'u_nova', username: 'nova', displayName: 'Nova', status: 'idle' },
  { id: 'u_zane', username: 'zane', displayName: 'Zane', status: 'dnd', activity: '🎧 Listening to lo-fi' },
  { id: 'u_mira', username: 'mira', displayName: 'Mira', status: 'online' },
  { id: 'u_leo', username: 'leo', displayName: 'Leo', status: 'offline' },
  { id: 'u_sol', username: 'sol', displayName: 'Sol', status: 'online', activity: '📚 Studying' },
  { id: 'u_ivy', username: 'ivy', displayName: 'Ivy', status: 'offline' },
  { id: 'u_rex', username: 'rex', displayName: 'Rex', status: 'online' },
  { id: 'u_guardian', username: 'guardian', displayName: 'Vero Guardian', status: 'online', isBot: true },
];

export const CANNED_REPLIES = [
  'lol yes 😂', 'facts', 'brb grabbing snacks', 'wait thats actually sick', 'ok im in 🔥',
  'who’s hopping in voice?', 'ngl this update is clean', 'gg', 'can someone pin that?',
  'hmm let me check', '+1', 'same here', 'this is the way', '👀', 'W', 'let’s gooo',
];

interface Seeded {
  inst: InstantiatedSpace;
  members: Member[];
  messages: ChannelMessage[];
  voice: VoiceState[];
  stages: StageInstance[];
}

let clock = Date.now() - 1000 * 60 * 60 * 26;
const tick = (mins = 3) => {
  clock += mins * 60 * 1000;
  return new Date(clock).toISOString();
};

function msg(
  inst: InstantiatedSpace,
  channelKey: string,
  authorId: string,
  content: string,
  extra: Partial<ChannelMessage> = {},
): ChannelMessage {
  const mentions = [...content.matchAll(/<@([\w-]+)>/g)].map((m) => m[1]);
  return {
    id: generateUUID(),
    channelId: inst.channelIds[channelKey],
    spaceId: inst.space.id,
    authorId,
    kind: 'default',
    content,
    mentions,
    mentionRoles: [],
    mentionEveryone: /@everyone|@here/.test(content),
    attachments: [],
    reactions: [],
    pinned: false,
    createdAt: tick(Math.ceil(Math.random() * 9)),
    encrypted: inst.space.mode === 'private',
    ...extra,
  };
}

function member(inst: InstantiatedSpace, userId: string, roleKeys: string[], nickname?: string): Member {
  return {
    spaceId: inst.space.id,
    userId,
    nickname: nickname ?? null,
    roleIds: roleKeys.map((k) => inst.roleIds[k]).filter(Boolean),
    joinedAt: tick(1),
  };
}

function voice(inst: InstantiatedSpace, channelKey: string, userId: string, extra: Partial<VoiceState> = {}): VoiceState {
  return {
    userId,
    spaceId: inst.space.id,
    channelId: inst.channelIds[channelKey],
    selfMute: false,
    selfDeaf: false,
    serverMute: false,
    serverDeaf: false,
    selfVideo: false,
    selfStream: false,
    suppress: false,
    joinedAt: new Date().toISOString(),
    ...extra,
  };
}

export function buildDemoSeed(meId: string): Seeded[] {
  // ── Space 1: Vero HQ (community, owned by me) ───────────────────────────
  const hq = instantiateTemplate({ templateId: 'community', name: 'Vero HQ', ownerId: meId, accent: '#D6A657', mode: 'community' });
  hq.space.description = 'Official community for Vero — privacy-first messaging.';
  hq.space.isDiscoverable = true;
  const hqMembers: Member[] = [
    hq.owner,
    member(hq, 'u_aria', ['mod']),
    member(hq, 'u_kai', ['verified']),
    member(hq, 'u_nova', []),
    member(hq, 'u_zane', ['mod']),
    member(hq, 'u_mira', ['verified']),
    member(hq, 'u_leo', []),
    member(hq, 'u_sol', []),
    member(hq, 'u_ivy', []),
    member(hq, 'u_rex', []),
    member(hq, 'u_guardian', ['mod']),
  ];
  const hqMsgs: ChannelMessage[] = [
    msg(hq, 'welcome', meId, '**Welcome to Vero HQ!** 🛡️\nRead <#' + hq.channelIds.rules + '>, then say hi in <#' + hq.channelIds.general + '>.', { pinned: true }),
    msg(hq, 'rules', meId, '1. Be kind.\n2. No spam or self-promo.\n3. Keep it SFW outside age-gated channels.\n4. Mods have final say.'),
    msg(hq, 'ann', meId, '@everyone **Spaces are here!** Roles, voice, stage, forums — all in Vero. 🎉'),
    msg(hq, 'general', 'u_aria', 'yo the new Spaces tab is clean 😮'),
    msg(hq, 'general', 'u_kai', 'role editor is actually nice, drag to reorder works'),
    msg(hq, 'general', 'u_mira', 'can we get a `#memes` channel?', { reactions: [{ emoji: '👍', userIds: ['u_kai', 'u_sol', 'u_rex'] }, { emoji: '😂', userIds: ['u_aria'] }] }),
    msg(hq, 'general', 'u_zane', '||the stage AMA starts soon btw||'),
    msg(hq, 'general', 'u_sol', 'hey <@' + meId + '> is private mode end-to-end encrypted too?'),
    msg(hq, 'intro', 'u_rex', 'Hey all, Rex here — security researcher, coffee addict ☕'),
    msg(hq, 'modchat', 'u_aria', 'Guardian caught 3 spam links overnight, all handled ✅'),
    msg(hq, 'modlog', 'u_guardian', '🛡️ Blocked a message from **spam_bot_42** in #general — rule: *Block invite links*'),
  ];
  // forum posts as threads are created in LocalSpacesBackend.seedForum
  const hqVoice: VoiceState[] = [
    voice(hq, 'hangout', 'u_kai', { selfVideo: true }),
    voice(hq, 'hangout', 'u_sol'),
    voice(hq, 'townhall', 'u_aria'),
    voice(hq, 'townhall', 'u_zane'),
    voice(hq, 'townhall', 'u_mira', { suppress: true }),
    voice(hq, 'townhall', 'u_rex', { suppress: true, requestToSpeakAt: new Date().toISOString() }),
    voice(hq, 'townhall', 'u_nova', { suppress: true }),
  ];
  const hqStages: StageInstance[] = [
    { channelId: hq.channelIds.townhall, topic: 'Vero Spaces AMA — ask us anything', startedBy: 'u_aria', startedAt: new Date(Date.now() - 1000 * 60 * 14).toISOString() },
  ];

  // ── Space 2: Night City Squad (private, owned by Aria, I'm a Member) ────
  const nc = instantiateTemplate({ templateId: 'gaming', name: 'Night City Squad', ownerId: 'u_aria', accent: '#9C5B43', mode: 'private' });
  const ncMembers: Member[] = [
    { ...nc.owner },
    member(nc, meId, ['member']),
    member(nc, 'u_kai', ['mod', 'member']),
    member(nc, 'u_zane', ['member']),
    member(nc, 'u_nova', ['member']),
    member(nc, 'u_rex', ['member'], 'RexTheWrecker'),
    member(nc, 'u_ivy', ['member']),
  ];
  const ncMsgs: ChannelMessage[] = [
    msg(nc, 'rules', 'u_aria', 'No toxicity. Comms in voice. Have fun 🎮'),
    msg(nc, 'ann', 'u_aria', '@everyone Ranked night Friday 9pm — be there!'),
    msg(nc, 'general', 'u_kai', 'anyone up for ranked tonight?'),
    msg(nc, 'general', 'u_zane', 'im down after 10'),
    msg(nc, 'general', 'u_rex', 'that clutch last night was insane 🔥', { reactions: [{ emoji: '🔥', userIds: ['u_aria', 'u_kai', meId] }] }),
    msg(nc, 'general', 'u_aria', 'Lounge is open, hop in <@' + meId + '>'),
    msg(nc, 'lfg', 'u_nova', 'Diamond 2 support LF duo, EU, evenings'),
    msg(nc, 'modchat', 'u_kai', 'should we add a clips bot?'),
  ];
  const ncVoice: VoiceState[] = [
    voice(nc, 'lounge', 'u_aria'),
    voice(nc, 'lounge', 'u_kai'),
    voice(nc, 'lounge', 'u_zane', { selfMute: true }),
    voice(nc, 'squad1', 'u_rex', { selfStream: true }),
    voice(nc, 'squad1', 'u_ivy', { selfDeaf: true, selfMute: true }),
  ];

  // ── Space 3: CS Study Circle (private, owned by Mira) ───────────────────
  const st = instantiateTemplate({ templateId: 'study', name: 'CS Study Circle', ownerId: 'u_mira', accent: '#1F4E40', mode: 'private' });
  const stMembers: Member[] = [
    { ...st.owner },
    member(st, meId, ['student']),
    member(st, 'u_sol', ['student']),
    member(st, 'u_leo', ['student']),
    member(st, 'u_kai', ['teacher']),
  ];
  const stMsgs: ChannelMessage[] = [
    msg(st, 'resources', 'u_mira', 'Algorithms cheat sheet: https://example.com/algos 📌', { pinned: true }),
    msg(st, 'general', 'u_sol', 'exam is next week 😭'),
    msg(st, 'general', 'u_kai', 'office hours on stage Thursday, bring questions'),
    msg(st, 'general', 'u_leo', '```ts\nconst fib = (n: number): number => n < 2 ? n : fib(n-1) + fib(n-2);\n```\nwhy is this so slow lol'),
    msg(st, 'general', 'u_mira', 'memoize it! *dynamic programming* ftw'),
  ];
  const stVoice: VoiceState[] = [voice(st, 'room', 'u_sol', { selfMute: true })];

  return [
    { inst: hq, members: hqMembers, messages: hqMsgs, voice: hqVoice, stages: hqStages },
    { inst: nc, members: ncMembers, messages: ncMsgs, voice: ncVoice, stages: [] },
    { inst: st, members: stMembers, messages: stMsgs, voice: stVoice, stages: [] },
  ];
}

export const DEMO_FORUM_POSTS: Array<{ space: 0 | 2; forumKey: string; author: string; title: string; body: string; tag: number; replies: string[] }> = [
  { space: 0, forumKey: 'help', author: 'u_mira', title: 'How do private channels work?', body: 'If I deny View Channel for @everyone, can mods still see it?', tag: 0, replies: ['Yes — add an override that allows View Channel for the Moderator role.', 'Use “View Space as role” to double check!'] },
  { space: 0, forumKey: 'help', author: 'u_rex', title: 'Voice drops on mobile data', body: 'Sometimes I get disconnected when switching from wifi to 5G.', tag: 1, replies: ['We auto-reconnect within ~2s now, which build are you on?'] },
  { space: 0, forumKey: 'help', author: 'u_kai', title: 'Idea: custom role icons', body: 'Would love emoji/icons next to role names.', tag: 2, replies: ['Shipped! Check the role editor 😎'] },
  { space: 2, forumKey: 'help', author: 'u_leo', title: 'Big-O of binary search?', body: 'Why is it log n and not n/2?', tag: 0, replies: ['Each step halves the remaining range → log₂(n) steps.'] },
];
