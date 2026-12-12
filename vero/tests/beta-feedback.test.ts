// Fixes for Vyoma Help beta reports (Oct 2026): mentions, timed polls, screenshot-protection payload,
// daily story question, story prompt parsing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeMentionQuery, filterMentionCandidates, insertMention, mentionSegments } from '../src/features/messages/mentions';
import { applyPollVote, pollEnded, pollWinners, tallyPoll } from '../src/features/attachments/attachmentState';
import { parsePoll } from '../src/shared/models/payloadExtensions';
import { parsePayload, serverTypeFor } from '../src/shared/models/payload';
import { todaysPrompt } from '../src/features/stories/dailyPrompt';
import { parseStoryPayload } from '../src/features/stories/payload';

test('mention query is only active right after "@"', () => {
  assert.equal(activeMentionQuery('hey @ra'), 'ra');
  assert.equal(activeMentionQuery('@'), '');
  assert.equal(activeMentionQuery('mail me@x'), null);
  assert.equal(activeMentionQuery('hey @ravi done'), null);
});

test('inserting a mention replaces the trailing @query', () => {
  assert.equal(insertMention('hey @el', 'Elena Rostova'), 'hey @Elena Rostova ');
  assert.equal(insertMention('@', 'Sam'), '@Sam ');
});

test('candidates match any word of the name', () => {
  const m = [{ displayName: 'Elena Rostova' }, { displayName: 'Sarah Connor' }];
  assert.deepEqual(filterMentionCandidates(m, 'ros').map((x) => x.displayName), ['Elena Rostova']);
  assert.equal(filterMentionCandidates(m, '').length, 2);
});

test('mention segments find known names, longest first, not inside emails', () => {
  const segs = mentionSegments('hi @Sam Lee and @Sam, mail a@Sam', ['Sam', 'Sam Lee'])!;
  assert.deepEqual(segs.filter((s) => s.name).map((s) => s.text), ['@Sam Lee', '@Sam']);
  assert.equal(mentionSegments('no mentions here', ['Sam']), null);
  assert.equal(mentionSegments('@Samuel', ['Sam']), null);
});

const poll = (ends?: string) => parsePoll({ q: 'Lunch?', multi: false, opts: [{ id: 'a', text: 'Pizza' }, { id: 'b', text: 'Dosa' }], ends })!;

test('polls keep a valid end time and drop a silly one', () => {
  const soon = new Date(Date.now() + 24 * 3600_000).toISOString();
  assert.equal(poll(soon).ends, soon);
  assert.equal(poll('not a date').ends, undefined);
  assert.equal(poll(new Date(Date.now() + 400 * 86400_000).toISOString()).ends, undefined);
  assert.equal(poll().ends, undefined);
});

test('votes after the end do not count; winner and ties', () => {
  const p = poll(new Date(Date.UTC(2026, 9, 30, 12)).toISOString());
  let votes = applyPollVote(p, {}, ['a'], 'u1', '2026-10-30T11:00:00Z')!;
  votes = applyPollVote(p, votes, ['b'], 'u2', '2026-10-30T11:30:00Z')!;
  assert.equal(applyPollVote(p, votes, ['a'], 'u3', '2026-10-30T12:00:01Z'), null);
  const tally = tallyPoll(p, votes);
  assert.deepEqual(pollWinners(p, tally).map((o) => o.text), ['Pizza', 'Dosa']);
  assert.equal(pollEnded(p, Date.UTC(2026, 9, 30, 13)), true);
  assert.equal(pollEnded(p, Date.UTC(2026, 9, 30, 11)), false);
  assert.deepEqual(pollWinners(p, tallyPoll(p, {})), []);
});

test('screenshot protection travels as a control message and parses strictly', () => {
  assert.deepEqual(parsePayload(JSON.stringify({ t: 'screen', on: true })), { t: 'screen', on: true });
  assert.equal(parsePayload(JSON.stringify({ t: 'screen', on: 'yes' })), null);
  assert.equal(serverTypeFor({ t: 'screen', on: false }), 'control');
});

test('daily question is stable within a day and changes across days', () => {
  const a = todaysPrompt(new Date('2026-10-30T03:00:00Z'));
  assert.equal(a, todaysPrompt(new Date('2026-10-30T15:00:00Z')));
  assert.notEqual(a, todaysPrompt(new Date('2026-10-31T03:00:00Z')));
});

test('stories carry an optional daily question', () => {
  const s = parseStoryPayload(JSON.stringify({ t: 'story', kind: 'text', text: 'Hi', bg: '#123456', font: 'sans', prompt: '  What made you smile today?  ' }))!;
  assert.equal(s.prompt, 'What made you smile today?');
  const long = parseStoryPayload(JSON.stringify({ t: 'story', kind: 'text', text: 'Hi', bg: '#123456', font: 'sans', prompt: 'x'.repeat(500) }))!;
  assert.equal(long.prompt, undefined);
});
