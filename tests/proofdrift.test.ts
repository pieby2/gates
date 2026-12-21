import { it, describe } from 'node:test';
import assert from 'node:assert/strict';
import { wording, storageWording, classify, boundedResult } from '../src/services/wording';
import { directMember } from '../src/services/review';
import { historicalPage, verifiedBody } from '../src/services/revisions';
import { demoRelease } from '../src/services/demoRelease';
import { scope, verdict, validateChange } from '../src/validator';
import { lastReopening } from '../src/services/jiraService';
import { timeline } from '../src/releaseInsights';

const prose = (text: string, marks?: { type: string }[], type = 'paragraph', attrs = {}) =>
  wording('', { type, attrs, content: [{ type: 'text', text, marks }] });
describe('Formatting and materiality', () => {
  for (const [a, b] of [
    [prose('5', [{ type: 'strong' }]), prose('5')],
    [prose('text', [{ type: 'em' }]), prose('text', [])],
    [prose('one  two  '), prose('one two')],
    [prose('heading', [], 'heading', { level: 2 }), prose('heading', [], 'heading', { level: 3 })],
    [prose('text', [], 'paragraph', { a: 1, b: 2 }), prose('text', undefined, 'paragraph', { b: 2, a: 1 })],
    [storageWording('<p><strong>5</strong></p>'), storageWording('<p>5</p>')],
  ])
    it('allows verified styling ' + a.structure.slice(0, 7), () =>
      assert.equal(classify(a, b), 'formatting'),
    );
  for (const [a, b] of [
    ['5', '10'],
    ['5 mg', '5 g'],
    ...['not', 'no', 'never', 'except', 'unless', '<', '>', '≤', '≥', '='].map((x) => [
      x + ' required',
      'required',
    ]),
  ]) {
    it('rejects ' + a + ' → ' + b, () => assert.equal(classify(prose(a), prose(b)), 'material'));
  }
  it('requires review on changed prose, list or table structure and code spacing', () => {
    for (const [a, b] of [
      [prose('reject'), prose('always reject')],
      [prose('x'), prose('x', [], 'listItem')],
      [prose('x', [], 'tableCell'), prose('x')],
      [prose('a  b', [], 'codeBlock'), prose('a b', [], 'codeBlock')],
    ])
      assert.equal(classify(a, b), 'review');
  });
});
describe('Evidence boundaries', () => {
  it('preserves a Pass and fingerprint without oversized text', () => {
    const input = {
      wording: { a: prose('界'.repeat(22000)), b: prose('ok') },
      requirements: { a: 'abc' },
      outcome: 'Pass',
      snapshotTruncated: false,
    };
    const result = boundedResult(input);
    assert.equal(result.snapshotTruncated, true);
    assert.equal(result.wording, undefined);
    assert.equal(result.outcome, 'Pass');
    assert.equal(result.requirements.a, 'abc');
    assert.throws(() => boundedResult({ ...input, notes: 'x'.repeat(196610) }));
  });
  it('checks combined snapshot bytes and whole value limits', () => {
    const input = { wording: { a: prose('x'.repeat(32000)), b: prose('y'.repeat(32000)) } };
    assert.ok(boundedResult(input).wording);
    assert.ok(!boundedResult({ ...input, notes: 'z'.repeat(150000) }).wording);
    assert.ok(!boundedResult({ wording: { ...input.wording, c: prose('z'.repeat(2000)) } }).wording);
  });
  it('rejects current body substitution and inaccessible page metadata', () => {
    const v = {
      id: '123',
      status: 'historical',
      version: { number: 2 },
      body: { storage: { representation: 'storage', value: '<p>limit 5</p>' } },
    };
    assert.ok(verifiedBody(v, '123', 2)?.text.includes('limit 5'));
    for (const x of [
      { ...v, id: '124' },
      { ...v, status: 'trashed' },
      { ...v, body: {} },
      { ...v, version: { number: 3 } },
    ])
      assert.equal(verifiedBody(x, '123', 2), undefined);
  });
  it('falls back to v1 historical route only on v2 400/404 or mismatched version, never on 401/403/500', async () => {
    const v1Body = {
      id: '123',
      status: 'historical',
      version: { number: 2 },
      body: { storage: { representation: 'storage', value: '<p>limit 5</p>' } },
    };
    for (const status of [400, 404]) {
      const seen: string[] = [];
      const got = await historicalPage('123', 'v2', async (path) => {
        const url = (path as unknown as { value: string }).value;
        seen.push(url);
        if (url.includes('/api/v2/')) return { ok: false, status, json: async () => ({}) } as any;
        return { ok: true, status: 200, json: async () => v1Body } as any;
      });
      assert.ok(got?.text.includes('limit 5'));
      assert.equal(seen.length, 2);
    }
    const mismatched = await historicalPage('123', 'v2', async (path) => {
      const url = (path as unknown as { value: string }).value;
      if (url.includes('/api/v2/'))
        return { ok: true, status: 200, json: async () => ({ ...v1Body, version: { number: 3 } }) } as any;
      return { ok: true, status: 200, json: async () => v1Body } as any;
    });
    assert.ok(mismatched?.text.includes('limit 5'));
    for (const status of [401, 403, 500]) {
      const seen: string[] = [];
      const got = await historicalPage('123', 'v2', async (path) => {
        seen.push((path as unknown as { value: string }).value);
        return { ok: false, status, json: async () => ({}) } as any;
      });
      assert.equal(got, undefined);
      assert.equal(seen.length, 1);
    }
  });
  it('checks direct membership and assignee exclusion', () => {
    const actors = [{ actorUser: { accountId: 'b' } }, { actorUser: { accountId: 'a' } }, {}];
    assert.ok(directMember(actors, 'b', 'a'));
    for (const id of ['c', 'a', '']) assert.ok(!directMember(actors, id, 'a'));
  });
});
describe('Transition rule', () => {
  it('honors selected IDs and blocks pending edits', () => {
    assert.equal(scope(['1'], '2', {})?.result, true);
    assert.equal(scope(['1'], '1', { status: {} }), undefined);
    assert.equal(scope(['1'], '1', { assignee: null })?.result, false);
    assert.equal(scope([], '1', {})?.result, false);
  });
  it('fails closed on missing user context', async () =>
    assert.equal((await validateChange({})).result, false));
  it('blocks reopened evidence and allows a complete row', () => {
    const rows = demoRelease().rows;
    for (const row of rows) {
      const v = verdict(row);
      assert.equal(v.result, row.isAuditReady);
      if ('errorMessage' in v) assert.ok(v.errorMessage.length < 180);
    }
    assert.equal(verdict({ ...rows[5], verificationUnavailable: true }).result, false);
    assert.ok(timeline(rows[0]).some((e) => e.label.includes('returned to Done')));
  });
  it('records the return to Done across pages and shares status lookups', async () => {
    const history: { completedAt?: string } = {};
    const memo = new Map<string, boolean>();
    let calls = 0;
    for (let i = 0; i < 2; i++) {
      const date = await lastReopening(
        'T-1',
        '2025-01-01',
        async (startAt) => ({
          startAt,
          isLast: startAt === 1,
          values: [
            {
              created: startAt ? '2025-02-03' : '2025-02-02',
              items: [{ field: 'status', to: String(startAt) }],
            },
          ],
        }),
        async (id) => {
          calls++;
          return id === '1';
        },
        memo,
        history,
      );
      assert.ok(date?.startsWith('2025-02-02'));
      assert.ok(history.completedAt?.startsWith('2025-02-03'));
    }
    assert.equal(calls, 2);
  });
});
