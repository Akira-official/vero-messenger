-- ============================================================================
-- 016 — Vero Spaces: Discord-style servers, channels, roles, voice & stage
-- See CHANNELS_PLAN.md. Mirrors src/features/spaces/permissions/*.ts.
--
-- SECURITY MODEL
--  * Every table has RLS. Clients can SELECT what they're allowed to see.
--  * Clients can NOT write tables directly. All writes go through SECURITY DEFINER
--    RPCs below, which (1) compute permissions, (2) enforce role hierarchy,
--    (3) validate, (4) write, (5) audit, (6) broadcast a realtime event.
--  * Private Spaces store only ciphertext for messages (content IS NULL).
--  * Realtime topics are private and authorized via RLS on realtime.messages:
--      space:<spaceId>   members      — structure, members, voice, stage, unread bumps
--      spch:<channelId>  VIEW_CHANNEL — messages, reactions, typing
--      spuser:<userId>   self         — events about restricted channels, kicks
--  * Every object is prefixed (space_* / spc_*) so nothing collides with 007's
--    broadcast channels (create_channel, channel_posts, …).
-- ============================================================================

-- Uses only built-ins (gen_random_uuid); no extensions needed.

-- ── helpers ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION spc_try_uuid(p text) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN p::uuid;
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION spc_bit(n int) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$ SELECT (1::bigint << n) $$;

-- Permission bit numbers (keep in sync with permissions/bits.ts)
--  0 CREATE_INVITE  1 KICK  2 BAN  3 ADMINISTRATOR  4 MANAGE_CHANNELS  5 MANAGE_SPACE
--  6 ADD_REACTIONS  7 VIEW_AUDIT_LOG  8 PRIORITY_SPEAKER  9 STREAM  10 VIEW_CHANNEL
-- 11 SEND_MESSAGES 12 SEND_TTS 13 MANAGE_MESSAGES 14 EMBED_LINKS 15 ATTACH_FILES
-- 16 READ_MESSAGE_HISTORY 17 MENTION_EVERYONE 18 USE_EXTERNAL_EMOJIS 19 VIEW_INSIGHTS
-- 20 CONNECT 21 SPEAK 22 MUTE_MEMBERS 23 DEAFEN_MEMBERS 24 MOVE_MEMBERS 25 USE_VAD
-- 26 CHANGE_NICKNAME 27 MANAGE_NICKNAMES 28 MANAGE_ROLES 29 MANAGE_WEBHOOKS
-- 30 MANAGE_EXPRESSIONS 31 USE_APP_COMMANDS 32 REQUEST_TO_SPEAK 33 MANAGE_EVENTS
-- 34 MANAGE_THREADS 35 CREATE_PUBLIC_THREADS 36 CREATE_PRIVATE_THREADS
-- 37 USE_EXTERNAL_STICKERS 38 SEND_MESSAGES_IN_THREADS 39 USE_SOUNDBOARD
-- 40 MODERATE_MEMBERS 41 SEND_VOICE_MESSAGES 42 CREATE_POLLS 43 PIN_MESSAGES 44 BYPASS_SLOWMODE
CREATE OR REPLACE FUNCTION spc_all_perms() RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$ SELECT ((1::bigint << 45) - 1) $$;

-- ── tables ──────────────────────────────────────────────────────────────────
CREATE TABLE spaces (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id              UUID NOT NULL REFERENCES auth.users(id),
  name                  TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  description           TEXT CHECK (char_length(description) <= 1000),
  icon_url              TEXT,
  banner_url            TEXT,
  accent                TEXT NOT NULL DEFAULT '#8B5CF6',
  mode                  TEXT NOT NULL DEFAULT 'private' CHECK (mode IN ('private','community')),
  is_discoverable       BOOLEAN NOT NULL DEFAULT FALSE,
  verification_level    SMALLINT NOT NULL DEFAULT 0,
  default_notifications SMALLINT NOT NULL DEFAULT 1,
  system_channel_id     UUID,
  rules_channel_id      UUID,
  afk_channel_id        UUID,
  key_version           INT NOT NULL DEFAULT 1,     -- private spaces: bumps on member removal
  member_count          INT NOT NULL DEFAULT 1,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT is_discoverable OR mode = 'community')
);

CREATE TABLE space_roles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),  -- @everyone: id = space_id
  space_id        UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  color           INT NOT NULL DEFAULT 0,
  icon            TEXT,
  position        INT NOT NULL,
  permissions     BIGINT NOT NULL DEFAULT 0,
  hoist           BOOLEAN NOT NULL DEFAULT FALSE,
  mentionable     BOOLEAN NOT NULL DEFAULT FALSE,
  self_assignable BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ON space_roles(space_id, position);

CREATE TABLE space_members (
  space_id        UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nickname        TEXT CHECK (char_length(nickname) <= 32),
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  timed_out_until TIMESTAMPTZ,
  is_pending      BOOLEAN NOT NULL DEFAULT FALSE,
  invite_code     TEXT,
  PRIMARY KEY (space_id, user_id)
);
CREATE INDEX ON space_members(user_id);

CREATE TABLE space_member_roles (
  space_id UUID NOT NULL,
  user_id  UUID NOT NULL,
  role_id  UUID NOT NULL REFERENCES space_roles(id) ON DELETE CASCADE,
  PRIMARY KEY (space_id, user_id, role_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_members(space_id, user_id) ON DELETE CASCADE
);
CREATE INDEX ON space_member_roles(role_id);

CREATE TABLE space_channels (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id         UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  type             TEXT NOT NULL CHECK (type IN ('category','text','announcement','forum','voice','stage','public_thread','private_thread')),
  parent_id        UUID REFERENCES space_channels(id) ON DELETE SET NULL,
  name             TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  topic            TEXT CHECK (char_length(topic) <= 1024),
  position         INT NOT NULL DEFAULT 0,
  synced           BOOLEAN NOT NULL DEFAULT TRUE,
  nsfw             BOOLEAN NOT NULL DEFAULT FALSE,
  slowmode_sec     INT NOT NULL DEFAULT 0 CHECK (slowmode_sec BETWEEN 0 AND 21600),
  bitrate          INT NOT NULL DEFAULT 64000,
  user_limit       INT NOT NULL DEFAULT 0 CHECK (user_limit BETWEEN 0 AND 99),
  tags             JSONB NOT NULL DEFAULT '[]',     -- forum: [{id,name,emoji}]
  require_tag      BOOLEAN NOT NULL DEFAULT FALSE,
  owner_id         UUID REFERENCES auth.users(id),   -- threads
  applied_tags     UUID[] NOT NULL DEFAULT '{}',
  archived         BOOLEAN NOT NULL DEFAULT FALSE,
  locked           BOOLEAN NOT NULL DEFAULT FALSE,
  message_count    INT NOT NULL DEFAULT 0,
  starter_message_id UUID,
  last_message_id  UUID,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ON space_channels(space_id, parent_id, position);

CREATE TABLE space_overwrites (
  channel_id  UUID NOT NULL REFERENCES space_channels(id) ON DELETE CASCADE,
  target_type SMALLINT NOT NULL CHECK (target_type IN (0,1)),   -- 0 role, 1 member
  target_id   UUID NOT NULL,
  allow       BIGINT NOT NULL DEFAULT 0,
  deny        BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (channel_id, target_type, target_id),
  CHECK (allow & deny = 0)
);

CREATE TABLE space_thread_members (
  thread_id UUID REFERENCES space_channels(id) ON DELETE CASCADE,
  user_id   UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (thread_id, user_id)
);

CREATE TABLE space_messages (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id       UUID NOT NULL REFERENCES space_channels(id) ON DELETE CASCADE,
  space_id         UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  author_id        UUID NOT NULL REFERENCES auth.users(id),
  kind             TEXT NOT NULL DEFAULT 'default',
  content          TEXT CHECK (char_length(content) <= 4000),   -- community spaces
  ciphertext       TEXT,                                         -- private spaces
  key_version      INT,
  reply_to_id      UUID,
  thread_id        UUID,
  mentions         UUID[] NOT NULL DEFAULT '{}',
  mention_roles    UUID[] NOT NULL DEFAULT '{}',
  mention_everyone BOOLEAN NOT NULL DEFAULT FALSE,
  attachments      JSONB NOT NULL DEFAULT '[]',
  pinned           BOOLEAN NOT NULL DEFAULT FALSE,
  nonce            TEXT,
  edited_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON space_messages(channel_id, created_at DESC);
CREATE INDEX ON space_messages USING GIN (mentions);
CREATE INDEX space_messages_fts ON space_messages USING GIN (to_tsvector('simple', coalesce(content, ''))) WHERE content IS NOT NULL;

CREATE TABLE space_message_reactions (
  message_id UUID NOT NULL REFERENCES space_messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL CHECK (char_length(emoji) <= 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE space_read_states (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES space_channels(id) ON DELETE CASCADE,
  last_read_message_id UUID,
  mention_count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, channel_id)
);

CREATE TABLE space_notification_settings (
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  space_id    UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  channel_id  UUID REFERENCES space_channels(id) ON DELETE CASCADE,
  level       TEXT CHECK (level IN ('all','mentions','nothing')),
  muted_until TIMESTAMPTZ
);
CREATE UNIQUE INDEX ON space_notification_settings(user_id, space_id, coalesce(channel_id, '00000000-0000-0000-0000-000000000000'));

CREATE TABLE space_slowmode (
  channel_id UUID NOT NULL REFERENCES space_channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  last_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE space_voice_states (
  user_id      UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  space_id     UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  channel_id   UUID NOT NULL REFERENCES space_channels(id) ON DELETE CASCADE,
  self_mute    BOOLEAN NOT NULL DEFAULT FALSE,
  self_deaf    BOOLEAN NOT NULL DEFAULT FALSE,
  server_mute  BOOLEAN NOT NULL DEFAULT FALSE,
  server_deaf  BOOLEAN NOT NULL DEFAULT FALSE,
  self_video   BOOLEAN NOT NULL DEFAULT FALSE,
  self_stream  BOOLEAN NOT NULL DEFAULT FALSE,
  suppress     BOOLEAN NOT NULL DEFAULT FALSE,
  request_to_speak_at TIMESTAMPTZ,
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ON space_voice_states(channel_id);

CREATE TABLE space_stage_instances (
  channel_id UUID PRIMARY KEY REFERENCES space_channels(id) ON DELETE CASCADE,
  topic      TEXT NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 120),
  started_by UUID NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE space_invites (
  code        TEXT PRIMARY KEY,
  space_id    UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  channel_id  UUID REFERENCES space_channels(id) ON DELETE CASCADE,
  inviter_id  UUID NOT NULL REFERENCES auth.users(id),
  max_uses    INT NOT NULL DEFAULT 0,
  uses        INT NOT NULL DEFAULT 0,
  max_age_sec INT NOT NULL DEFAULT 604800,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE space_bans (
  space_id   UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL,
  reason     TEXT,
  banned_by  UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (space_id, user_id)
);

CREATE TABLE space_guardian_rules (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id        UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('keyword','mention_spam','links','invites')),
  keywords        TEXT[] NOT NULL DEFAULT '{}',
  mention_limit   INT NOT NULL DEFAULT 5,
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  exempt_role_ids UUID[] NOT NULL DEFAULT '{}'
);

CREATE TABLE space_audit_log (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id   UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  actor_id   UUID NOT NULL,
  action     TEXT NOT NULL,
  target_id  UUID,
  summary    TEXT NOT NULL,
  reason     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ON space_audit_log(space_id, created_at DESC);

-- Private Spaces: the Space key wrapped for each member device (X25519 sealed envelope).
CREATE TABLE space_key_envelopes (
  space_id    UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  device_id   UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL,
  key_version INT NOT NULL,
  envelope    JSONB NOT NULL,           -- EncryptedMessage from CryptoManager (never the raw key)
  wrapped_by  UUID NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (space_id, device_id, key_version)
);

-- ── permission engine ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION spc_is_member(p_space uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM space_members WHERE space_id = p_space AND user_id = p_user)
$$;

CREATE OR REPLACE FUNCTION spc_space_permissions(p_space uuid, p_user uuid) RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_owner uuid;
  v_perms bigint;
BEGIN
  SELECT owner_id INTO v_owner FROM spaces WHERE id = p_space;
  IF v_owner IS NULL OR NOT spc_is_member(p_space, p_user) THEN RETURN 0; END IF;
  IF v_owner = p_user THEN RETURN spc_all_perms(); END IF;
  SELECT coalesce(bit_or(r.permissions), 0) INTO v_perms
  FROM space_roles r
  WHERE r.space_id = p_space
    AND (r.id = p_space OR r.id IN (SELECT role_id FROM space_member_roles WHERE space_id = p_space AND user_id = p_user));
  IF v_perms & spc_bit(3) <> 0 THEN RETURN spc_all_perms(); END IF;
  RETURN v_perms;
END $$;

CREATE OR REPLACE FUNCTION spc_highest_position(p_space uuid, p_user uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN (SELECT owner_id FROM spaces WHERE id = p_space) = p_user THEN 2147483647
    ELSE coalesce((SELECT max(r.position) FROM space_roles r JOIN space_member_roles mr ON mr.role_id = r.id
                   WHERE mr.space_id = p_space AND mr.user_id = p_user), 0) END
$$;

CREATE OR REPLACE FUNCTION spc_channel_permissions(p_channel uuid, p_user uuid) RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  src uuid;
  src_type text;
  v_base bigint;
  v_allow bigint := 0;
  v_deny bigint := 0;
  ow record;
  v_timeout timestamptz;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  IF NOT FOUND THEN RETURN 0; END IF;
  v_base := spc_space_permissions(c.space_id, p_user);
  IF v_base = spc_all_perms() THEN RETURN v_base; END IF;
  IF v_base = 0 THEN RETURN 0; END IF;

  src := c.id; src_type := c.type;
  IF c.type IN ('public_thread','private_thread') AND c.parent_id IS NOT NULL THEN
    src := c.parent_id;
    SELECT type INTO src_type FROM space_channels WHERE id = src;
  END IF;

  -- @everyone overwrite
  SELECT allow, deny INTO ow FROM space_overwrites WHERE channel_id = src AND target_type = 0 AND target_id = c.space_id;
  IF FOUND THEN v_base := (v_base & ~ow.deny) | ow.allow; END IF;
  -- role overwrites (combined)
  SELECT coalesce(bit_or(o.allow), 0), coalesce(bit_or(o.deny), 0) INTO v_allow, v_deny
  FROM space_overwrites o
  WHERE o.channel_id = src AND o.target_type = 0 AND o.target_id <> c.space_id
    AND o.target_id IN (SELECT role_id FROM space_member_roles WHERE space_id = c.space_id AND user_id = p_user);
  v_base := (v_base & ~v_deny) | v_allow;
  -- member overwrite
  SELECT allow, deny INTO ow FROM space_overwrites WHERE channel_id = src AND target_type = 1 AND target_id = p_user;
  IF FOUND THEN v_base := (v_base & ~ow.deny) | ow.allow; END IF;

  IF v_base & spc_bit(10) = 0 THEN RETURN 0; END IF;
  IF src_type NOT IN ('voice','stage','category') AND v_base & spc_bit(11) = 0 THEN
    v_base := v_base & ~(spc_bit(17) | spc_bit(15) | spc_bit(14) | spc_bit(12) | spc_bit(42) | spc_bit(41));
  END IF;
  IF src_type IN ('voice','stage') AND v_base & spc_bit(20) = 0 THEN
    v_base := v_base & ~(spc_bit(21) | spc_bit(9) | spc_bit(22) | spc_bit(23) | spc_bit(24) | spc_bit(25) | spc_bit(8) | spc_bit(39) | spc_bit(32));
  END IF;
  SELECT timed_out_until INTO v_timeout FROM space_members WHERE space_id = c.space_id AND user_id = p_user;
  IF v_timeout IS NOT NULL AND v_timeout > now() THEN
    v_base := v_base & (spc_bit(10) | spc_bit(16));
  END IF;
  -- private threads: owner, thread members, or MANAGE_THREADS only
  IF c.type = 'private_thread' AND c.owner_id <> p_user AND v_base & spc_bit(34) = 0
     AND NOT EXISTS (SELECT 1 FROM space_thread_members WHERE thread_id = c.id AND user_id = p_user) THEN
    RETURN 0;
  END IF;
  RETURN v_base;
END $$;

CREATE OR REPLACE FUNCTION spc_can(p_channel uuid, p_bit int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (spc_channel_permissions(p_channel, auth.uid()) & spc_bit(p_bit)) <> 0
$$;

CREATE OR REPLACE FUNCTION spc_can_space(p_space uuid, p_bit int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (spc_space_permissions(p_space, auth.uid()) & spc_bit(p_bit)) <> 0
$$;

CREATE OR REPLACE FUNCTION spc_require(p_ok boolean, p_msg text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(p_ok, false) THEN RAISE EXCEPTION '%', p_msg USING ERRCODE = '42501'; END IF;
END $$;

-- ── JSON shapes (camelCase, match src/features/spaces/models.ts) ────────────
CREATE OR REPLACE FUNCTION spc_space_json(p_space uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', s.id, 'ownerId', s.owner_id, 'name', s.name, 'description', s.description,
    'iconUrl', s.icon_url, 'bannerUrl', s.banner_url, 'accent', s.accent, 'mode', s.mode,
    'isDiscoverable', s.is_discoverable, 'verificationLevel', s.verification_level,
    'defaultNotifications', s.default_notifications, 'systemChannelId', s.system_channel_id,
    'rulesChannelId', s.rules_channel_id, 'afkChannelId', s.afk_channel_id,
    'memberCount', s.member_count, 'keyVersion', s.key_version, 'createdAt', s.created_at)
  FROM spaces s WHERE s.id = p_space
$$;

CREATE OR REPLACE FUNCTION spc_role_json(p_role uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', r.id, 'spaceId', r.space_id, 'name', r.name, 'color', r.color, 'icon', r.icon,
    'position', r.position, 'permissions', r.permissions::text, 'hoist', r.hoist, 'mentionable', r.mentionable,
    'selfAssignable', r.self_assignable)
  FROM space_roles r WHERE r.id = p_role
$$;

CREATE OR REPLACE FUNCTION spc_member_json(p_space uuid, p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('spaceId', m.space_id, 'userId', m.user_id, 'nickname', m.nickname,
    'joinedAt', m.joined_at, 'timedOutUntil', m.timed_out_until, 'isPending', m.is_pending,
    'roleIds', coalesce((SELECT jsonb_agg(role_id) FROM space_member_roles WHERE space_id = m.space_id AND user_id = m.user_id), '[]'::jsonb))
  FROM space_members m WHERE m.space_id = p_space AND m.user_id = p_user
$$;

CREATE OR REPLACE FUNCTION spc_user_json(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', p.id, 'username', p.username, 'displayName', p.display_name,
    'avatarUrl', CASE WHEN p.avatar_reference LIKE 'http%' THEN p.avatar_reference ELSE NULL END)
  FROM profiles p WHERE p.id = p_user
$$;

CREATE OR REPLACE FUNCTION spc_channel_json(p_channel uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', c.id, 'spaceId', c.space_id, 'type', c.type, 'parentId', c.parent_id,
    'name', c.name, 'topic', c.topic, 'position', c.position, 'synced', c.synced, 'nsfw', c.nsfw,
    'slowmodeSec', c.slowmode_sec, 'bitrate', c.bitrate, 'userLimit', c.user_limit, 'tags', c.tags,
    'requireTag', c.require_tag, 'ownerId', c.owner_id, 'appliedTags', to_jsonb(c.applied_tags),
    'archived', c.archived, 'locked', c.locked, 'messageCount', c.message_count,
    'starterMessageId', c.starter_message_id, 'lastMessageId', c.last_message_id,
    'lastActivityAt', c.last_activity_at, 'createdAt', c.created_at,
    'overwrites', coalesce((SELECT jsonb_agg(jsonb_build_object('type', o.target_type, 'id', o.target_id, 'allow', o.allow::text, 'deny', o.deny::text))
                            FROM space_overwrites o WHERE o.channel_id = c.id), '[]'::jsonb))
  FROM space_channels c WHERE c.id = p_channel
$$;

CREATE OR REPLACE FUNCTION spc_message_json(p_message uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', m.id, 'channelId', m.channel_id, 'spaceId', m.space_id, 'authorId', m.author_id,
    'kind', m.kind, 'content', coalesce(m.content, ''), 'ciphertext', m.ciphertext, 'keyVersion', m.key_version,
    'replyToId', m.reply_to_id, 'threadId', m.thread_id, 'mentions', to_jsonb(m.mentions),
    'mentionRoles', to_jsonb(m.mention_roles), 'mentionEveryone', m.mention_everyone, 'attachments', m.attachments,
    'pinned', m.pinned, 'editedAt', m.edited_at, 'createdAt', m.created_at, 'nonce', m.nonce,
    'encrypted', m.ciphertext IS NOT NULL,
    'reactions', coalesce((SELECT jsonb_agg(jsonb_build_object('emoji', x.emoji, 'userIds', x.users))
                           FROM (SELECT emoji, jsonb_agg(user_id ORDER BY created_at) AS users, min(created_at) AS first
                                 FROM space_message_reactions WHERE message_id = m.id GROUP BY emoji ORDER BY first) x), '[]'::jsonb))
  FROM space_messages m WHERE m.id = p_message
$$;

CREATE OR REPLACE FUNCTION spc_voice_json(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('userId', v.user_id, 'spaceId', v.space_id, 'channelId', v.channel_id,
    'selfMute', v.self_mute, 'selfDeaf', v.self_deaf, 'serverMute', v.server_mute, 'serverDeaf', v.server_deaf,
    'selfVideo', v.self_video, 'selfStream', v.self_stream, 'suppress', v.suppress,
    'requestToSpeakAt', v.request_to_speak_at, 'joinedAt', v.joined_at)
  FROM space_voice_states v WHERE v.user_id = p_user
$$;

-- ── realtime fan-out ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION spc_emit(p_topic text, p_event jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM realtime.send(p_event, 'ev', p_topic, true);
EXCEPTION WHEN others THEN
  NULL; -- realtime unavailable (local tests) — never fail the write
END $$;

-- Restricted channels (not viewable by @everyone) are announced per-user so names don't leak.
CREATE OR REPLACE FUNCTION spc_emit_channel(p_channel uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  ev jsonb;
  m record;
  restricted boolean;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  IF NOT FOUND THEN RETURN; END IF;
  ev := jsonb_build_object('type', 'channel.upsert', 'channel', spc_channel_json(p_channel));
  restricted := EXISTS (SELECT 1 FROM space_overwrites WHERE channel_id = coalesce(CASE WHEN c.type LIKE '%thread' THEN c.parent_id END, c.id)
                        AND target_type = 0 AND target_id = c.space_id AND deny & spc_bit(10) <> 0)
                OR c.type = 'private_thread';
  IF NOT restricted THEN
    PERFORM spc_emit('space:' || c.space_id, ev);
  ELSE
    FOR m IN SELECT user_id FROM space_members WHERE space_id = c.space_id LOOP
      IF spc_channel_permissions(p_channel, m.user_id) & spc_bit(10) <> 0 THEN
        PERFORM spc_emit('spuser:' || m.user_id, ev);
      END IF;
    END LOOP;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION spc_audit(p_space uuid, p_action text, p_summary text, p_target uuid DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO space_audit_log(space_id, actor_id, action, target_id, summary, reason)
  VALUES (p_space, auth.uid(), p_action, p_target, p_summary, p_reason)
$$;

-- ── RLS (read paths) ────────────────────────────────────────────────────────
ALTER TABLE spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_member_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_overwrites ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_thread_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_read_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_notification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_slowmode ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_voice_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_stage_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_bans ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_guardian_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_key_envelopes ENABLE ROW LEVEL SECURITY;

CREATE POLICY spaces_select ON spaces FOR SELECT TO authenticated
  USING (spc_is_member(id, auth.uid()) OR is_discoverable);
CREATE POLICY roles_select ON space_roles FOR SELECT TO authenticated
  USING (spc_is_member(space_id, auth.uid()));
CREATE POLICY members_select ON space_members FOR SELECT TO authenticated
  USING (spc_is_member(space_id, auth.uid()));
CREATE POLICY member_roles_select ON space_member_roles FOR SELECT TO authenticated
  USING (spc_is_member(space_id, auth.uid()));
CREATE POLICY channels_select ON space_channels FOR SELECT TO authenticated
  USING (spc_channel_permissions(id, auth.uid()) & spc_bit(10) <> 0
         OR (type = 'category' AND spc_is_member(space_id, auth.uid())));
CREATE POLICY overwrites_select ON space_overwrites FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM space_channels c WHERE c.id = channel_id AND spc_is_member(c.space_id, auth.uid())));
CREATE POLICY thread_members_select ON space_thread_members FOR SELECT TO authenticated
  USING (spc_channel_permissions(thread_id, auth.uid()) & spc_bit(10) <> 0);
CREATE POLICY messages_select ON space_messages FOR SELECT TO authenticated
  USING (
    spc_channel_permissions(channel_id, auth.uid()) & spc_bit(10) <> 0
    AND (spc_channel_permissions(channel_id, auth.uid()) & spc_bit(16) <> 0
         OR created_at >= (SELECT joined_at FROM space_members WHERE space_id = space_messages.space_id AND user_id = auth.uid()))
  );
CREATE POLICY reactions_select ON space_message_reactions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM space_messages m WHERE m.id = message_id AND spc_channel_permissions(m.channel_id, auth.uid()) & spc_bit(10) <> 0));
CREATE POLICY read_states_select ON space_read_states FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY notif_select ON space_notification_settings FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY voice_select ON space_voice_states FOR SELECT TO authenticated USING (spc_is_member(space_id, auth.uid()));
CREATE POLICY stage_select ON space_stage_instances FOR SELECT TO authenticated
  USING (spc_channel_permissions(channel_id, auth.uid()) & spc_bit(10) <> 0);
CREATE POLICY invites_select ON space_invites FOR SELECT TO authenticated
  USING (inviter_id = auth.uid() OR spc_can_space(space_id, 5));
CREATE POLICY bans_select ON space_bans FOR SELECT TO authenticated USING (spc_can_space(space_id, 2));
CREATE POLICY guardian_select ON space_guardian_rules FOR SELECT TO authenticated USING (spc_is_member(space_id, auth.uid()));
CREATE POLICY audit_select ON space_audit_log FOR SELECT TO authenticated USING (spc_can_space(space_id, 7));
CREATE POLICY envelopes_select ON space_key_envelopes FOR SELECT TO authenticated USING (user_id = auth.uid());

-- No direct writes from clients, ever.
REVOKE INSERT, UPDATE, DELETE ON spaces, space_roles, space_members, space_member_roles, space_channels,
  space_overwrites, space_thread_members, space_messages, space_message_reactions, space_read_states,
  space_notification_settings, space_slowmode, space_voice_states, space_stage_instances, space_invites, space_bans,
  space_guardian_rules, space_audit_log, space_key_envelopes FROM authenticated, anon;

-- Realtime authorization (same pattern as can_use_channel_topic in 007).
create or replace function public.spc_can_use_topic(p_topic text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_me     uuid := auth.uid();
  v_prefix text := split_part(coalesce(p_topic, ''), ':', 1);
  v_id     uuid := spc_try_uuid(split_part(coalesce(p_topic, ''), ':', 2));
begin
  if v_me is null or v_id is null then return false; end if;
  if v_prefix = 'space' then
    return not p_write and spc_is_member(v_id, v_me);
  elsif v_prefix = 'spch' then
    -- reading needs VIEW_CHANNEL; typing broadcasts need SEND_MESSAGES (or SEND_IN_THREADS)
    if p_write then
      return spc_channel_permissions(v_id, v_me) & (spc_bit(11) | spc_bit(38)) <> 0;
    end if;
    return spc_channel_permissions(v_id, v_me) & spc_bit(10) <> 0;
  elsif v_prefix = 'spuser' then
    return not p_write and v_id = v_me;
  end if;
  return false;
end $$;

create policy "vero spaces topic readers"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.spc_can_use_topic((select realtime.topic()), false)
  );

create policy "vero spaces topic writers"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.spc_can_use_topic((select realtime.topic()), true)
  );

revoke execute on function public.spc_can_use_topic(text, boolean) from public, anon;
grant execute on function public.spc_can_use_topic(text, boolean) to authenticated;

-- Community attachments bucket (private Spaces never upload plaintext media).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('space-media', 'space-media', true)
    on conflict (id) do nothing;
  end if;
end $$;

create policy "space media upload by members"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'space-media'
    and spc_is_member(spc_try_uuid(split_part(name, '/', 1)), auth.uid())
    and (select mode from public.spaces where id = spc_try_uuid(split_part(name, '/', 1))) = 'community'
  );

-- ============================================================================
-- RPCs
-- ============================================================================

-- Snapshot of one Space (what the client renders). Filters channels by VIEW_CHANNEL.
CREATE OR REPLACE FUNCTION space_get_snapshot(p_space uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  PERFORM spc_require(spc_is_member(p_space, me), 'You are not a member of this Space.');
  RETURN jsonb_build_object(
    'space', spc_space_json(p_space),
    'roles', coalesce((SELECT jsonb_agg(spc_role_json(id)) FROM space_roles WHERE space_id = p_space), '[]'),
    'members', coalesce((SELECT jsonb_agg(spc_member_json(space_id, user_id)) FROM space_members WHERE space_id = p_space), '[]'),
    'channels', coalesce((SELECT jsonb_agg(spc_channel_json(id)) FROM space_channels c WHERE c.space_id = p_space
                          AND (c.type = 'category' OR spc_channel_permissions(c.id, me) & spc_bit(10) <> 0)), '[]'),
    'voiceStates', coalesce((SELECT jsonb_agg(spc_voice_json(user_id)) FROM space_voice_states WHERE space_id = p_space), '[]'),
    'stages', coalesce((SELECT jsonb_agg(jsonb_build_object('channelId', s.channel_id, 'topic', s.topic, 'startedBy', s.started_by, 'startedAt', s.started_at))
                        FROM space_stage_instances s JOIN space_channels c ON c.id = s.channel_id WHERE c.space_id = p_space), '[]'),
    'users', coalesce((SELECT jsonb_agg(spc_user_json(user_id)) FROM space_members WHERE space_id = p_space), '[]')
  );
END $$;

-- Create a Space from an instantiated template (built client-side by templateFactory.ts).
-- payload: {space:{id,name,mode,accent,iconUrl,systemChannelId,afkChannelId}, roles:[...], channels:[...], creatorRoleIds:[...]}
CREATE OR REPLACE FUNCTION space_create(p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  s jsonb := p_payload->'space';
  v_id uuid := (s->>'id')::uuid;
  r jsonb;
  c jsonb;
  o jsonb;
  n_today int;
BEGIN
  PERFORM spc_require(me IS NOT NULL, 'Sign in first.');
  SELECT count(*) INTO n_today FROM spaces WHERE owner_id = me AND created_at > now() - interval '1 day';
  PERFORM spc_require(n_today < 10, 'You can create up to 10 Spaces per day.');
  PERFORM spc_require(jsonb_array_length(p_payload->'channels') <= 60 AND jsonb_array_length(p_payload->'roles') <= 30, 'Template too large.');

  INSERT INTO spaces(id, owner_id, name, mode, accent, icon_url)
  VALUES (v_id, me, trim(s->>'name'), coalesce(s->>'mode', 'private'), coalesce(s->>'accent', '#8B5CF6'), s->>'iconUrl');

  FOR r IN SELECT * FROM jsonb_array_elements(p_payload->'roles') LOOP
    INSERT INTO space_roles(id, space_id, name, color, icon, position, permissions, hoist, mentionable, self_assignable)
    VALUES ((r->>'id')::uuid, v_id, r->>'name', coalesce((r->>'color')::int, 0), r->>'icon', (r->>'position')::int,
            (r->>'permissions')::bigint & spc_all_perms(), coalesce((r->>'hoist')::boolean, false),
            coalesce((r->>'mentionable')::boolean, false), coalesce((r->>'selfAssignable')::boolean, false));
  END LOOP;
  -- guarantee @everyone exists with id = space id
  INSERT INTO space_roles(id, space_id, name, position, permissions)
  VALUES (v_id, v_id, '@everyone', 0, 0) ON CONFLICT (id) DO NOTHING;

  -- categories first (parents), then the rest
  FOR c IN SELECT * FROM jsonb_array_elements(p_payload->'channels') ORDER BY (value->>'type' <> 'category') LOOP
    INSERT INTO space_channels(id, space_id, type, parent_id, name, topic, position, user_limit, tags)
    VALUES ((c->>'id')::uuid, v_id, c->>'type', spc_try_uuid(c->>'parentId'), c->>'name', c->>'topic',
            coalesce((c->>'position')::int, 0), coalesce((c->>'userLimit')::int, 0), coalesce(c->'tags', '[]'));
    FOR o IN SELECT * FROM jsonb_array_elements(coalesce(c->'overwrites', '[]')) LOOP
      INSERT INTO space_overwrites(channel_id, target_type, target_id, allow, deny)
      VALUES ((c->>'id')::uuid, (o->>'type')::smallint, (o->>'id')::uuid, (o->>'allow')::bigint, (o->>'deny')::bigint & ~(o->>'allow')::bigint);
    END LOOP;
  END LOOP;

  UPDATE spaces SET system_channel_id = spc_try_uuid(s->>'systemChannelId'), afk_channel_id = spc_try_uuid(s->>'afkChannelId') WHERE id = v_id;
  INSERT INTO space_members(space_id, user_id) VALUES (v_id, me);
  INSERT INTO space_member_roles(space_id, user_id, role_id)
  SELECT v_id, me, x::uuid FROM jsonb_array_elements_text(coalesce(p_payload->'creatorRoleIds', '[]')) x
  WHERE EXISTS (SELECT 1 FROM space_roles WHERE id = x::uuid AND space_id = v_id);
  INSERT INTO space_guardian_rules(space_id, name, kind) VALUES (v_id, 'Block invite links', 'invites');
  PERFORM spc_audit(v_id, 'SPACE_UPDATE', 'created the Space ' || trim(s->>'name'));
  RETURN spc_space_json(v_id);
END $$;

CREATE OR REPLACE FUNCTION space_update(p_space uuid, p_patch jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require(spc_can_space(p_space, 5), 'You need the Manage Space permission.');
  UPDATE spaces SET
    name = coalesce(p_patch->>'name', name),
    description = CASE WHEN p_patch ? 'description' THEN p_patch->>'description' ELSE description END,
    icon_url = CASE WHEN p_patch ? 'iconUrl' THEN p_patch->>'iconUrl' ELSE icon_url END,
    accent = coalesce(p_patch->>'accent', accent),
    is_discoverable = coalesce((p_patch->>'isDiscoverable')::boolean, is_discoverable),
    verification_level = coalesce((p_patch->>'verificationLevel')::smallint, verification_level),
    default_notifications = coalesce((p_patch->>'defaultNotifications')::smallint, default_notifications),
    system_channel_id = CASE WHEN p_patch ? 'systemChannelId' THEN spc_try_uuid(p_patch->>'systemChannelId') ELSE system_channel_id END,
    afk_channel_id = CASE WHEN p_patch ? 'afkChannelId' THEN spc_try_uuid(p_patch->>'afkChannelId') ELSE afk_channel_id END,
    updated_at = now()
  WHERE id = p_space;
  PERFORM spc_audit(p_space, 'SPACE_UPDATE', 'updated ' || (SELECT string_agg(k, ', ') FROM jsonb_object_keys(p_patch) k));
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'space.upsert', 'space', spc_space_json(p_space)));
END $$;

CREATE OR REPLACE FUNCTION space_delete(p_space uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require((SELECT owner_id FROM spaces WHERE id = p_space) = auth.uid(), 'Only the owner can delete a Space.');
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'space.remove', 'spaceId', p_space));
  DELETE FROM spaces WHERE id = p_space;
END $$;

CREATE OR REPLACE FUNCTION spc_remove_member(p_space uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_channel uuid;
BEGIN
  SELECT channel_id INTO v_channel FROM space_voice_states WHERE user_id = p_user AND space_id = p_space;
  DELETE FROM space_voice_states WHERE user_id = p_user AND space_id = p_space;
  DELETE FROM space_members WHERE space_id = p_space AND user_id = p_user;
  DELETE FROM space_key_envelopes WHERE space_id = p_space AND user_id = p_user;
  UPDATE spaces SET member_count = (SELECT count(*) FROM space_members WHERE space_id = p_space),
                    key_version = CASE WHEN mode = 'private' THEN key_version + 1 ELSE key_version END
  WHERE id = p_space;
  IF v_channel IS NOT NULL THEN
    PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'voice.remove', 'userId', p_user, 'channelId', v_channel));
  END IF;
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'member.remove', 'spaceId', p_space, 'userId', p_user));
  PERFORM spc_emit('spuser:' || p_user, jsonb_build_object('type', 'space.remove', 'spaceId', p_space));
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'space.upsert', 'space', spc_space_json(p_space)));
END $$;

CREATE OR REPLACE FUNCTION space_leave(p_space uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require((SELECT owner_id FROM spaces WHERE id = p_space) <> auth.uid(), 'Transfer ownership or delete the Space before leaving.');
  PERFORM spc_remove_member(p_space, auth.uid());
END $$;

-- ── channels ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION space_create_channel(p_space uuid, p_type text, p_name text, p_parent uuid, p_topic text, p_private boolean, p_allow_roles uuid[], p_user_limit int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  v_id uuid := gen_random_uuid();
  v_name text := trim(p_name);
  v_pos int;
  rid uuid;
BEGIN
  IF p_parent IS NOT NULL THEN
    PERFORM spc_require(spc_can(p_parent, 4), 'You need the Manage Channels permission.');
  ELSE
    PERFORM spc_require(spc_can_space(p_space, 4), 'You need the Manage Channels permission.');
  END IF;
  PERFORM spc_require(p_type IN ('category','text','announcement','forum','voice','stage'), 'Invalid channel type.');
  PERFORM spc_require((SELECT count(*) FROM space_channels WHERE space_id = p_space AND type NOT LIKE '%thread') < 500, 'Channel limit reached (500).');
  IF p_type IN ('text','announcement','forum') THEN
    v_name := regexp_replace(lower(v_name), '\s+', '-', 'g');
  END IF;
  PERFORM spc_require(char_length(v_name) > 0, 'Channel name is required.');
  SELECT coalesce(max(position) + 1, 0) INTO v_pos FROM space_channels WHERE space_id = p_space AND parent_id IS NOT DISTINCT FROM p_parent;
  INSERT INTO space_channels(id, space_id, type, parent_id, name, topic, position, user_limit, synced, tags)
  VALUES (v_id, p_space, p_type, p_parent, v_name, p_topic, v_pos, coalesce(p_user_limit, 0), p_parent IS NOT NULL AND NOT coalesce(p_private, false),
          CASE WHEN p_type = 'forum' THEN jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'name', 'Question', 'emoji', '❓'), jsonb_build_object('id', gen_random_uuid(), 'name', 'Discussion', 'emoji', '💬')) ELSE '[]'::jsonb END);
  -- inherit parent overwrites
  IF p_parent IS NOT NULL THEN
    INSERT INTO space_overwrites(channel_id, target_type, target_id, allow, deny)
    SELECT v_id, target_type, target_id, allow, deny FROM space_overwrites WHERE channel_id = p_parent;
  END IF;
  IF coalesce(p_private, false) THEN
    INSERT INTO space_overwrites(channel_id, target_type, target_id, allow, deny) VALUES (v_id, 0, p_space, 0, spc_bit(10))
    ON CONFLICT (channel_id, target_type, target_id) DO UPDATE SET deny = space_overwrites.deny | spc_bit(10), allow = space_overwrites.allow & ~spc_bit(10);
    FOREACH rid IN ARRAY coalesce(p_allow_roles, '{}') LOOP
      INSERT INTO space_overwrites VALUES (v_id, 0, rid, spc_bit(10), 0)
      ON CONFLICT (channel_id, target_type, target_id) DO UPDATE SET allow = space_overwrites.allow | spc_bit(10), deny = space_overwrites.deny & ~spc_bit(10);
    END LOOP;
    INSERT INTO space_overwrites VALUES (v_id, 1, me, spc_bit(10), 0) ON CONFLICT DO NOTHING;
  END IF;
  PERFORM spc_audit(p_space, 'CHANNEL_CREATE', 'created ' || p_type || ' channel ' || v_name, v_id);
  PERFORM spc_emit_channel(v_id);
  RETURN spc_channel_json(v_id);
END $$;

CREATE OR REPLACE FUNCTION space_update_channel(p_channel uuid, p_patch jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  PERFORM spc_require(FOUND, 'Channel not found.');
  IF c.type LIKE '%thread' THEN
    PERFORM spc_require(c.owner_id = auth.uid() AND NOT (p_patch ? 'locked') OR spc_can(p_channel, 34), 'You need the Manage Threads permission.');
  ELSE
    PERFORM spc_require(spc_can(p_channel, 4), 'You need the Manage Channels permission.');
  END IF;
  UPDATE space_channels SET
    name = coalesce(nullif(trim(p_patch->>'name'), ''), name),
    topic = CASE WHEN p_patch ? 'topic' THEN p_patch->>'topic' ELSE topic END,
    nsfw = coalesce((p_patch->>'nsfw')::boolean, nsfw),
    slowmode_sec = coalesce((p_patch->>'slowmodeSec')::int, slowmode_sec),
    user_limit = coalesce((p_patch->>'userLimit')::int, user_limit),
    bitrate = coalesce((p_patch->>'bitrate')::int, bitrate),
    require_tag = coalesce((p_patch->>'requireTag')::boolean, require_tag),
    archived = coalesce((p_patch->>'archived')::boolean, archived),
    locked = coalesce((p_patch->>'locked')::boolean, locked)
  WHERE id = p_channel;
  PERFORM spc_audit(c.space_id, 'CHANNEL_UPDATE', 'updated #' || c.name, p_channel);
  PERFORM spc_emit_channel(p_channel);
END $$;

CREATE OR REPLACE FUNCTION space_delete_channel(p_channel uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  child uuid;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  PERFORM spc_require(FOUND, 'Channel not found.');
  PERFORM spc_require(spc_can(p_channel, CASE WHEN c.type LIKE '%thread' THEN 34 ELSE 4 END), 'You need the Manage Channels permission.');
  DELETE FROM space_channels WHERE parent_id = p_channel AND type LIKE '%thread';
  DELETE FROM space_channels WHERE id = p_channel;
  PERFORM spc_audit(c.space_id, 'CHANNEL_DELETE', 'deleted #' || c.name, p_channel);
  PERFORM spc_emit('space:' || c.space_id, jsonb_build_object('type', 'channel.remove', 'spaceId', c.space_id, 'channelId', p_channel));
  FOR child IN SELECT id FROM space_channels WHERE space_id = c.space_id AND parent_id IS NULL AND type <> 'category' LOOP
    PERFORM spc_emit_channel(child);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION space_reorder_channels(p_space uuid, p_order jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o jsonb;
  v_old uuid;
BEGIN
  PERFORM spc_require(spc_can_space(p_space, 4), 'You need the Manage Channels permission.');
  FOR o IN SELECT * FROM jsonb_array_elements(p_order) LOOP
    SELECT parent_id INTO v_old FROM space_channels WHERE id = (o->>'id')::uuid AND space_id = p_space;
    UPDATE space_channels SET parent_id = spc_try_uuid(o->>'parentId'), position = (o->>'position')::int
    WHERE id = (o->>'id')::uuid AND space_id = p_space;
    IF v_old IS DISTINCT FROM spc_try_uuid(o->>'parentId') AND spc_try_uuid(o->>'parentId') IS NOT NULL
       AND (SELECT synced FROM space_channels WHERE id = (o->>'id')::uuid) THEN
      DELETE FROM space_overwrites WHERE channel_id = (o->>'id')::uuid;
      INSERT INTO space_overwrites SELECT (o->>'id')::uuid, target_type, target_id, allow, deny FROM space_overwrites WHERE channel_id = spc_try_uuid(o->>'parentId');
    END IF;
    PERFORM spc_emit_channel((o->>'id')::uuid);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION space_set_overwrite(p_channel uuid, p_type smallint, p_target uuid, p_allow text, p_deny text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  v_allow bigint := p_allow::bigint;
  v_deny bigint := p_deny::bigint & ~p_allow::bigint;
  v_old record;
  v_changed bigint;
  mine bigint;
  child uuid;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  PERFORM spc_require(FOUND, 'Channel not found.');
  PERFORM spc_require(spc_can(p_channel, 28), 'You need the Manage Permissions permission.');
  SELECT allow, deny INTO v_old FROM space_overwrites WHERE channel_id = p_channel AND target_type = p_type AND target_id = p_target;
  v_changed := (coalesce(v_old.allow, 0) # v_allow) | (coalesce(v_old.deny, 0) # v_deny);
  mine := spc_space_permissions(c.space_id, auth.uid());
  PERFORM spc_require(v_changed & ~mine = 0, 'You can''t allow or deny permissions you don''t have yourself.');
  IF v_allow = 0 AND v_deny = 0 THEN
    DELETE FROM space_overwrites WHERE channel_id = p_channel AND target_type = p_type AND target_id = p_target;
  ELSE
    INSERT INTO space_overwrites VALUES (p_channel, p_type, p_target, v_allow, v_deny)
    ON CONFLICT (channel_id, target_type, target_id) DO UPDATE SET allow = excluded.allow, deny = excluded.deny;
  END IF;
  IF c.type = 'category' THEN
    FOR child IN SELECT id FROM space_channels WHERE parent_id = p_channel AND synced LOOP
      DELETE FROM space_overwrites WHERE channel_id = child;
      INSERT INTO space_overwrites SELECT child, target_type, target_id, allow, deny FROM space_overwrites WHERE channel_id = p_channel;
      PERFORM spc_emit_channel(child);
    END LOOP;
  ELSE
    UPDATE space_channels SET synced = false WHERE id = p_channel;
  END IF;
  PERFORM spc_audit(c.space_id, 'OVERWRITE_UPDATE', 'changed permissions on #' || c.name, p_channel);
  PERFORM spc_emit_channel(p_channel);
  -- Visibility may have changed for some members: tell the Space to refresh.
  PERFORM spc_emit('space:' || c.space_id, jsonb_build_object('type', 'refresh', 'spaceId', c.space_id));
END $$;

CREATE OR REPLACE FUNCTION space_sync_channel(p_channel uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  PERFORM spc_require(spc_can(p_channel, 28), 'You need the Manage Permissions permission.');
  PERFORM spc_require(c.parent_id IS NOT NULL, 'This channel is not in a category.');
  DELETE FROM space_overwrites WHERE channel_id = p_channel;
  INSERT INTO space_overwrites SELECT p_channel, target_type, target_id, allow, deny FROM space_overwrites WHERE channel_id = c.parent_id;
  UPDATE space_channels SET synced = true WHERE id = p_channel;
  PERFORM spc_emit_channel(p_channel);
END $$;

-- ── roles ───────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION spc_emit_roles(p_space uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r uuid;
BEGIN
  FOR r IN SELECT id FROM space_roles WHERE space_id = p_space LOOP
    PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'role.upsert', 'role', spc_role_json(r)));
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION space_create_role(p_space uuid, p_patch jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  v_id uuid := gen_random_uuid();
  v_top int := spc_highest_position(p_space, me);
  v_pos int;
  v_perms bigint := coalesce((p_patch->>'permissions')::bigint, 0);
BEGIN
  PERFORM spc_require(spc_can_space(p_space, 28), 'You need the Manage Roles permission.');
  PERFORM spc_require((SELECT count(*) FROM space_roles WHERE space_id = p_space) < 250, 'Role limit reached (250).');
  IF v_perms & ~spc_space_permissions(p_space, me) <> 0 THEN v_perms := 0; END IF;
  IF v_top = 2147483647 THEN
    SELECT coalesce(max(position), 0) + 1 INTO v_pos FROM space_roles WHERE space_id = p_space;
  ELSE
    v_pos := greatest(1, v_top);
    UPDATE space_roles SET position = position + 1 WHERE space_id = p_space AND position >= v_pos AND id <> p_space;
  END IF;
  INSERT INTO space_roles(id, space_id, name, color, icon, position, permissions, hoist, mentionable)
  VALUES (v_id, p_space, coalesce(nullif(trim(p_patch->>'name'), ''), 'new role'), coalesce((p_patch->>'color')::int, 0), p_patch->>'icon', v_pos, v_perms,
          coalesce((p_patch->>'hoist')::boolean, false), coalesce((p_patch->>'mentionable')::boolean, false));
  PERFORM spc_audit(p_space, 'ROLE_CREATE', 'created role ' || coalesce(p_patch->>'name', 'new role'), v_id);
  PERFORM spc_emit_roles(p_space);
  RETURN spc_role_json(v_id);
END $$;

CREATE OR REPLACE FUNCTION space_update_role(p_role uuid, p_patch jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  r record;
  v_new bigint;
BEGIN
  SELECT * INTO r FROM space_roles WHERE id = p_role;
  PERFORM spc_require(FOUND, 'Role not found.');
  PERFORM spc_require(spc_can_space(r.space_id, 28), 'You need the Manage Roles permission.');
  IF r.id <> r.space_id THEN
    PERFORM spc_require(r.position < spc_highest_position(r.space_id, me), 'You can only edit roles below your highest role.');
  END IF;
  v_new := coalesce((p_patch->>'permissions')::bigint, r.permissions) & spc_all_perms();
  PERFORM spc_require((v_new # r.permissions) & ~spc_space_permissions(r.space_id, me) = 0, 'You can''t change permissions you don''t have yourself.');
  UPDATE space_roles SET
    name = CASE WHEN id = space_id THEN name ELSE coalesce(nullif(trim(p_patch->>'name'), ''), name) END,
    color = CASE WHEN id = space_id THEN 0 ELSE coalesce((p_patch->>'color')::int, color) END,
    icon = CASE WHEN p_patch ? 'icon' THEN p_patch->>'icon' ELSE icon END,
    permissions = v_new,
    hoist = CASE WHEN id = space_id THEN false ELSE coalesce((p_patch->>'hoist')::boolean, hoist) END,
    mentionable = coalesce((p_patch->>'mentionable')::boolean, mentionable),
    self_assignable = coalesce((p_patch->>'selfAssignable')::boolean, self_assignable)
  WHERE id = p_role;
  PERFORM spc_audit(r.space_id, 'ROLE_UPDATE', 'updated role ' || r.name, p_role);
  PERFORM spc_emit('space:' || r.space_id, jsonb_build_object('type', 'role.upsert', 'role', spc_role_json(p_role)));
  PERFORM spc_emit('space:' || r.space_id, jsonb_build_object('type', 'refresh', 'spaceId', r.space_id));
END $$;

CREATE OR REPLACE FUNCTION space_delete_role(p_role uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM space_roles WHERE id = p_role;
  PERFORM spc_require(FOUND AND r.id <> r.space_id, '@everyone can''t be deleted.');
  PERFORM spc_require(spc_can_space(r.space_id, 28) AND r.position < spc_highest_position(r.space_id, auth.uid()), 'You can only delete roles below your highest role.');
  DELETE FROM space_overwrites WHERE target_type = 0 AND target_id = p_role;
  DELETE FROM space_roles WHERE id = p_role;
  UPDATE space_roles SET position = position - 1 WHERE space_id = r.space_id AND position > r.position;
  PERFORM spc_audit(r.space_id, 'ROLE_DELETE', 'deleted role ' || r.name, p_role);
  PERFORM spc_emit('space:' || r.space_id, jsonb_build_object('type', 'role.remove', 'spaceId', r.space_id, 'roleId', p_role));
  PERFORM spc_emit('space:' || r.space_id, jsonb_build_object('type', 'refresh', 'spaceId', r.space_id));
END $$;

-- p_ids: highest → lowest, excluding @everyone
CREATE OR REPLACE FUNCTION space_reorder_roles(p_space uuid, p_ids uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n int := coalesce(array_length(p_ids, 1), 0);
  i int;
  v_top int := spc_highest_position(p_space, auth.uid());
  r record;
BEGIN
  PERFORM spc_require(spc_can_space(p_space, 28), 'You need the Manage Roles permission.');
  IF n = 0 THEN RETURN; END IF;
  FOR i IN 1..n LOOP
    SELECT * INTO r FROM space_roles WHERE id = p_ids[i] AND space_id = p_space;
    CONTINUE WHEN NOT FOUND OR r.position = n - i + 1;
    PERFORM spc_require(r.position < v_top AND (n - i + 1) < v_top, 'You can''t move roles at or above your highest role.');
  END LOOP;
  FOR i IN 1..n LOOP
    UPDATE space_roles SET position = n - i + 1 WHERE id = p_ids[i] AND space_id = p_space;
  END LOOP;
  PERFORM spc_audit(p_space, 'ROLE_UPDATE', 'reordered roles');
  PERFORM spc_emit_roles(p_space);
END $$;

CREATE OR REPLACE FUNCTION space_set_member_roles(p_space uuid, p_user uuid, p_roles uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  v_top int := spc_highest_position(p_space, me);
  can_manage boolean := spc_can_space(p_space, 28);
  r record;
BEGIN
  PERFORM spc_require(spc_is_member(p_space, p_user), 'Member not found.');
  FOR r IN
    SELECT sr.* FROM space_roles sr WHERE sr.space_id = p_space AND sr.id <> p_space AND (
      (sr.id = ANY(p_roles) AND NOT EXISTS (SELECT 1 FROM space_member_roles WHERE space_id = p_space AND user_id = p_user AND role_id = sr.id))
      OR (NOT sr.id = ANY(p_roles) AND EXISTS (SELECT 1 FROM space_member_roles WHERE space_id = p_space AND user_id = p_user AND role_id = sr.id)))
  LOOP
    PERFORM spc_require((can_manage AND r.position < v_top) OR (p_user = me AND r.self_assignable), 'You can''t assign or remove ' || r.name || '.');
  END LOOP;
  DELETE FROM space_member_roles WHERE space_id = p_space AND user_id = p_user;
  INSERT INTO space_member_roles SELECT p_space, p_user, x FROM unnest(p_roles) x
  WHERE EXISTS (SELECT 1 FROM space_roles WHERE id = x AND space_id = p_space AND id <> p_space);
  PERFORM spc_audit(p_space, 'MEMBER_ROLE_UPDATE', 'updated roles for ' || coalesce((SELECT display_name FROM profiles WHERE id = p_user), 'member'), p_user);
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'member.upsert', 'member', spc_member_json(p_space, p_user)));
  PERFORM spc_emit('spuser:' || p_user, jsonb_build_object('type', 'refresh', 'spaceId', p_space));
END $$;

CREATE OR REPLACE FUNCTION space_set_nickname(p_space uuid, p_user uuid, p_nick text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF p_user = me THEN
    PERFORM spc_require(spc_can_space(p_space, 26), 'You need the Change Nickname permission.');
  ELSE
    PERFORM spc_require(spc_can_space(p_space, 27) AND spc_highest_position(p_space, p_user) < spc_highest_position(p_space, me)
                         AND (SELECT owner_id FROM spaces WHERE id = p_space) <> p_user, 'You can''t change this member''s nickname.');
  END IF;
  UPDATE space_members SET nickname = nullif(trim(p_nick), '') WHERE space_id = p_space AND user_id = p_user;
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'member.upsert', 'member', spc_member_json(p_space, p_user)));
END $$;

-- ── messages ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION spc_guardian_check(p_space uuid, p_channel_name text, p_content text, p_mentions int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  g record;
  hit boolean;
  me uuid := auth.uid();
BEGIN
  IF p_content IS NULL OR spc_can_space(p_space, 3) THEN RETURN; END IF;
  FOR g IN SELECT * FROM space_guardian_rules WHERE space_id = p_space AND enabled LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM space_member_roles WHERE space_id = p_space AND user_id = me AND role_id = ANY(g.exempt_role_ids));
    hit := CASE g.kind
      WHEN 'keyword' THEN EXISTS (SELECT 1 FROM unnest(g.keywords) k WHERE k <> '' AND position(lower(k) IN lower(p_content)) > 0)
      WHEN 'invites' THEN p_content ~* '(vero\.app/s/|discord\.gg/)'
      WHEN 'links' THEN p_content ~* 'https?://'
      WHEN 'mention_spam' THEN p_mentions > g.mention_limit
      ELSE false END;
    IF hit THEN
      PERFORM spc_audit(p_space, 'GUARDIAN_BLOCK', 'Guardian blocked a message in #' || p_channel_name || ' (rule: ' || g.name || ')');
      RAISE EXCEPTION '🛡️ Blocked by Guardian: “%”.', g.name USING ERRCODE = '42501';
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION space_send_message(
  p_channel uuid, p_content text, p_ciphertext text, p_key_version int, p_reply_to uuid, p_attachments jsonb,
  p_mentions uuid[], p_mention_roles uuid[], p_mention_everyone boolean, p_nonce text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  c record;
  s record;
  perms bigint;
  v_id uuid := gen_random_uuid();
  v_last timestamptz;
  v_roles uuid[];
  ev jsonb;
  bump jsonb;
  m uuid;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  PERFORM spc_require(FOUND, 'Channel not found.');
  SELECT * INTO s FROM spaces WHERE id = c.space_id;
  perms := spc_channel_permissions(p_channel, me);
  PERFORM spc_require((SELECT timed_out_until FROM space_members WHERE space_id = c.space_id AND user_id = me) IS NULL
                       OR (SELECT timed_out_until FROM space_members WHERE space_id = c.space_id AND user_id = me) < now(), 'You are timed out and can’t send messages right now.');
  IF c.type LIKE '%thread' THEN
    PERFORM spc_require(perms & spc_bit(38) <> 0, 'You can’t send messages in threads here.');
    PERFORM spc_require(NOT c.locked OR perms & spc_bit(34) <> 0, 'This thread is locked.');
  ELSE
    PERFORM spc_require(perms & spc_bit(11) <> 0, 'You do not have permission to send messages in this channel.');
  END IF;
  IF s.mode = 'private' THEN
    PERFORM spc_require(p_ciphertext IS NOT NULL AND p_content IS NULL, 'Private Spaces only accept encrypted messages.');
  ELSE
    PERFORM spc_require(p_ciphertext IS NULL AND (char_length(trim(coalesce(p_content, ''))) > 0 OR jsonb_array_length(coalesce(p_attachments, '[]')) > 0), 'Message is empty.');
    PERFORM spc_guardian_check(c.space_id, c.name, p_content, coalesce(array_length(p_mentions, 1), 0));
  END IF;
  IF c.slowmode_sec > 0 AND perms & (spc_bit(44) | spc_bit(13)) = 0 THEN
    SELECT last_at INTO v_last FROM space_slowmode WHERE channel_id = p_channel AND user_id = me;
    PERFORM spc_require(v_last IS NULL OR v_last < now() - make_interval(secs => c.slowmode_sec),
                         'Slowmode is on. Wait ' || ceil(extract(epoch FROM (v_last + make_interval(secs => c.slowmode_sec) - now())))::int || 's.');
    INSERT INTO space_slowmode VALUES (p_channel, me, now()) ON CONFLICT (channel_id, user_id) DO UPDATE SET last_at = now();
  END IF;
  -- mention validation
  SELECT array_agg(x) INTO v_roles FROM unnest(coalesce(p_mention_roles, '{}')) x
  WHERE EXISTS (SELECT 1 FROM space_roles WHERE id = x AND space_id = c.space_id AND (mentionable OR perms & spc_bit(17) <> 0));

  INSERT INTO space_messages(id, channel_id, space_id, author_id, kind, content, ciphertext, key_version, reply_to_id,
                               mentions, mention_roles, mention_everyone, attachments, nonce)
  VALUES (v_id, p_channel, c.space_id, me, CASE WHEN p_reply_to IS NULL THEN 'default' ELSE 'reply' END,
          CASE WHEN s.mode = 'community' THEN trim(p_content) END, p_ciphertext, p_key_version, p_reply_to,
          coalesce(p_mentions, '{}'), coalesce(v_roles, '{}'), coalesce(p_mention_everyone, false) AND perms & spc_bit(17) <> 0,
          CASE WHEN perms & spc_bit(15) <> 0 THEN coalesce(p_attachments, '[]') ELSE '[]' END, p_nonce);
  UPDATE space_channels SET last_message_id = v_id, last_activity_at = now(),
    message_count = message_count + CASE WHEN type LIKE '%thread' THEN 1 ELSE 0 END
  WHERE id = p_channel;
  INSERT INTO space_read_states(user_id, channel_id, last_read_message_id, mention_count) VALUES (me, p_channel, v_id, 0)
  ON CONFLICT (user_id, channel_id) DO UPDATE SET last_read_message_id = v_id, mention_count = 0;
  -- mention counters
  FOREACH m IN ARRAY coalesce(p_mentions, '{}') LOOP
    CONTINUE WHEN m = me OR NOT spc_is_member(c.space_id, m);
    INSERT INTO space_read_states(user_id, channel_id, mention_count) VALUES (m, p_channel, 1)
    ON CONFLICT (user_id, channel_id) DO UPDATE SET mention_count = space_read_states.mention_count + 1;
  END LOOP;

  ev := jsonb_build_object('type', 'message.upsert', 'message', spc_message_json(v_id));
  PERFORM spc_emit('spch:' || p_channel, ev);
  -- lightweight unread bump for everyone else (ids only, no names/content)
  bump := jsonb_build_object('type', 'channel.bump', 'spaceId', c.space_id, 'channelId', p_channel, 'lastMessageId', v_id,
                             'authorId', me, 'mentions', to_jsonb(coalesce(p_mentions, '{}')), 'mentionEveryone', coalesce(p_mention_everyone, false));
  PERFORM spc_emit('space:' || c.space_id, bump);
  RETURN spc_message_json(v_id);
END $$;

CREATE OR REPLACE FUNCTION space_edit_message(p_message uuid, p_content text, p_ciphertext text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m record; c record;
BEGIN
  SELECT * INTO m FROM space_messages WHERE id = p_message;
  PERFORM spc_require(FOUND AND m.author_id = auth.uid(), 'You can only edit your own messages.');
  SELECT * INTO c FROM space_channels WHERE id = m.channel_id;
  IF m.ciphertext IS NULL THEN PERFORM spc_guardian_check(m.space_id, c.name, p_content, 0); END IF;
  UPDATE space_messages SET
    content = CASE WHEN ciphertext IS NULL THEN trim(p_content) ELSE NULL END,
    ciphertext = CASE WHEN ciphertext IS NULL THEN NULL ELSE p_ciphertext END,
    edited_at = now()
  WHERE id = p_message;
  PERFORM spc_emit('spch:' || m.channel_id, jsonb_build_object('type', 'message.upsert', 'message', spc_message_json(p_message)));
END $$;

CREATE OR REPLACE FUNCTION space_delete_message(p_message uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m record;
BEGIN
  SELECT * INTO m FROM space_messages WHERE id = p_message;
  PERFORM spc_require(FOUND, 'Message not found.');
  IF m.author_id <> auth.uid() THEN
    PERFORM spc_require(spc_can(m.channel_id, 13), 'You need the Manage Messages permission.');
    PERFORM spc_audit(m.space_id, 'MESSAGE_DELETE', 'deleted a message', m.author_id);
  END IF;
  DELETE FROM space_messages WHERE id = p_message;
  PERFORM spc_emit('spch:' || m.channel_id, jsonb_build_object('type', 'message.remove', 'channelId', m.channel_id, 'messageId', p_message));
END $$;

CREATE OR REPLACE FUNCTION space_toggle_reaction(p_message uuid, p_emoji text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m record;
BEGIN
  SELECT * INTO m FROM space_messages WHERE id = p_message;
  PERFORM spc_require(FOUND AND spc_can(m.channel_id, 10), 'Message not found.');
  IF EXISTS (SELECT 1 FROM space_message_reactions WHERE message_id = p_message AND user_id = auth.uid() AND emoji = p_emoji) THEN
    DELETE FROM space_message_reactions WHERE message_id = p_message AND user_id = auth.uid() AND emoji = p_emoji;
  ELSE
    PERFORM spc_require(spc_can(m.channel_id, 6) OR EXISTS (SELECT 1 FROM space_message_reactions WHERE message_id = p_message AND emoji = p_emoji), 'You need the Add Reactions permission.');
    PERFORM spc_require((SELECT count(DISTINCT emoji) FROM space_message_reactions WHERE message_id = p_message) < 20, 'Too many reactions.');
    INSERT INTO space_message_reactions(message_id, user_id, emoji) VALUES (p_message, auth.uid(), p_emoji);
  END IF;
  PERFORM spc_emit('spch:' || m.channel_id, jsonb_build_object('type', 'message.upsert', 'message', spc_message_json(p_message)));
END $$;

CREATE OR REPLACE FUNCTION space_set_pinned(p_message uuid, p_pinned boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m record;
BEGIN
  SELECT * INTO m FROM space_messages WHERE id = p_message;
  PERFORM spc_require(FOUND AND (spc_can(m.channel_id, 43) OR spc_can(m.channel_id, 13)), 'You need the Pin Messages permission.');
  IF p_pinned THEN
    PERFORM spc_require((SELECT count(*) FROM space_messages WHERE channel_id = m.channel_id AND pinned) < 250, 'Pin limit reached (250).');
  END IF;
  UPDATE space_messages SET pinned = p_pinned WHERE id = p_message;
  PERFORM spc_audit(m.space_id, 'MESSAGE_PIN', CASE WHEN p_pinned THEN 'pinned' ELSE 'unpinned' END || ' a message', p_message);
  PERFORM spc_emit('spch:' || m.channel_id, jsonb_build_object('type', 'message.upsert', 'message', spc_message_json(p_message)));
END $$;

CREATE OR REPLACE FUNCTION space_create_thread(p_parent uuid, p_name text, p_from uuid, p_private boolean, p_tags uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  c record;
  perms bigint;
  v_id uuid := gen_random_uuid();
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_parent;
  PERFORM spc_require(FOUND AND c.type IN ('text','announcement','forum'), 'Threads can only be created in text channels and forums.');
  perms := spc_channel_permissions(p_parent, me);
  IF c.type = 'forum' THEN
    PERFORM spc_require(perms & spc_bit(11) <> 0, 'You can’t create posts in this forum.');
    PERFORM spc_require(NOT c.require_tag OR coalesce(array_length(p_tags, 1), 0) > 0, 'This forum requires at least one tag.');
  ELSE
    PERFORM spc_require(perms & spc_bit(CASE WHEN p_private THEN 36 ELSE 35 END) <> 0, 'You can’t create threads here.');
  END IF;
  PERFORM spc_require(char_length(trim(p_name)) > 0, 'Give it a title.');
  INSERT INTO space_channels(id, space_id, type, parent_id, name, owner_id, applied_tags, starter_message_id)
  VALUES (v_id, c.space_id, CASE WHEN p_private AND c.type <> 'forum' THEN 'private_thread' ELSE 'public_thread' END, p_parent,
          left(trim(p_name), 100), me, coalesce(p_tags, '{}'), p_from);
  INSERT INTO space_thread_members VALUES (v_id, me);
  IF p_from IS NOT NULL THEN
    UPDATE space_messages SET thread_id = v_id WHERE id = p_from AND channel_id = p_parent;
    PERFORM spc_emit('spch:' || p_parent, jsonb_build_object('type', 'message.upsert', 'message', spc_message_json(p_from)));
  END IF;
  PERFORM spc_audit(c.space_id, 'THREAD_CREATE', 'created thread ' || trim(p_name) || ' in #' || c.name, v_id);
  PERFORM spc_emit_channel(v_id);
  RETURN spc_channel_json(v_id);
END $$;

CREATE OR REPLACE FUNCTION space_search_messages(p_space uuid, p_query text, p_from text) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT spc_message_json(m.id)
  FROM space_messages m
  LEFT JOIN profiles p ON p.id = m.author_id
  WHERE m.space_id = p_space AND m.content IS NOT NULL
    AND (coalesce(p_query, '') = '' OR m.content ILIKE '%' || p_query || '%')
    AND (p_from IS NULL OR p.username ILIKE p_from || '%' OR p.display_name ILIKE p_from || '%')
    AND spc_channel_permissions(m.channel_id, auth.uid()) & spc_bit(10) <> 0
  ORDER BY m.created_at DESC LIMIT 50
$$;

-- ── read state & notifications ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION space_ack_channel(p_channel uuid, p_message uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO space_read_states(user_id, channel_id, last_read_message_id, mention_count)
  SELECT auth.uid(), p_channel, p_message, 0 WHERE spc_can(p_channel, 10)
  ON CONFLICT (user_id, channel_id) DO UPDATE SET last_read_message_id = excluded.last_read_message_id, mention_count = 0
$$;

CREATE OR REPLACE FUNCTION space_set_notification(p_space uuid, p_channel uuid, p_level text, p_muted_until timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require(spc_is_member(p_space, auth.uid()), 'Not a member.');
  DELETE FROM space_notification_settings WHERE user_id = auth.uid() AND space_id = p_space AND channel_id IS NOT DISTINCT FROM p_channel;
  INSERT INTO space_notification_settings(user_id, space_id, channel_id, level, muted_until) VALUES (auth.uid(), p_space, p_channel, p_level, p_muted_until);
END $$;

-- ── invites & membership ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION space_create_invite(p_space uuid, p_channel uuid, p_max_uses int, p_max_age int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code text;
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  i int;
BEGIN
  PERFORM spc_require(spc_can_space(p_space, 0), 'You need the Create Invite permission.');
  PERFORM spc_require((SELECT count(*) FROM space_invites WHERE inviter_id = auth.uid() AND created_at > now() - interval '1 day') < 100, 'Invite limit reached for today.');
  LOOP
    v_code := '';
    FOR i IN 1..8 LOOP v_code := v_code || substr(alphabet, 1 + (get_byte(decode(replace(gen_random_uuid()::text, '-', ''), 'hex'), i) % length(alphabet)), 1); END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM space_invites WHERE code = v_code);
  END LOOP;
  INSERT INTO space_invites(code, space_id, channel_id, inviter_id, max_uses, max_age_sec)
  VALUES (v_code, p_space, p_channel, auth.uid(), greatest(0, p_max_uses), greatest(0, p_max_age));
  PERFORM spc_audit(p_space, 'INVITE_CREATE', 'created invite ' || v_code);
  RETURN (SELECT jsonb_build_object('code', code, 'spaceId', space_id, 'channelId', channel_id, 'inviterId', inviter_id, 'maxUses', max_uses, 'uses', uses, 'maxAgeSec', max_age_sec, 'createdAt', created_at) FROM space_invites WHERE code = v_code);
END $$;

CREATE OR REPLACE FUNCTION space_revoke_invite(p_code text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i record;
BEGIN
  SELECT * INTO i FROM space_invites WHERE code = p_code;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM spc_require(i.inviter_id = auth.uid() OR spc_can_space(i.space_id, 5), 'You need the Manage Space permission.');
  DELETE FROM space_invites WHERE code = p_code;
  PERFORM spc_audit(i.space_id, 'INVITE_DELETE', 'revoked invite ' || p_code);
END $$;

CREATE OR REPLACE FUNCTION spc_invite_valid(i space_invites) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT (i.max_uses = 0 OR i.uses < i.max_uses) AND (i.max_age_sec = 0 OR i.created_at + make_interval(secs => i.max_age_sec) > now())
$$;

CREATE OR REPLACE FUNCTION space_preview_invite(p_code text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE i space_invites; s record;
BEGIN
  SELECT * INTO i FROM space_invites WHERE code = p_code;
  IF NOT FOUND OR NOT spc_invite_valid(i) THEN RETURN NULL; END IF;
  SELECT * INTO s FROM spaces WHERE id = i.space_id;
  RETURN jsonb_build_object('code', i.code,
    'space', jsonb_build_object('id', s.id, 'name', s.name, 'iconUrl', s.icon_url, 'accent', s.accent, 'mode', s.mode, 'description', s.description),
    'memberCount', s.member_count,
    'onlineCount', (SELECT count(*) FROM space_voice_states WHERE space_id = s.id),
    'alreadyMember', spc_is_member(s.id, auth.uid()));
END $$;

CREATE OR REPLACE FUNCTION spc_join(p_space uuid, p_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  s record;
  v_msg uuid := gen_random_uuid();
BEGIN
  PERFORM spc_require(NOT EXISTS (SELECT 1 FROM space_bans WHERE space_id = p_space AND user_id = me), 'You are banned from this Space.');
  SELECT * INTO s FROM spaces WHERE id = p_space;
  IF NOT spc_is_member(p_space, me) THEN
    PERFORM spc_require(s.member_count < CASE WHEN s.mode = 'private' THEN 1000 ELSE 250000 END, 'This Space is full.');
    INSERT INTO space_members(space_id, user_id, invite_code) VALUES (p_space, me, p_code);
    UPDATE spaces SET member_count = member_count + 1 WHERE id = p_space;
    IF s.system_channel_id IS NOT NULL THEN
      INSERT INTO space_messages(id, channel_id, space_id, author_id, kind, content, ciphertext)
      VALUES (v_msg, s.system_channel_id, p_space, me, 'join', CASE WHEN s.mode = 'community' THEN '' END, CASE WHEN s.mode = 'private' THEN '' END);
      PERFORM spc_emit('spch:' || s.system_channel_id, jsonb_build_object('type', 'message.upsert', 'message', spc_message_json(v_msg)));
    END IF;
    PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'member.upsert', 'member', spc_member_json(p_space, me), 'user', spc_user_json(me)));
  END IF;
  RETURN spc_space_json(p_space);
END $$;

CREATE OR REPLACE FUNCTION space_accept_invite(p_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i space_invites;
BEGIN
  SELECT * INTO i FROM space_invites WHERE code = p_code FOR UPDATE;
  PERFORM spc_require(FOUND AND spc_invite_valid(i), 'This invite is invalid or has expired.');
  IF NOT spc_is_member(i.space_id, auth.uid()) THEN
    UPDATE space_invites SET uses = uses + 1 WHERE code = p_code;
  END IF;
  RETURN spc_join(i.space_id, p_code);
END $$;

CREATE OR REPLACE FUNCTION space_list_discoverable(p_query text) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', id, 'name', name, 'iconUrl', icon_url, 'accent', accent, 'mode', mode, 'description', description,
                            'memberCount', member_count, 'onlineCount', (SELECT count(*) FROM space_voice_states v WHERE v.space_id = spaces.id))
  FROM spaces WHERE is_discoverable AND mode = 'community'
    AND (coalesce(p_query, '') = '' OR name ILIKE '%' || p_query || '%' OR description ILIKE '%' || p_query || '%')
  ORDER BY member_count DESC LIMIT 60
$$;

CREATE OR REPLACE FUNCTION space_join_discoverable(p_space uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require((SELECT is_discoverable FROM spaces WHERE id = p_space), 'This Space is invite-only.');
  RETURN spc_join(p_space, NULL);
END $$;

-- ── moderation ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION spc_can_moderate(p_space uuid, p_target uuid, p_bit int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_target <> auth.uid()
     AND (SELECT owner_id FROM spaces WHERE id = p_space) <> p_target
     AND spc_can_space(p_space, p_bit)
     AND spc_highest_position(p_space, p_target) < spc_highest_position(p_space, auth.uid())
$$;

CREATE OR REPLACE FUNCTION space_kick_member(p_space uuid, p_user uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require(spc_can_moderate(p_space, p_user, 1), 'You can''t kick this member.');
  PERFORM spc_audit(p_space, 'MEMBER_KICK', 'kicked ' || coalesce((SELECT display_name FROM profiles WHERE id = p_user), 'member'), p_user, p_reason);
  PERFORM spc_remove_member(p_space, p_user);
END $$;

CREATE OR REPLACE FUNCTION space_ban_member(p_space uuid, p_user uuid, p_reason text, p_purge_seconds int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require(spc_can_moderate(p_space, p_user, 2), 'You can''t ban this member.');
  INSERT INTO space_bans(space_id, user_id, reason, banned_by) VALUES (p_space, p_user, p_reason, auth.uid())
  ON CONFLICT (space_id, user_id) DO UPDATE SET reason = excluded.reason;
  IF coalesce(p_purge_seconds, 0) > 0 THEN
    DELETE FROM space_messages WHERE space_id = p_space AND author_id = p_user AND created_at > now() - make_interval(secs => least(p_purge_seconds, 604800));
  END IF;
  PERFORM spc_audit(p_space, 'MEMBER_BAN_ADD', 'banned ' || coalesce((SELECT display_name FROM profiles WHERE id = p_user), 'member'), p_user, p_reason);
  IF spc_is_member(p_space, p_user) THEN PERFORM spc_remove_member(p_space, p_user); END IF;
END $$;

CREATE OR REPLACE FUNCTION space_unban_member(p_space uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require(spc_can_space(p_space, 2), 'You need the Ban Members permission.');
  DELETE FROM space_bans WHERE space_id = p_space AND user_id = p_user;
  PERFORM spc_audit(p_space, 'MEMBER_BAN_REMOVE', 'unbanned a member', p_user);
END $$;

CREATE OR REPLACE FUNCTION space_timeout_member(p_space uuid, p_user uuid, p_until timestamptz, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require(spc_can_moderate(p_space, p_user, 40), 'You can''t timeout this member.');
  PERFORM spc_require(p_until IS NULL OR p_until <= now() + interval '28 days', 'Timeouts can be at most 28 days.');
  UPDATE space_members SET timed_out_until = p_until WHERE space_id = p_space AND user_id = p_user;
  UPDATE space_voice_states SET server_mute = p_until IS NOT NULL WHERE user_id = p_user AND space_id = p_space;
  PERFORM spc_audit(p_space, 'MEMBER_TIMEOUT', CASE WHEN p_until IS NULL THEN 'removed timeout' ELSE 'timed out a member' END, p_user, p_reason);
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'member.upsert', 'member', spc_member_json(p_space, p_user)));
END $$;

CREATE OR REPLACE FUNCTION space_save_guardian_rule(p_rule jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_space uuid := (p_rule->>'spaceId')::uuid;
BEGIN
  PERFORM spc_require(spc_can_space(v_space, 5), 'You need the Manage Space permission.');
  INSERT INTO space_guardian_rules(id, space_id, name, kind, keywords, mention_limit, enabled, exempt_role_ids)
  VALUES ((p_rule->>'id')::uuid, v_space, p_rule->>'name', p_rule->>'kind',
          ARRAY(SELECT jsonb_array_elements_text(coalesce(p_rule->'keywords', '[]'))), coalesce((p_rule->>'mentionLimit')::int, 5),
          coalesce((p_rule->>'enabled')::boolean, true), ARRAY(SELECT (jsonb_array_elements_text(coalesce(p_rule->'exemptRoleIds', '[]')))::uuid))
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, keywords = excluded.keywords, mention_limit = excluded.mention_limit,
    enabled = excluded.enabled, exempt_role_ids = excluded.exempt_role_ids;
  PERFORM spc_audit(v_space, 'GUARDIAN_RULE_UPDATE', 'saved Guardian rule ' || (p_rule->>'name'));
END $$;

CREATE OR REPLACE FUNCTION space_delete_guardian_rule(p_space uuid, p_rule uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM spc_require(spc_can_space(p_space, 5), 'You need the Manage Space permission.');
  DELETE FROM space_guardian_rules WHERE id = p_rule AND space_id = p_space;
END $$;

-- ── voice & stage ───────────────────────────────────────────────────────────
-- Returns the new voice state plus the LiveKit grants the voice-token function should mint.
CREATE OR REPLACE FUNCTION space_join_voice(p_channel uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  c record;
  perms bigint;
  n int;
  prev uuid;
  is_mod boolean;
  v_suppress boolean := false;
  st record;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  PERFORM spc_require(FOUND AND c.type IN ('voice','stage'), 'Not a voice channel.');
  perms := spc_channel_permissions(p_channel, me);
  PERFORM spc_require(perms & spc_bit(20) <> 0, 'You don’t have permission to connect to this channel.');
  SELECT count(*) INTO n FROM space_voice_states WHERE channel_id = p_channel AND user_id <> me;
  PERFORM spc_require(c.type <> 'voice' OR c.user_limit = 0 OR n < c.user_limit OR perms & spc_bit(24) <> 0, 'This channel is full.');
  is_mod := perms & spc_bit(22) <> 0 AND perms & spc_bit(24) <> 0;
  IF c.type = 'stage' THEN
    SELECT * INTO st FROM space_stage_instances WHERE channel_id = p_channel;
    v_suppress := NOT (is_mod AND (st IS NULL OR st.started_by = me));
  END IF;
  SELECT channel_id INTO prev FROM space_voice_states WHERE user_id = me;
  IF prev IS NOT NULL THEN
    PERFORM spc_emit('space:' || (SELECT space_id FROM space_channels WHERE id = prev), jsonb_build_object('type', 'voice.remove', 'userId', me, 'channelId', prev));
  END IF;
  INSERT INTO space_voice_states(user_id, space_id, channel_id, self_mute, suppress)
  VALUES (me, c.space_id, p_channel, c.type = 'stage' OR perms & spc_bit(21) = 0, v_suppress)
  ON CONFLICT (user_id) DO UPDATE SET space_id = excluded.space_id, channel_id = excluded.channel_id, self_mute = excluded.self_mute,
    self_deaf = false, server_mute = false, server_deaf = false, self_video = false, self_stream = false,
    suppress = excluded.suppress, request_to_speak_at = NULL, joined_at = now();
  PERFORM spc_emit('space:' || c.space_id, jsonb_build_object('type', 'voice.upsert', 'state', spc_voice_json(me)));
  RETURN jsonb_build_object('state', spc_voice_json(me), 'grants', jsonb_build_object(
    'room', 'vc_' || p_channel,
    'canPublish', (c.type = 'voice' AND perms & spc_bit(21) <> 0) OR (c.type = 'stage' AND NOT v_suppress),
    'canPublishVideo', perms & spc_bit(9) <> 0,
    'canSubscribe', true,
    'mode', (SELECT mode FROM spaces WHERE id = c.space_id)));
END $$;

CREATE OR REPLACE FUNCTION space_leave_voice() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v record;
BEGIN
  SELECT * INTO v FROM space_voice_states WHERE user_id = auth.uid();
  IF NOT FOUND THEN RETURN; END IF;
  DELETE FROM space_voice_states WHERE user_id = auth.uid();
  PERFORM spc_emit('space:' || v.space_id, jsonb_build_object('type', 'voice.remove', 'userId', v.user_id, 'channelId', v.channel_id));
END $$;

CREATE OR REPLACE FUNCTION space_update_voice(p_patch jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v record;
  perms bigint;
BEGIN
  SELECT * INTO v FROM space_voice_states WHERE user_id = auth.uid();
  IF NOT FOUND THEN RETURN; END IF;
  perms := spc_channel_permissions(v.channel_id, auth.uid());
  PERFORM spc_require(NOT ((p_patch->>'selfMute')::boolean IS FALSE AND v.server_mute), 'You were muted by a moderator.');
  PERFORM spc_require(NOT (coalesce((p_patch->>'selfVideo')::boolean, false) OR coalesce((p_patch->>'selfStream')::boolean, false)) OR perms & spc_bit(9) <> 0, 'You don’t have the Video permission here.');
  PERFORM spc_require(NOT coalesce((p_patch->>'requestToSpeak')::boolean, false) OR perms & spc_bit(32) <> 0, 'You can’t request to speak here.');
  UPDATE space_voice_states SET
    self_mute = CASE WHEN coalesce((p_patch->>'selfDeaf')::boolean, false) THEN true ELSE coalesce((p_patch->>'selfMute')::boolean, self_mute) END,
    self_deaf = coalesce((p_patch->>'selfDeaf')::boolean, self_deaf),
    self_video = coalesce((p_patch->>'selfVideo')::boolean, self_video),
    self_stream = coalesce((p_patch->>'selfStream')::boolean, self_stream),
    request_to_speak_at = CASE WHEN p_patch ? 'requestToSpeak' THEN CASE WHEN (p_patch->>'requestToSpeak')::boolean THEN now() ELSE NULL END ELSE request_to_speak_at END
  WHERE user_id = auth.uid();
  PERFORM spc_emit('space:' || v.space_id, jsonb_build_object('type', 'voice.upsert', 'state', spc_voice_json(auth.uid())));
END $$;

CREATE OR REPLACE FUNCTION space_moderate_voice(p_space uuid, p_user uuid, p_action jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  v record;
  perms bigint;
  target uuid;
BEGIN
  SELECT * INTO v FROM space_voice_states WHERE user_id = p_user AND space_id = p_space;
  PERFORM spc_require(FOUND, 'That member is not in voice.');
  perms := spc_channel_permissions(v.channel_id, me);
  IF p_user <> me THEN
    PERFORM spc_require(spc_highest_position(p_space, p_user) < spc_highest_position(p_space, me), 'They have an equal or higher role.');
  END IF;
  IF p_action ? 'serverMute' THEN
    PERFORM spc_require(perms & spc_bit(22) <> 0, 'You need Mute Members.');
    UPDATE space_voice_states SET server_mute = (p_action->>'serverMute')::boolean WHERE user_id = p_user;
    PERFORM spc_audit(p_space, 'MEMBER_VOICE_MUTE', CASE WHEN (p_action->>'serverMute')::boolean THEN 'server muted a member' ELSE 'unmuted a member' END, p_user);
  END IF;
  IF p_action ? 'serverDeaf' THEN
    PERFORM spc_require(perms & spc_bit(23) <> 0, 'You need Deafen Members.');
    UPDATE space_voice_states SET server_deaf = (p_action->>'serverDeaf')::boolean WHERE user_id = p_user;
  END IF;
  IF p_action ? 'suppress' THEN
    PERFORM spc_require(perms & spc_bit(22) <> 0 OR (p_user = me AND (p_action->>'suppress')::boolean), 'Only stage moderators can do that.');
    UPDATE space_voice_states SET suppress = (p_action->>'suppress')::boolean, request_to_speak_at = NULL,
      self_mute = CASE WHEN NOT (p_action->>'suppress')::boolean AND p_user <> me THEN false ELSE self_mute END
    WHERE user_id = p_user;
  END IF;
  IF p_action ? 'moveTo' THEN
    PERFORM spc_require(perms & spc_bit(24) <> 0, 'You need Move Members.');
    target := spc_try_uuid(p_action->>'moveTo');
    IF target IS NULL THEN
      DELETE FROM space_voice_states WHERE user_id = p_user;
      PERFORM spc_audit(p_space, 'MEMBER_DISCONNECT', 'disconnected a member from voice', p_user);
      PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'voice.remove', 'userId', p_user, 'channelId', v.channel_id));
      RETURN jsonb_build_object('room', 'vc_' || v.channel_id, 'identityPrefix', p_user, 'action', 'remove');
    END IF;
    PERFORM spc_require(spc_can(target, 20), 'You can’t move people to a channel you can’t join.');
    PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'voice.remove', 'userId', p_user, 'channelId', v.channel_id));
    UPDATE space_voice_states SET channel_id = target WHERE user_id = p_user;
    PERFORM spc_audit(p_space, 'MEMBER_MOVE', 'moved a member', p_user);
  END IF;
  PERFORM spc_emit('space:' || p_space, jsonb_build_object('type', 'voice.upsert', 'state', spc_voice_json(p_user)));
  -- what LiveKit should enforce (consumed by the voice-moderate edge function)
  RETURN jsonb_build_object('room', 'vc_' || v.channel_id, 'identityPrefix', p_user,
    'canPublish', NOT (SELECT server_mute OR suppress FROM space_voice_states WHERE user_id = p_user));
END $$;

CREATE OR REPLACE FUNCTION space_start_stage(p_channel uuid, p_topic text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel AND type = 'stage';
  PERFORM spc_require(FOUND, 'Not a stage channel.');
  PERFORM spc_require(spc_can(p_channel, 22) AND spc_can(p_channel, 24), 'Only stage moderators can start a stage.');
  INSERT INTO space_stage_instances(channel_id, topic, started_by) VALUES (p_channel, trim(p_topic), auth.uid())
  ON CONFLICT (channel_id) DO UPDATE SET topic = excluded.topic, started_by = excluded.started_by, started_at = now();
  UPDATE space_voice_states SET suppress = false WHERE user_id = auth.uid() AND channel_id = p_channel;
  PERFORM spc_audit(c.space_id, 'STAGE_START', 'started stage “' || trim(p_topic) || '”', p_channel);
  PERFORM spc_emit('space:' || c.space_id, jsonb_build_object('type', 'stage.upsert', 'stage', jsonb_build_object('channelId', p_channel, 'topic', trim(p_topic), 'startedBy', auth.uid(), 'startedAt', now())));
  PERFORM spc_emit('space:' || c.space_id, jsonb_build_object('type', 'voice.upsert', 'state', spc_voice_json(auth.uid())));
END $$;

CREATE OR REPLACE FUNCTION space_end_stage(p_channel uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM space_channels WHERE id = p_channel;
  PERFORM spc_require(spc_can(p_channel, 22), 'Only stage moderators can end a stage.');
  DELETE FROM space_stage_instances WHERE channel_id = p_channel;
  PERFORM spc_audit(c.space_id, 'STAGE_END', 'ended the stage', p_channel);
  PERFORM spc_emit('space:' || c.space_id, jsonb_build_object('type', 'stage.remove', 'channelId', p_channel));
END $$;

-- ── private-space key distribution ──────────────────────────────────────────
-- Identity keys of member devices (for wrapping the Space key). Members only.
CREATE OR REPLACE FUNCTION space_member_devices(p_space uuid) RETURNS TABLE(user_id uuid, device_id uuid, identity_public_key text, has_key boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.user_id, d.id, d.identity_public_key,
         EXISTS (SELECT 1 FROM space_key_envelopes e WHERE e.space_id = p_space AND e.device_id = d.id
                 AND e.key_version = (SELECT key_version FROM spaces WHERE id = p_space))
  FROM devices d JOIN space_members m ON m.user_id = d.user_id AND m.space_id = p_space
  WHERE d.revoked_at IS NULL AND spc_is_member(p_space, auth.uid())
$$;

CREATE OR REPLACE FUNCTION space_put_key_envelopes(p_space uuid, p_key_version int, p_envelopes jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e jsonb;
BEGIN
  PERFORM spc_require(spc_is_member(p_space, auth.uid()), 'Not a member.');
  PERFORM spc_require(p_key_version = (SELECT key_version FROM spaces WHERE id = p_space), 'Stale key version.');
  FOR e IN SELECT * FROM jsonb_array_elements(p_envelopes) LOOP
    INSERT INTO space_key_envelopes(space_id, device_id, user_id, key_version, envelope, wrapped_by)
    SELECT p_space, d.id, d.user_id, p_key_version, e->'envelope', auth.uid()
    FROM devices d WHERE d.id = (e->>'deviceId')::uuid AND spc_is_member(p_space, d.user_id)
    ON CONFLICT DO NOTHING;
  END LOOP;
END $$;

-- ── grants ──────────────────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION
  space_get_snapshot(uuid), space_create(jsonb), space_update(uuid, jsonb), space_delete(uuid), space_leave(uuid),
  space_create_channel(uuid, text, text, uuid, text, boolean, uuid[], int), space_update_channel(uuid, jsonb), space_delete_channel(uuid),
  space_reorder_channels(uuid, jsonb), space_set_overwrite(uuid, smallint, uuid, text, text), space_sync_channel(uuid),
  space_create_role(uuid, jsonb), space_update_role(uuid, jsonb), space_delete_role(uuid), space_reorder_roles(uuid, uuid[]),
  space_set_member_roles(uuid, uuid, uuid[]), space_set_nickname(uuid, uuid, text),
  space_send_message(uuid, text, text, int, uuid, jsonb, uuid[], uuid[], boolean, text),
  space_edit_message(uuid, text, text), space_delete_message(uuid), space_toggle_reaction(uuid, text), space_set_pinned(uuid, boolean),
  space_create_thread(uuid, text, uuid, boolean, uuid[]), space_search_messages(uuid, text, text),
  space_ack_channel(uuid, uuid), space_set_notification(uuid, uuid, text, timestamptz),
  space_create_invite(uuid, uuid, int, int), space_revoke_invite(text), space_preview_invite(text), space_accept_invite(text),
  space_list_discoverable(text), space_join_discoverable(uuid),
  space_kick_member(uuid, uuid, text), space_ban_member(uuid, uuid, text, int), space_unban_member(uuid, uuid), space_timeout_member(uuid, uuid, timestamptz, text),
  space_save_guardian_rule(jsonb), space_delete_guardian_rule(uuid, uuid),
  space_join_voice(uuid), space_leave_voice(), space_update_voice(jsonb), space_moderate_voice(uuid, uuid, jsonb), space_start_stage(uuid, text), space_end_stage(uuid),
  space_member_devices(uuid), space_put_key_envelopes(uuid, int, jsonb)
TO authenticated;

-- Internal helpers are not callable directly.
REVOKE EXECUTE ON FUNCTION spc_remove_member(uuid, uuid), spc_join(uuid, text), spc_emit(text, jsonb), spc_emit_channel(uuid),
  spc_emit_roles(uuid), spc_audit(uuid, text, text, uuid, text) FROM PUBLIC, authenticated, anon;
GRANT EXECUTE ON FUNCTION spc_emit(text, jsonb) TO service_role;

-- ── hardening (applied to production as 016d_spaces_lockdown) ───────────────
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND (p.proname LIKE 'space\_%' OR p.proname LIKE 'spc\_%')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.sig);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION
  spc_space_json(uuid), spc_role_json(uuid), spc_member_json(uuid, uuid), spc_user_json(uuid),
  spc_channel_json(uuid), spc_message_json(uuid), spc_voice_json(uuid),
  spc_guardian_check(uuid, text, text, int), spc_can_moderate(uuid, uuid, int), spc_invite_valid(space_invites)
FROM authenticated;
GRANT EXECUTE ON FUNCTION
  spc_try_uuid(text), spc_bit(int), spc_all_perms(), spc_require(boolean, text),
  spc_is_member(uuid, uuid), spc_space_permissions(uuid, uuid), spc_channel_permissions(uuid, uuid),
  spc_highest_position(uuid, uuid), spc_can(uuid, int), spc_can_space(uuid, int), spc_can_use_topic(text, boolean)
TO authenticated;
ALTER FUNCTION spc_try_uuid(text) SET search_path = public;
ALTER FUNCTION spc_bit(int) SET search_path = public;
ALTER FUNCTION spc_all_perms() SET search_path = public;
ALTER FUNCTION spc_require(boolean, text) SET search_path = public;
ALTER FUNCTION spc_invite_valid(space_invites) SET search_path = public;
