/**
 * Pure state rules for polls and events (unit-tested in tests/attachments-state.test.ts).
 *
 * Votes and RSVPs are end-to-end encrypted control messages (`poll_vote`,
 * `event_rsvp`) aimed at the poll / event message. Every device applies them
 * with the same rules, using server timestamps, so all members converge:
 *   - one entry per user; a newer control message replaces an older one
 *   - an empty vote / null RSVP retracts it
 *   - votes for unknown options, or several options on a single-choice poll,
 *     are ignored
 */

import type { EventRsvps, PollDef, PollVotes, RsvpResponse } from '../../shared/models/payloadExtensions';

export function applyPollVote(poll: PollDef, votes: PollVotes, opts: string[], actorId: string, at: string): PollVotes | null {
  const prev = votes[actorId];
  if (prev && prev.at > at) return null;
  // Votes sent after the poll closed don't count (`at` is the server time of the vote).
  if (poll.ends && Date.parse(at) > Date.parse(poll.ends)) return null;
  const valid = new Set(poll.opts.map((o) => o.id));
  const picked = [...new Set(opts)];
  if (!picked.every((id) => valid.has(id))) return null;
  if (!poll.multi && picked.length > 1) return null;
  const next = { ...votes };
  if (picked.length === 0) delete next[actorId];
  else next[actorId] = { opts: picked, at };
  return next;
}

export function applyRsvp(rsvps: EventRsvps, r: RsvpResponse | null, actorId: string, at: string): EventRsvps | null {
  const prev = rsvps[actorId];
  if (prev && prev.at > at) return null;
  const next = { ...rsvps };
  if (r === null) delete next[actorId];
  else next[actorId] = { r, at };
  return next;
}

export interface PollTally {
  /** Voters per option id. */
  voters: Record<string, string[]>;
  /** People who voted at all. */
  totalVoters: number;
  /** Highest single-option count (for bar scaling). */
  max: number;
}

export function tallyPoll(poll: PollDef, votes: PollVotes): PollTally {
  const voters: Record<string, string[]> = Object.fromEntries(poll.opts.map((o) => [o.id, [] as string[]]));
  for (const [userId, v] of Object.entries(votes)) {
    for (const id of v.opts) voters[id]?.push(userId);
  }
  const max = Math.max(0, ...Object.values(voters).map((l) => l.length));
  return { voters, totalVoters: Object.keys(votes).length, max };
}

export function pollEnded(poll: PollDef, now = Date.now()): boolean {
  return !!poll.ends && Date.parse(poll.ends) <= now;
}

/** Option(s) with the most votes; empty when nobody voted. */
export function pollWinners(poll: PollDef, tally: PollTally): PollDef['opts'] {
  if (tally.max === 0) return [];
  return poll.opts.filter((o) => (tally.voters[o.id]?.length ?? 0) === tally.max);
}

export function countRsvps(rsvps: EventRsvps): Record<RsvpResponse, string[]> {
  const out: Record<RsvpResponse, string[]> = { going: [], maybe: [], no: [] };
  for (const [userId, v] of Object.entries(rsvps)) out[v.r].push(userId);
  return out;
}

/** Short random option id (1-8 chars of [a-z0-9]). */
export function newOptionId(i: number): string {
  return `o${i.toString(36)}${Math.random().toString(36).slice(2, 5)}`.slice(0, 8);
}

/** Google Maps link for a shared location (opens the app or the browser). */
export function mapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

/** Standard iCalendar file for "Add to calendar". */
export function eventToIcs(e: { title: string; desc?: string; start: string; end?: string; place?: string; allDay?: boolean }, uid: string): string {
  const fmt = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = (iso: string) => iso.slice(0, 10).replace(/-/g, '');
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const end = e.end ?? new Date(Date.parse(e.start) + 60 * 60 * 1000).toISOString();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vero//Messenger//EN',
    'BEGIN:VEVENT',
    `UID:${uid}@vero`,
    `DTSTAMP:${fmt(new Date().toISOString())}`,
    e.allDay ? `DTSTART;VALUE=DATE:${day(e.start)}` : `DTSTART:${fmt(e.start)}`,
    e.allDay ? `DTEND;VALUE=DATE:${day(new Date(Date.parse(e.start) + 86400000).toISOString())}` : `DTEND:${fmt(end)}`,
    `SUMMARY:${esc(e.title)}`,
    ...(e.desc ? [`DESCRIPTION:${esc(e.desc)}`] : []),
    ...(e.place ? [`LOCATION:${esc(e.place)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n');
}

/** Google Calendar "add event" link (works on every platform). */
export function googleCalendarUrl(e: { title: string; desc?: string; start: string; end?: string; place?: string; allDay?: boolean }): string {
  const fmt = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = e.end ?? new Date(Date.parse(e.start) + 60 * 60 * 1000).toISOString();
  const dates = e.allDay
    ? `${e.start.slice(0, 10).replace(/-/g, '')}/${new Date(Date.parse(e.start) + 86400000).toISOString().slice(0, 10).replace(/-/g, '')}`
    : `${fmt(e.start)}/${fmt(end)}`;
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates, ...(e.desc ? { details: e.desc } : {}), ...(e.place ? { location: e.place } : {}) });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
