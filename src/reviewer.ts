import type { IssueTraceabilityReport } from './types';
export type GitReview = {
  requirement: string;
  base: string;
  head: string;
  findings: { file: string; kind: string; line: number }[];
};
export type ImportedReview = GitReview & { id: string; at: string };
export function parseGit(raw: string, allowed: string[]): GitReview {
  if (typeof raw !== 'string' || raw.length > 16000) throw Error('Use a report of at most 16 KB.');
  const { base, head, requirement, findings } = JSON.parse(raw);
  if (
    !allowed.includes(requirement) ||
    ![base, head].every((s) => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s)) ||
    base === head ||
    !Array.isArray(findings) ||
    !findings.length ||
    findings.length > 50
  )
    throw Error('Expected linked requirement, two commits and 1–50 findings.');
  return {
    requirement,
    base,
    head,
    findings: findings.map(({ file, kind, line }) => {
      if (
        typeof file !== 'string' ||
        !/^[\w./-]{1,180}$/.test(file) ||
        !Number.isSafeInteger(line) ||
        line < 1 ||
        ![
          'assertion-changed',
          'assertion-removed',
          'assertion-inactive',
          'test-removed',
          'test-disabled',
          'tolerance-widened',
          'implementation-changed',
          'mapping-changed',
        ].includes(kind)
      )
        throw Error('Invalid Git finding.');
      return { file, kind, line };
    }),
  };
}
export type Check = { input: number; expected: 'Accept' | 'Reject' | 'Confirm' };
export function boundaries(text: string): Check[] {
  // Only explicitly stated integer rules can imply neighbouring outcomes.
  const rules = [...text.matchAll(/\b(reject|accept)\s*(>=|<=|>|<|≥|≤|=)?\s*(-?\d{1,8})(?![\w.,]\d|\w)/gi)];
  const results = new Map<number, Check['expected']>();
  for (const [, verb, op, n] of rules) {
    const k = Number(n),
      expected = verb.toLowerCase() === 'reject' ? 'Reject' : 'Accept';
    if (results.has(k) && !op && results.get(k) !== expected) return [];
    if (!op || op === '=') results.set(k, expected);
    else if (/\bintegers?\b/i.test(text) && rules.length === 1 && expected === 'Reject') {
      for (const x of [k - 1, k, k + 1]) {
        const hits = op === '>' ? x > k : op === '<' ? x < k : op === '≥' || op === '>=' ? x >= k : x <= k;
        results.set(x, hits ? 'Reject' : 'Confirm');
      }
    }
  }
  if (/\b(accept|reject)\s*-?\d+\s*(to|through|[-–])\s*\d/i.test(text)) return [];
  if (
    !results.size ||
    results.size > 12 ||
    /\b(not|except|unless|never|no)\b/i.test(text) ||
    /\d\s*(?:mg|ml|kg|mm|g|%|°)|\d[.,]\d/i.test(text)
  )
    return [];
  return [...results].sort(([a], [b]) => a - b).map(([input, expected]) => ({ input, expected }));
}
export function gaps(notes: string, checks: Check[]) {
  return checks.filter(
    (c) =>
      c.expected === 'Confirm' ||
      !new RegExp('\\b' + c.expected + '(?:ed|s)?\\s*[:=]?\\s*' + c.input + '(?![\\w.]\\d|\\w)', 'i').test(
        notes,
      ),
  );
}
export function reviewSummary(row: IssueTraceabilityReport) {
  return {
    issueKey: row.issueKey,
    decision: row.verificationUnavailable ? 'UNAVAILABLE' : row.isAuditReady ? 'READY' : 'BLOCKED',
    readiness: row.readinessScore,
    scope:
      'Visible Jira evidence only. Imported Git findings are user supplied. Commit provenance is unverified. No merge authorization.',
    evaluatedAt: row.evaluatedAt,
    git: row.gitReview ?? null,
    blockers: Object.values(row.gates)
      .filter((g) => !g.passed)
      .map((g) => g.detail),
    tests: row.gates.verification.artifacts.map((t) => ({
      key: t.id,
      decision: t.decision,
      reopenedAt: t.evidence?.reopenedAt,
    })),
  };
}

export function deltaCases(current: Check[], before?: string) {
  if (!before) return current;
  const prior = boundaries(before);
  if (!prior.length) return current;
  const next = current.map((c) => ({
    ...c,
    changed: !prior.some((p) => p.input === c.input && p.expected === c.expected),
  }));
  for (const old of prior)
    if (!next.some((c) => c.input === old.input))
      next.push({ input: old.input, expected: 'Confirm', changed: true });
  return next.sort((a, b) => Number(b.changed) - Number(a.changed) || a.input - b.input);
}
export function repeatedRationales(rows: IssueTraceabilityReport[]) {
  const seen = new Map<string, string[]>();
  for (const row of rows) {
    const text = row.qaSignOff?.rationale?.trim().toLowerCase().replace(/\s+/g, ' ');
    if (text && text.length >= 16) seen.set(text, [...(seen.get(text) ?? []), row.issueKey]);
  }
  return [...seen.values()].filter((keys) => keys.length > 1);
}
