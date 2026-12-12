import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPollVote, applyRsvp, countRsvps, eventToIcs, tallyPoll } from '../src/features/attachments/attachmentState';
import { parseContact, parseEvent, parseExtensionPayload, parseLocation, parsePoll } from '../src/shared/models/payloadExtensions';

const poll = { q: 'Lunch?', opts: [{ id: 'a', text: 'Pizza' }, { id: 'b', text: 'Dosa' }], multi: false };

test('parsePoll validates question, options and ids', () => {
  assert.deepEqual(parsePoll({ q: ' Lunch? ', opts: [{ id: 'a', text: ' Pizza ' }, { id: 'b', text: 'Dosa' }] }), { q: 'Lunch?', opts: [{ id: 'a', text: 'Pizza' }, { id: 'b', text: 'Dosa' }], multi: false });
  assert.equal(parsePoll({ q: 'x', opts: [{ id: 'a', text: 'only one' }] }), null);
  assert.equal(parsePoll({ q: 'x', opts: [{ id: 'a', text: '1' }, { id: 'a', text: '2' }] }), null, 'duplicate ids');
  assert.equal(parsePoll({ q: 'x', opts: [{ id: 'A!', text: '1' }, { id: 'b', text: '2' }] }), null, 'bad id');
  assert.equal(parsePoll({ q: '', opts: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }] }), null);
});

test('single-choice votes: latest wins, retract, unknown options ignored', () => {
  let v = applyPollVote(poll, {}, ['a'], 'u1', '2026-01-01T00:00:01Z')!;
  assert.deepEqual(v.u1.opts, ['a']);
  assert.equal(applyPollVote(poll, v, ['a', 'b'], 'u1', '2026-01-01T00:00:02Z'), null, 'two options on single choice');
  assert.equal(applyPollVote(poll, v, ['zz'], 'u1', '2026-01-01T00:00:02Z'), null, 'unknown option');
  assert.equal(applyPollVote(poll, v, ['b'], 'u1', '2026-01-01T00:00:00Z'), null, 'older vote');
  v = applyPollVote(poll, v, ['b'], 'u1', '2026-01-01T00:00:03Z')!;
  v = applyPollVote(poll, v, ['b'], 'u2', '2026-01-01T00:00:03Z')!;
  const tally = tallyPoll(poll, v);
  assert.deepEqual(tally.voters.b.sort(), ['u1', 'u2']);
  assert.equal(tally.totalVoters, 2);
  assert.equal(tally.max, 2);
  v = applyPollVote(poll, v, [], 'u1', '2026-01-01T00:00:04Z')!;
  assert.equal(v.u1, undefined);
});

test('multi-choice votes accept several options', () => {
  const v = applyPollVote({ ...poll, multi: true }, {}, ['a', 'b', 'a'], 'u1', 't1')!;
  assert.deepEqual(v.u1.opts, ['a', 'b']);
});

test('RSVPs: latest wins and null retracts', () => {
  let r = applyRsvp({}, 'going', 'u1', 't1')!;
  r = applyRsvp(r, 'maybe', 'u2', 't1')!;
  assert.equal(applyRsvp(r, 'no', 'u1', 't0'), null);
  r = applyRsvp(r, 'no', 'u1', 't2')!;
  assert.deepEqual(countRsvps(r), { going: [], maybe: ['u2'], no: ['u1'] });
  r = applyRsvp(r, null, 'u2', 't3')!;
  assert.deepEqual(countRsvps(r).maybe, []);
});

test('location, contact and event parsing', () => {
  assert.deepEqual(parseLocation({ lat: 20.2961234567, lng: 85.8245, acc: 12.7, name: 'Home' }), { lat: 20.296123, lng: 85.8245, acc: 13, name: 'Home' });
  assert.equal(parseLocation({ lat: 91, lng: 0 }), null);
  assert.equal(parseLocation({ lat: 'x', lng: 0 }), null);
  assert.deepEqual(parseContact({ name: 'Asha', phones: ['+91 98765 43210', 'javascript:alert(1)'], emails: ['a@b.co'] }), { name: 'Asha', phones: ['+91 98765 43210'], emails: ['a@b.co'] });
  assert.equal(parseContact({ name: 'No numbers', phones: [], emails: [] }), null);
  const ev = parseEvent({ title: 'Party', start: '2026-10-10T18:00:00+05:30', end: '2026-10-10T17:00:00+05:30', place: 'Hall' });
  assert.equal(ev?.start, '2026-10-10T12:30:00.000Z');
  assert.equal(ev?.end, undefined, 'end before start is dropped');
  assert.equal(parseEvent({ title: 'x', start: 'not a date' }), null);
});

test('control payloads are validated', () => {
  assert.deepEqual(parseExtensionPayload({ t: 'poll_vote', target: '1234567890ab', opts: ['a', 'a'] }), { t: 'poll_vote', target: '1234567890ab', opts: ['a'] });
  assert.equal(parseExtensionPayload({ t: 'poll_vote', target: 'bad target!', opts: [] }), null);
  assert.deepEqual(parseExtensionPayload({ t: 'event_rsvp', target: '1234567890ab', r: null }), { t: 'event_rsvp', target: '1234567890ab', r: null });
  assert.equal(parseExtensionPayload({ t: 'event_rsvp', target: '1234567890ab', r: 'yes' }), null);
});

test('ics export escapes text', () => {
  const ics = eventToIcs({ title: 'Meet, eat; talk', start: '2026-10-10T12:30:00.000Z', place: 'A\\B' }, 'm1');
  assert.match(ics, /SUMMARY:Meet\\, eat\\; talk/);
  assert.match(ics, /DTSTART:20261010T123000Z/);
  assert.match(ics, /LOCATION:A\\\\B/);
});
