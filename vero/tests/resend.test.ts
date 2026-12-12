import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RESEND_IDS, parsePayload, resendableInner, serverTypeFor } from '../src/shared/models/payload';
import { buildRows } from '../src/features/gifs/gifRows';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('resend requests are control rows (no push, invisible to older apps)', () => {
  assert.equal(serverTypeFor({ t: 'resend_req', ids: [id(1)] }), 'control');
  assert.equal(serverTypeFor({ t: 'resend', of: id(1), ps: '{"t":"text","body":"hi"}' }), 'control');
});

test('resend_req: ids are validated, deduplicated and bounded', () => {
  assert.deepEqual(parsePayload(JSON.stringify({ t: 'resend_req', ids: [id(1), id(1), id(2)] })), {
    t: 'resend_req',
    ids: [id(1), id(2)],
  });
  assert.equal(parsePayload(JSON.stringify({ t: 'resend_req', ids: [] })), null);
  assert.equal(parsePayload(JSON.stringify({ t: 'resend_req', ids: ['../../etc'] })), null);
  assert.equal(parsePayload(JSON.stringify({ t: 'resend_req', ids: [42] })), null);
  const tooMany = Array.from({ length: MAX_RESEND_IDS + 1 }, (_, i) => id(i));
  assert.equal(parsePayload(JSON.stringify({ t: 'resend_req', ids: tooMany })), null);
});

test('resend: carries only a normal visible message', () => {
  const ok = parsePayload(JSON.stringify({ t: 'resend', of: id(7), ps: JSON.stringify({ t: 'text', body: 'hello again' }) }));
  assert.deepEqual(ok, { t: 'resend', of: id(7), ps: '{"t":"text","body":"hello again"}' });
  assert.deepEqual(resendableInner('{"t":"text","body":"x"}'), { t: 'text', body: 'x' });

  // Nested controls, reactions, timers and junk are refused.
  for (const inner of [
    { t: 'resend', of: id(1), ps: '{"t":"text","body":"x"}' },
    { t: 'resend_req', ids: [id(1)] },
    { t: 'reaction', target: id(1), emoji: '👍' },
    { t: 'timer', seconds: 60 },
    { t: 'screen', on: true },
    { t: 'edit', target: id(1), body: 'x' },
  ]) {
    assert.equal(parsePayload(JSON.stringify({ t: 'resend', of: id(7), ps: JSON.stringify(inner) })), null, inner.t);
  }
  assert.equal(parsePayload(JSON.stringify({ t: 'resend', of: id(7), ps: 'not json' })), null);
  assert.equal(parsePayload(JSON.stringify({ t: 'resend', of: 'x', ps: '{"t":"text","body":"x"}' })), null);
  assert.equal(parsePayload(JSON.stringify({ t: 'resend', of: id(7), ps: 'a'.repeat(70_000) })), null);
});

test('GIF picker rows: pairs of GIFs with ads as full-width rows in place', () => {
  const gifs = Array.from({ length: 7 }, (_, i) => ({ id: `g${i}` }));
  const rows = buildRows(gifs, [
    { key: 'ad-b', index: 5 },
    { key: 'ad-a', index: 2 },
  ]);
  assert.deepEqual(
    rows.map((r) => (r.kind === 'ad' ? r.ad.key : r.gifs.map((g) => g.id).join('+'))),
    ['g0+g1', 'ad-a', 'g2+g3', 'g4', 'ad-b', 'g5+g6']
  );
  assert.deepEqual(buildRows([], [{ key: 'x', index: 0 }]), []);
});
