/**
 * @mentions in group chats (and story captions): typing "@" suggests members; picked names are
 * written as plain "@Name" text inside the end-to-end encrypted message, and every client highlights
 * names it knows. No extra data goes to the server.
 */

const TRAILING_MENTION = /(^|\s)@([^\s@]{0,30})$/u;

/** The text typed after a trailing "@" (e.g. "ra" for "hey @ra"), or null when not mentioning. */
export function activeMentionQuery(text: string): string | null {
  const m = TRAILING_MENTION.exec(text);
  return m ? m[2] : null;
}

/** Replaces the trailing "@query" with "@Name ". */
export function insertMention(text: string, name: string): string {
  return text.replace(TRAILING_MENTION, (_all, lead: string) => `${lead}@${name} `);
}

export function filterMentionCandidates<T extends { displayName: string }>(members: T[], query: string, limit = 6): T[] {
  const q = query.toLowerCase();
  return members
    .filter((m) => m.displayName && (!q || m.displayName.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || m.displayName.toLowerCase().startsWith(q)))
    .slice(0, limit);
}

export interface MentionSegment {
  text: string;
  /** Set when this segment is "@Name" for a known name. */
  name?: string;
}

/** Splits text into plain and "@Name" segments for the given names (longest names win). */
export function mentionSegments(text: string, names: string[]): MentionSegment[] | null {
  if (!text.includes('@') || names.length === 0) return null;
  const sorted = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  const out: MentionSegment[] = [];
  let plain = '';
  let i = 0;
  let found = false;
  while (i < text.length) {
    if (text[i] === '@' && (i === 0 || /\s/.test(text[i - 1]))) {
      const rest = text.slice(i + 1);
      const hit = sorted.find((n) => rest.toLowerCase().startsWith(n.toLowerCase()) && !/[\p{L}\p{N}_]/u.test(rest[n.length] ?? ''));
      if (hit) {
        if (plain) out.push({ text: plain });
        plain = '';
        out.push({ text: '@' + rest.slice(0, hit.length), name: hit });
        i += hit.length + 1;
        found = true;
        continue;
      }
    }
    plain += text[i];
    i++;
  }
  if (plain) out.push({ text: plain });
  return found ? out : null;
}
