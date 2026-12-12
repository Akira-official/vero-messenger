/**
 * Mention tokens (Discord-style wire format):
 *   <@userId>   user mention
 *   <@&roleId>  role mention
 *   <#channelId> channel link
 *   @everyone / @here
 */
import { mediaLabel } from '../media/spaceMedia';

const USER_RE = /<@([0-9a-zA-Z_-]+)>/g;
const ROLE_RE = /<@&([0-9a-zA-Z_-]+)>/g;

export function parseMentions(content: string): { users: string[]; roles: string[]; everyone: boolean } {
  const users = new Set<string>();
  const roles = new Set<string>();
  for (const m of content.matchAll(USER_RE)) users.add(m[1]);
  for (const m of content.matchAll(ROLE_RE)) roles.add(m[1]);
  return { users: [...users], roles: [...roles], everyone: /(^|\s)@(everyone|here)\b/.test(content) };
}

export type Segment =
  | { t: 'text'; v: string }
  | { t: 'bold'; v: string }
  | { t: 'italic'; v: string }
  | { t: 'strike'; v: string }
  | { t: 'code'; v: string }
  | { t: 'codeblock'; v: string }
  | { t: 'spoiler'; v: string }
  | { t: 'user'; id: string }
  | { t: 'role'; id: string }
  | { t: 'channel'; id: string }
  | { t: 'everyone'; v: string }
  | { t: 'link'; v: string };

/**
 * Tiny markdown-ish tokenizer: ```block```, `code`, **bold**, *italic* / _italic_,
 * ~~strike~~, ||spoiler||, mentions, links. Non-nesting by design (fast + predictable).
 */
const TOKEN_RE =
  /```([\s\S]+?)```|`([^`\n]+)`|\*\*([^*]+)\*\*|~~([^~]+)~~|\|\|([^|]+)\|\||\*([^*\n]+)\*|\b_([^_\n]+)_\b|<@&([\w-]+)>|<@([\w-]+)>|<#([\w-]+)>|(@everyone|@here)|(https?:\/\/[^\s<]+)/g;

export function tokenize(content: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of content.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ t: 'text', v: content.slice(last, idx) });
    if (m[1] !== undefined) out.push({ t: 'codeblock', v: m[1].replace(/^\w*\n/, '') });
    else if (m[2] !== undefined) out.push({ t: 'code', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'bold', v: m[3] });
    else if (m[4] !== undefined) out.push({ t: 'strike', v: m[4] });
    else if (m[5] !== undefined) out.push({ t: 'spoiler', v: m[5] });
    else if (m[6] !== undefined) out.push({ t: 'italic', v: m[6] });
    else if (m[7] !== undefined) out.push({ t: 'italic', v: m[7] });
    else if (m[8] !== undefined) out.push({ t: 'role', id: m[8] });
    else if (m[9] !== undefined) out.push({ t: 'user', id: m[9] });
    else if (m[10] !== undefined) out.push({ t: 'channel', id: m[10] });
    else if (m[11] !== undefined) out.push({ t: 'everyone', v: m[11] });
    else if (m[12] !== undefined) out.push({ t: 'link', v: m[12] });
    last = idx + m[0].length;
  }
  if (last < content.length) out.push({ t: 'text', v: content.slice(last) });
  return out;
}

/** Plain-text preview (notifications, reply bars, search). */
export function plainPreview(content: string, resolve: { user: (id: string) => string; role: (id: string) => string; channel: (id: string) => string }): string {
  const media = mediaLabel(content);
  if (media) return media === 'GIF' ? '🎞️ GIF' : '🏷️ Sticker';
  return content
    .replace(/<@&([\w-]+)>/g, (_, id) => '@' + resolve.role(id))
    .replace(/<@([\w-]+)>/g, (_, id) => '@' + resolve.user(id))
    .replace(/<#([\w-]+)>/g, (_, id) => '#' + resolve.channel(id))
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/\|\|[^|]+\|\|/g, '▒▒▒▒')
    .replace(/[*_~`]/g, '');
}
