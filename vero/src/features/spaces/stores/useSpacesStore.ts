/**
 * Vero Spaces store (Zustand). Normalized state + backend event reducer.
 * UI reads with selectors; all writes go through the backend (authoritative).
 */
import { getPrefs } from './useSpacesPrefs';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { generateUUID } from '../../../shared/utils/uuid';
import type {
  Channel, ChannelMessage, Member, ReadState, Role, Space, SpaceUser, StageInstance, VoiceState,
  NotificationSetting,
} from '../models';
import type { SpaceEvent, SpacesBackend } from '../backend/SpacesBackend';
import { LocalSpacesBackend } from '../backend/LocalSpacesBackend';
import { SupabaseSpacesBackend, isSupabaseConfigured } from '../backend/SupabaseSpacesBackend';
import { SimulatedEngine, type MediaEngine } from '../voice/MediaEngine';
import { LiveKitEngine } from '../voice/LiveKitEngine';
import { useAuthStore } from '../../auth/useAuthStore';

export interface SpaceData {
  roles: Role[];
  members: Member[];
  channels: Channel[];
  voiceStates: VoiceState[];
  stages: StageInstance[];
  loaded: boolean;
}

export interface MessageWindow {
  items: ChannelMessage[];
  loading: boolean;
  hasMore: boolean;
  loaded: boolean;
}

export interface Toast {
  id: string;
  kind: 'error' | 'info' | 'success';
  text: string;
}

interface SpacesState {
  backend: SpacesBackend | null;
  me: SpaceUser | null;
  ready: boolean;
  spaceOrder: string[];
  spaces: Record<string, Space>;
  data: Record<string, SpaceData>;
  users: Record<string, SpaceUser>;
  messages: Record<string, MessageWindow>;
  typing: Record<string, Record<string, number>>; // channelId -> userId -> expiresAt
  readStates: Record<string, ReadState>;
  notif: NotificationSetting[];
  speaking: Record<string, boolean>;
  activeSpaceId: string | null; // null = home/DMs
  lastChannel: Record<string, string>;
  collapsed: Record<string, boolean>; // category collapse
  toasts: Toast[];
  voiceEngine: MediaEngine | null;
  voiceNotice: string | null;

  init: (me: SpaceUser) => Promise<void>;
  teardown: () => void;
  openSpace: (spaceId: string | null) => Promise<void>;
  refreshSpace: (spaceId: string) => Promise<void>;
  setLastChannel: (spaceId: string, channelId: string) => void;
  toggleCollapsed: (categoryId: string) => void;
  loadMessages: (channelId: string) => Promise<void>;
  loadOlder: (channelId: string) => Promise<void>;
  sendMessage: (channelId: string, content: string, replyToId?: string | null, attachments?: ChannelMessage['attachments']) => Promise<void>;
  retryMessage: (channelId: string, messageId: string) => Promise<void>;
  ack: (channelId: string) => void;
  toast: (text: string, kind?: Toast['kind']) => void;
  dismissToast: (id: string) => void;
  /** Run a backend call, surfacing errors as toasts. Returns undefined on failure. */
  run: <T>(fn: (b: SpacesBackend) => Promise<T>, success?: string) => Promise<T | undefined>;

  joinVoice: (channelId: string) => Promise<void>;
  leaveVoice: () => Promise<void>;
  toggleMute: () => Promise<void>;
  /** Push-to-talk key held/released (only matters when input mode is push to talk). */
  setPushToTalk: (held: boolean) => void;
  /** Applies the "default notifications for new Spaces" preference. */
  applyDefaultNotify: (spaceId: string) => Promise<void>;
  toggleDeafen: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  toggleScreen: () => Promise<void>;
  setSpeaking: (userId: string, speaking: boolean) => void;
}

const LAST_KEY = 'vero_spaces_ui_v1';
const emptyData = (): SpaceData => ({ roles: [], members: [], channels: [], voiceStates: [], stages: [], loaded: false });
const sortMsgs = (a: ChannelMessage, b: ChannelMessage) => a.createdAt.localeCompare(b.createdAt);

export const useSpacesStore = create<SpacesState>((set, get) => {
  const persistUi = () => {
    const { lastChannel, collapsed, activeSpaceId } = get();
    AsyncStorage.setItem(LAST_KEY, JSON.stringify({ lastChannel, collapsed, activeSpaceId })).catch(() => {});
  };

  const patchData = (spaceId: string, fn: (d: SpaceData) => Partial<SpaceData>) => {
    set((s) => {
      const d = s.data[spaceId] ?? emptyData();
      return { data: { ...s.data, [spaceId]: { ...d, ...fn(d) } } };
    });
  };

  const findSpaceOfChannel = (channelId: string): string | undefined => {
    const { data } = get();
    for (const [sid, d] of Object.entries(data)) if (d.channels.some((c) => c.id === channelId)) return sid;
    return undefined;
  };

  const apply = (e: SpaceEvent) => {
    switch (e.type) {
      case 'space.upsert':
        set((s) => ({
          spaces: { ...s.spaces, [e.space.id]: e.space },
          spaceOrder: s.spaceOrder.includes(e.space.id) ? s.spaceOrder : [...s.spaceOrder, e.space.id],
        }));
        if (!get().data[e.space.id]?.loaded) get().refreshSpace(e.space.id);
        break;
      case 'space.remove':
        set((s) => {
          const spaces = { ...s.spaces };
          delete spaces[e.spaceId];
          const data = { ...s.data };
          delete data[e.spaceId];
          return {
            spaces,
            data,
            spaceOrder: s.spaceOrder.filter((id) => id !== e.spaceId),
            activeSpaceId: s.activeSpaceId === e.spaceId ? null : s.activeSpaceId,
          };
        });
        break;
      case 'snapshot': {
        const snap = e.snapshot;
        set((s) => {
          const users = { ...s.users };
          snap.users.forEach((u) => (users[u.id] = { ...users[u.id], ...u }));
          return {
            spaces: { ...s.spaces, [snap.space.id]: snap.space },
            users,
            data: {
              ...s.data,
              [snap.space.id]: { roles: snap.roles, members: snap.members, channels: snap.channels, voiceStates: snap.voiceStates, stages: snap.stages, loaded: true },
            },
          };
        });
        break;
      }
      case 'channel.upsert':
        patchData(e.channel.spaceId, (d) => {
          const i = d.channels.findIndex((c) => c.id === e.channel.id);
          const channels = [...d.channels];
          if (i >= 0) channels[i] = e.channel;
          else channels.push(e.channel);
          return { channels };
        });
        break;
      case 'channel.remove':
        patchData(e.spaceId, (d) => ({ channels: d.channels.filter((c) => c.id !== e.channelId) }));
        break;
      case 'role.upsert':
        patchData(e.role.spaceId, (d) => {
          const i = d.roles.findIndex((r) => r.id === e.role.id);
          const roles = [...d.roles];
          if (i >= 0) roles[i] = e.role;
          else roles.push(e.role);
          return { roles };
        });
        break;
      case 'role.remove':
        patchData(e.spaceId, (d) => ({ roles: d.roles.filter((r) => r.id !== e.roleId) }));
        break;
      case 'member.upsert':
        if (e.user) set((s) => ({ users: { ...s.users, [e.user!.id]: e.user! } }));
        patchData(e.member.spaceId, (d) => {
          const i = d.members.findIndex((m) => m.userId === e.member.userId);
          const members = [...d.members];
          if (i >= 0) members[i] = e.member;
          else members.push(e.member);
          return { members };
        });
        break;
      case 'member.remove':
        if (e.userId === get().me?.id) {
          apply({ type: 'space.remove', spaceId: e.spaceId });
          get().toast('You were removed from this Space.', 'info');
          break;
        }
        patchData(e.spaceId, (d) => ({ members: d.members.filter((m) => m.userId !== e.userId) }));
        break;
      case 'user.upsert':
        set((s) => ({ users: { ...s.users, [e.user.id]: { ...s.users[e.user.id], ...e.user } } }));
        break;
      case 'message.upsert': {
        const m = e.message;
        set((s) => {
          const w = s.messages[m.channelId];
          const out: Partial<SpacesState> = {};
          if (w) {
            const items = [...w.items];
            const i = items.findIndex((x) => x.id === m.id);
            if (i >= 0) items[i] = m;
            else {
              items.push(m);
              items.sort(sortMsgs);
            }
            out.messages = { ...s.messages, [m.channelId]: { ...w, items } };
          }
          // typing ends when a message arrives
          if (s.typing[m.channelId]?.[m.authorId]) {
            const t = { ...s.typing[m.channelId] };
            delete t[m.authorId];
            out.typing = { ...s.typing, [m.channelId]: t };
          }
          return out;
        });
        // mention badge for messages that mention me in channels I'm not reading
        const me = get().me?.id;
        if (me && m.authorId !== me && (m.mentions.includes(me) || (m.mentionEveryone && !getPrefs().suppressEveryone))) {
          set((s) => {
            const rs = s.readStates[m.channelId] ?? { channelId: m.channelId, mentionCount: 0 };
            return { readStates: { ...s.readStates, [m.channelId]: { ...rs, mentionCount: rs.mentionCount + 1 } } };
          });
        }
        break;
      }
      case 'message.remove':
        set((s) => {
          const w = s.messages[e.channelId];
          if (!w) return {};
          return { messages: { ...s.messages, [e.channelId]: { ...w, items: w.items.filter((x) => x.id !== e.messageId) } } };
        });
        break;
      case 'typing':
        if (e.userId === get().me?.id) break;
        set((s) => ({ typing: { ...s.typing, [e.channelId]: { ...(s.typing[e.channelId] || {}), [e.userId]: Date.now() + 9000 } } }));
        setTimeout(() => {
          set((s) => {
            const t = { ...(s.typing[e.channelId] || {}) };
            if (t[e.userId] && t[e.userId] <= Date.now()) delete t[e.userId];
            return { typing: { ...s.typing, [e.channelId]: t } };
          });
        }, 9100);
        break;
      case 'voice.upsert':
        patchData(e.state.spaceId, (d) => ({ voiceStates: [...d.voiceStates.filter((v) => v.userId !== e.state.userId), e.state] }));
        // also remove from other spaces (one VC at a time)
        set((s) => {
          const data = { ...s.data };
          for (const [sid, d] of Object.entries(data)) {
            if (sid !== e.state.spaceId && d.voiceStates.some((v) => v.userId === e.state.userId)) {
              data[sid] = { ...d, voiceStates: d.voiceStates.filter((v) => v.userId !== e.state.userId) };
            }
          }
          return { data };
        });
        if (e.state.userId === get().me?.id) syncEngine(e.state);
        break;
      case 'voice.remove': {
        const sid = findSpaceOfChannel(e.channelId);
        if (sid) patchData(sid, (d) => ({ voiceStates: d.voiceStates.filter((v) => !(v.userId === e.userId && v.channelId === e.channelId)) }));
        if (e.userId === get().me?.id) {
          const myNow = myVoiceState();
          if (!myNow) {
            get().voiceEngine?.disconnect();
            set({ voiceEngine: null });
          }
        }
        set((s) => ({ speaking: { ...s.speaking, [e.userId]: false } }));
        break;
      }
      case 'voice.speaking':
        get().setSpeaking(e.userId, e.speaking);
        break;
      case 'stage.upsert': {
        const sid = findSpaceOfChannel(e.stage.channelId);
        if (sid) patchData(sid, (d) => ({ stages: [...d.stages.filter((x) => x.channelId !== e.stage.channelId), e.stage] }));
        break;
      }
      case 'refresh':
        get().refreshSpace(e.spaceId);
        break;
      case 'channel.bump': {
        patchData(e.spaceId, (d) => ({
          channels: d.channels.map((c) => (c.id === e.channelId ? { ...c, lastMessageId: e.lastMessageId, lastActivityAt: new Date().toISOString() } : c)),
        }));
        const me = get().me?.id;
        if (me && e.authorId !== me && !get().messages[e.channelId]?.loaded && (e.mentions.includes(me) || (e.mentionEveryone && !getPrefs().suppressEveryone))) {
          set((s) => {
            const rs = s.readStates[e.channelId] ?? { channelId: e.channelId, mentionCount: 0 };
            return { readStates: { ...s.readStates, [e.channelId]: { ...rs, mentionCount: rs.mentionCount + 1 } } };
          });
        }
        if (me && e.authorId === me) {
          set((s) => ({ readStates: { ...s.readStates, [e.channelId]: { channelId: e.channelId, lastReadMessageId: e.lastMessageId, mentionCount: 0 } } }));
        }
        break;
      }
      case 'stage.remove': {
        const sid = findSpaceOfChannel(e.channelId);
        if (sid) patchData(sid, (d) => ({ stages: d.stages.filter((x) => x.channelId !== e.channelId) }));
        break;
      }
    }
  };

  const myVoiceState = (): VoiceState | undefined => {
    const me = get().me?.id;
    for (const d of Object.values(get().data)) {
      const v = d.voiceStates.find((x) => x.userId === me);
      if (v) return v;
    }
    return undefined;
  };

  let lastSynced: VoiceState | null = null;
  let lastMic: boolean | null = null;
  let pttHeld = false;
  const syncEngine = (v: VoiceState) => {
    const eng = get().voiceEngine;
    if (!eng) return;
    // Push to talk: the mic is only live while the key is held (and you're not muted).
    const micOn = !v.selfMute && !v.serverMute && !v.suppress && !v.selfDeaf && (getPrefs().inputMode !== 'ptt' || pttHeld);
    if (!lastSynced || lastSynced.channelId !== v.channelId || lastMic !== micOn) {
      eng.setMicEnabled(micOn);
      lastMic = micOn;
    }
    if (!lastSynced || lastSynced.selfDeaf !== v.selfDeaf || lastSynced.serverDeaf !== v.serverDeaf) eng.setDeafened(v.selfDeaf || v.serverDeaf);
    if (!lastSynced || lastSynced.selfVideo !== v.selfVideo) eng.setCameraEnabled(v.selfVideo);
    if (!lastSynced || lastSynced.selfStream !== v.selfStream) eng.setScreenShareEnabled(v.selfStream);
    lastSynced = { ...v };
  };

  return {
    backend: null,
    me: null,
    ready: false,
    spaceOrder: [],
    spaces: {},
    data: {},
    users: {},
    messages: {},
    typing: {},
    readStates: {},
    notif: [],
    speaking: {},
    activeSpaceId: null,
    lastChannel: {},
    collapsed: {},
    toasts: [],
    voiceEngine: null,
    voiceNotice: null,

    init: async (me) => {
      const cur = get();
      if (cur.backend && cur.me?.id === me.id) return;
      cur.teardown();
      const backend: SpacesBackend = useAuthStore.getState().isDemo || !isSupabaseConfigured() ? new LocalSpacesBackend() : new SupabaseSpacesBackend();
      set({ backend, me, users: { [me.id]: me } });
      backend.subscribe(apply);
      try {
        const ui = JSON.parse((await AsyncStorage.getItem(LAST_KEY)) || '{}');
        set({ lastChannel: ui.lastChannel || {}, collapsed: ui.collapsed || {}, activeSpaceId: ui.activeSpaceId ?? null });
      } catch {}
      try {
        await backend.init(me);
        const [spaces, readStates, notif] = await Promise.all([backend.listSpaces(), backend.getReadStates(), backend.getNotificationSettings()]);
        const rs: Record<string, ReadState> = {};
        readStates.forEach((r) => (rs[r.channelId] = r));
        const map: Record<string, Space> = {};
        spaces.forEach((s) => (map[s.id] = s));
        set({ spaces: map, spaceOrder: spaces.map((s) => s.id), readStates: rs, notif });
        await Promise.all(spaces.map((s) => get().refreshSpace(s.id)));
        const active = get().activeSpaceId;
        if (active && !map[active]) set({ activeSpaceId: spaces[0]?.id ?? null });
        else if (!active && spaces.length) set({ activeSpaceId: spaces[0].id });
      } catch (e: any) {
        get().toast(e?.message ?? 'Failed to load Spaces');
      } finally {
        set({ ready: true });
      }
    },

    teardown: () => {
      get().voiceEngine?.disconnect();
      get().backend?.dispose();
      set({ backend: null, ready: false, spaces: {}, spaceOrder: [], data: {}, messages: {}, readStates: {}, voiceEngine: null });
    },

    openSpace: async (spaceId) => {
      set({ activeSpaceId: spaceId });
      persistUi();
      if (spaceId) {
        get().backend?.watchSpace(spaceId);
        if (!get().data[spaceId]?.loaded) await get().refreshSpace(spaceId);
      }
    },

    refreshSpace: async (spaceId) => {
      const b = get().backend;
      if (!b) return;
      try {
        const snap = await b.getSnapshot(spaceId);
        apply({ type: 'snapshot', snapshot: snap });
      } catch (e: any) {
        console.warn('[Spaces] snapshot failed', e?.message);
      }
    },

    setLastChannel: (spaceId, channelId) => {
      if (get().lastChannel[spaceId] === channelId) return;
      set((s) => ({ lastChannel: { ...s.lastChannel, [spaceId]: channelId } }));
      persistUi();
    },

    toggleCollapsed: (id) => {
      set((s) => ({ collapsed: { ...s.collapsed, [id]: !s.collapsed[id] } }));
      persistUi();
    },

    loadMessages: async (channelId) => {
      const b = get().backend;
      if (!b) return;
      const w = get().messages[channelId];
      if (w?.loaded || w?.loading) return;
      set((s) => ({ messages: { ...s.messages, [channelId]: { items: w?.items ?? [], loading: true, hasMore: true, loaded: false } } }));
      try {
        const items = await b.fetchMessages(channelId, null, 50);
        set((s) => ({ messages: { ...s.messages, [channelId]: { items, loading: false, hasMore: items.length >= 50, loaded: true } } }));
      } catch (e: any) {
        set((s) => ({ messages: { ...s.messages, [channelId]: { items: [], loading: false, hasMore: false, loaded: true } } }));
        get().toast(e?.message ?? 'Could not load messages');
      }
    },

    loadOlder: async (channelId) => {
      const b = get().backend;
      const w = get().messages[channelId];
      if (!b || !w || w.loading || !w.hasMore || !w.items.length) return;
      set((s) => ({ messages: { ...s.messages, [channelId]: { ...w, loading: true } } }));
      try {
        const older = await b.fetchMessages(channelId, w.items[0].id, 50);
        set((s) => {
          const cur = s.messages[channelId];
          const ids = new Set(cur.items.map((m) => m.id));
          return { messages: { ...s.messages, [channelId]: { ...cur, items: [...older.filter((m) => !ids.has(m.id)), ...cur.items], loading: false, hasMore: older.length >= 50 } } };
        });
      } catch {
        set((s) => ({ messages: { ...s.messages, [channelId]: { ...s.messages[channelId], loading: false } } }));
      }
    },

    sendMessage: async (channelId, content, replyToId, attachments) => {
      const { backend: b, me } = get();
      if (!b || !me) return;
      const nonce = generateUUID();
      const spaceId = findSpaceOfChannel(channelId) ?? '';
      const optimistic: ChannelMessage = {
        id: nonce, channelId, spaceId, authorId: me.id, kind: replyToId ? 'reply' : 'default', content,
        replyToId: replyToId ?? null, mentions: [], mentionRoles: [], mentionEveryone: false,
        attachments: attachments ?? [], reactions: [], pinned: false, createdAt: new Date().toISOString(), pending: true,
      };
      set((s) => {
        const w = s.messages[channelId] ?? { items: [], loading: false, hasMore: false, loaded: true };
        return { messages: { ...s.messages, [channelId]: { ...w, items: [...w.items, optimistic] } } };
      });
      try {
        const real = await b.sendMessage({ channelId, content, replyToId, attachments, nonce });
        set((s) => {
          const w = s.messages[channelId];
          const items = w.items.filter((m) => m.id !== nonce && m.id !== real.id);
          items.push(real);
          items.sort(sortMsgs);
          return { messages: { ...s.messages, [channelId]: { ...w, items } } };
        });
      } catch (e: any) {
        set((s) => {
          const w = s.messages[channelId];
          return { messages: { ...s.messages, [channelId]: { ...w, items: w.items.map((m) => (m.id === nonce ? { ...m, pending: false, failed: true } : m)) } } };
        });
        get().toast(e?.message ?? 'Message failed to send');
      }
    },

    retryMessage: async (channelId, messageId) => {
      const w = get().messages[channelId];
      const m = w?.items.find((x) => x.id === messageId);
      if (!m) return;
      set((s) => ({ messages: { ...s.messages, [channelId]: { ...w, items: w.items.filter((x) => x.id !== messageId) } } }));
      await get().sendMessage(channelId, m.content, m.replyToId, m.attachments);
    },

    ack: (channelId) => {
      const { backend: b, data, readStates } = get();
      const sid = findSpaceOfChannel(channelId);
      const ch = sid ? data[sid]?.channels.find((c) => c.id === channelId) : undefined;
      const lastId = ch?.lastMessageId ?? get().messages[channelId]?.items.slice(-1)[0]?.id;
      if (!lastId) return;
      const rs = readStates[channelId];
      if (rs && rs.lastReadMessageId === lastId && rs.mentionCount === 0) return;
      set((s) => ({ readStates: { ...s.readStates, [channelId]: { channelId, lastReadMessageId: lastId, mentionCount: 0 } } }));
      b?.ackChannel(channelId, lastId).catch(() => {});
    },

    toast: (text, kind = 'error') => {
      const id = generateUUID();
      set((s) => ({ toasts: [...s.toasts.slice(-2), { id, kind, text }] }));
      setTimeout(() => get().dismissToast(id), kind === 'error' ? 4200 : 2600);
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    run: async (fn, success) => {
      const b = get().backend;
      if (!b) return undefined;
      try {
        const r = await fn(b);
        if (success) get().toast(success, 'success');
        return r;
      } catch (e: any) {
        get().toast(e?.message ?? 'Something went wrong');
        return undefined;
      }
    },

    joinVoice: async (channelId) => {
      const { backend: b, me } = get();
      if (!b || !me) return;
      const current = myVoiceState();
      if (current?.channelId === channelId) return;
      try {
        const res = await b.joinVoice(channelId);
        await get().voiceEngine?.disconnect();
        const engine: MediaEngine = res.livekit ? new LiveKitEngine() : new SimulatedEngine();
        lastSynced = null;
        lastMic = null;
        set({ voiceEngine: engine, voiceNotice: null });
        await engine.connect(res.livekit, {
          onLocalSpeaking: (sp) => get().setSpeaking(me.id, sp),
          onRemoteSpeaking: (uid, sp) => get().setSpeaking(uid, sp),
          onDisconnected: () => {},
          onError: (msg) => set({ voiceNotice: msg }),
        });
        apply({ type: 'voice.upsert', state: res.state });
        syncEngine(res.state);
        if (getPrefs().joinMuted && !res.state.selfMute) await get().run((b) => b.updateVoice({ selfMute: true }));
        if (!res.livekit && b.kind === 'supabase') set({ voiceNotice: 'Voice server not configured — presence only.' });
        if (Platform.OS !== 'web' && b.kind === 'local') set({ voiceNotice: 'Demo mode: voice is simulated.' });
      } catch (e: any) {
        get().toast(e?.message ?? 'Could not join voice');
      }
    },

    leaveVoice: async () => {
      await get().voiceEngine?.disconnect();
      set({ voiceEngine: null, voiceNotice: null });
      lastSynced = null;
      await get().run((b) => b.leaveVoice());
    },

    setPushToTalk: (held) => {
      if (pttHeld === held) return;
      pttHeld = held;
      const v = myVoiceState();
      if (v) syncEngine(v);
    },
    applyDefaultNotify: async (spaceId) => {
      const level = getPrefs().defaultNotify;
      if (level === 'all') return;
      const next = { spaceId, channelId: null, level, mutedUntil: null };
      set((s) => ({ notif: [...s.notif.filter((n) => !(n.spaceId === spaceId && !n.channelId)), next] }));
      await get().run((b) => b.setNotificationSetting(next));
    },
    toggleMute: async () => {
      const v = myVoiceState();
      if (!v) return;
      await get().run((b) => b.updateVoice(v.selfDeaf ? { selfDeaf: false, selfMute: false } : { selfMute: !v.selfMute }));
    },
    toggleDeafen: async () => {
      const v = myVoiceState();
      if (!v) return;
      await get().run((b) => b.updateVoice({ selfDeaf: !v.selfDeaf, ...(v.selfDeaf ? { selfMute: false } : {}) }));
    },
    toggleVideo: async () => {
      const v = myVoiceState();
      if (!v) return;
      await get().run((b) => b.updateVoice({ selfVideo: !v.selfVideo }));
    },
    toggleScreen: async () => {
      const v = myVoiceState();
      if (!v) return;
      await get().run((b) => b.updateVoice({ selfStream: !v.selfStream }));
    },
    setSpeaking: (userId, speaking) => {
      if (!!get().speaking[userId] === speaking) return;
      set((s) => ({ speaking: { ...s.speaking, [userId]: speaking } }));
    },
  };
});
