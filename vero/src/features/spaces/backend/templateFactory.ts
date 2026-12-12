/**
 * Turns a SpaceTemplate into concrete Space / Role / Channel rows.
 * Used by LocalSpacesBackend (Supabase does the same in SQL: create_space()).
 */
import { generateUUID } from '../../../shared/utils/uuid';
import type { Channel, Member, Overwrite, Role, Space, SpaceMode } from '../models';
import { getTemplate, SPACE_ACCENTS } from '../templates';

export interface InstantiatedSpace {
  space: Space;
  roles: Role[];
  channels: Channel[];
  owner: Member;
  /** role key -> role id */
  roleIds: Record<string, string>;
  /** channel key -> channel id */
  channelIds: Record<string, string>;
}

export function instantiateTemplate(opts: {
  templateId: string;
  name: string;
  mode?: SpaceMode;
  ownerId: string;
  iconUrl?: string | null;
  accent?: string;
  spaceId?: string;
  now?: string;
}): InstantiatedSpace {
  const t = getTemplate(opts.templateId);
  const now = opts.now ?? new Date().toISOString();
  const spaceId = opts.spaceId ?? generateUUID();

  const roleIds: Record<string, string> = { '@everyone': spaceId };
  const roles: Role[] = [
    {
      id: spaceId,
      spaceId,
      name: '@everyone',
      color: 0,
      position: 0,
      permissions: t.everyonePermissions,
      hoist: false,
      mentionable: false,
    },
  ];
  // template roles are highest-first
  t.roles.forEach((r, i) => {
    const id = generateUUID();
    roleIds[r.key] = id;
    roles.push({
      id,
      spaceId,
      name: r.name,
      color: r.color,
      icon: r.icon ?? null,
      position: t.roles.length - i,
      permissions: r.permissions,
      hoist: r.hoist,
      mentionable: r.mentionable,
      selfAssignable: r.selfAssignable ?? false,
    });
  });

  const channelIds: Record<string, string> = {};
  for (const c of t.channels) channelIds[c.key] = generateUUID();

  const positions: Record<string, number> = {};
  const channels: Channel[] = t.channels.map((c) => {
    const parentKey = c.parent ?? '__root';
    const pos = positions[parentKey] ?? 0;
    positions[parentKey] = pos + 1;
    const overwrites: Overwrite[] = (c.overwrites ?? []).map((o) => ({
      type: 0,
      id: roleIds[o.role] ?? spaceId,
      allow: o.allow,
      deny: o.deny,
    }));
    return {
      id: channelIds[c.key],
      spaceId,
      type: c.type,
      parentId: c.parent ? channelIds[c.parent] : null,
      name: c.name,
      topic: c.topic ?? null,
      position: pos,
      overwrites,
      synced: true,
      userLimit: c.userLimit ?? 0,
      bitrate: 64000,
      slowmodeSec: 0,
      tags: c.tags?.map((tag) => ({ id: generateUUID(), name: tag.name, emoji: tag.emoji ?? null })),
      createdAt: now,
      lastActivityAt: now,
    };
  });

  const space: Space = {
    id: spaceId,
    ownerId: opts.ownerId,
    name: opts.name.trim(),
    description: null,
    iconUrl: opts.iconUrl ?? null,
    accent: opts.accent ?? SPACE_ACCENTS[Math.floor(Math.random() * SPACE_ACCENTS.length)],
    mode: opts.mode ?? t.defaultMode,
    isDiscoverable: false,
    verificationLevel: 0,
    defaultNotifications: 1,
    systemChannelId: t.systemChannel ? channelIds[t.systemChannel] : null,
    rulesChannelId: null,
    afkChannelId: t.afkChannel ? channelIds[t.afkChannel] : null,
    memberCount: 1,
    createdAt: now,
  };

  const owner: Member = {
    spaceId,
    userId: opts.ownerId,
    nickname: null,
    roleIds: t.creatorRole && roleIds[t.creatorRole] ? [roleIds[t.creatorRole]] : [],
    joinedAt: now,
  };

  return { space, roles, channels, owner, roleIds, channelIds };
}
