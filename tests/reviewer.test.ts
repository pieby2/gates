import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundaries, gaps, parseGit } from '../src/reviewer';
const { scan } = require(process.cwd() + '/scripts/proofdrift.cjs');
test('extracts explicit integer cases without inventing adjacent behavior', () => {
  const checks = boundaries('Fictional test only. Accept 5. Reject 6 and display a warning.');
  assert.deepEqual(checks, [
    { input: 5, expected: 'Accept' },
    { input: 6, expected: 'Reject' },
  ]);
  assert.deepEqual(gaps('Accepted 5 and rejected 6', checks), []);
  assert.deepEqual(gaps('Accepted 5', checks), [checks[1]]);
  for (const text of [
    'Do not reject 6',
    'reject 6 mg',
    'reject 6.5',
    'reject 6 unless allowed',
    'reject 5 and accept 5',
  ])
    assert.deepEqual(boundaries(text), []);
  assert.equal(boundaries('Integer input. Reject >= 7')[0].expected, 'Confirm');
});
test('accepts only linked Git reports and rejects invalid findings', () => {
  const r = {
    requirement: 'A-1',
    base: 'a'.repeat(40),
    head: 'b'.repeat(40),
    findings: [{ file: 't.js', line: 2, kind: 'test-disabled' }],
  };
  assert.deepEqual(parseGit(JSON.stringify(r), ['A-1']), r);
  assert.throws(() => parseGit(JSON.stringify(r), ['A-2']));
  assert.throws(() => parseGit(JSON.stringify({ ...r, findings: [] }), ['A-1']));
});
const original = "test('limit',()=>{expect(x).toBeLessThanOrEqual(5);})";
for (const [kind, next] of Object.entries({
  'test-disabled': original.replace('test(', 'test.skip('),
  'test-removed': '',
  'assertion-inactive': original.replace('{', '{/*').replace(';}', ';*/}'),
  'assertion-removed': "test('limit',()=>{})",
  'tolerance-widened': original.replace('5', '10'),
  'assertion-changed': original.replace('5', '4'),
}))
  test(kind, () => assert.ok(scan('test.ts', original, next).some((f: any) => f.kind === kind)));
test('no changes on identical test and reject unparseable source', () => {
  assert.deepEqual(scan('t.js', original, original), []);
  assert.throws(() => scan('t.js', original, 'assert('));
});

import { deltaCases, repeatedRationales } from '../src/reviewer';
test('changed boundaries are first and retired values require confirmation', () => {
  assert.deepEqual(deltaCases(boundaries('Accept 5. Reject 7.'), 'Accept 5. Reject 6.'), [
    { input: 6, expected: 'Confirm', changed: true },
    { input: 7, expected: 'Reject', changed: true },
    { input: 5, expected: 'Accept', changed: false },
  ]);
});
test('identical rationale warning only groups visible matching justifications', () => {
  const rows = ['Tested all boundary cases', 'tested ALL  boundary cases', 'different explanation'].map(
    (rationale, i) => ({ issueKey: 'T-' + i, qaSignOff: { rationale } }),
  );
  assert.deepEqual(repeatedRationales(rows as any), [['T-0', 'T-1']]);
});
