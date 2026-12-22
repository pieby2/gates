import { kvs } from '@forge/kvs';
import { randomUUID } from 'node:crypto';
import { revisions, historicalPage } from './revisions';
import { digest, Wording } from './wording';
import type { Comparison } from './review';
import { deltaCases, boundaries, gaps, parseGit, reviewSummary } from '../reviewer';
import { evaluateIssueTraceability } from './traceabilityService';
import { requirePermission } from './jiraService';

export async function inspectEvidence(key: string) {
  if (typeof key !== 'string' || !/^([A-Z][A-Z0-9_]*)-\d+$/.test(key)) throw Error('Specify a Jira key.');
  const comparisons: Comparison[] = [];
  const words: Record<string, Wording> = {};
  const row = await evaluateIssueTraceability(key, { readOnly: true, capture: words, comparisons });
  if (row.verificationTask) throw Error('Review the parent change instead of the verification task.');
  if (row.issueKey !== key || row.verificationUnavailable)
    throw Error('Cannot verify evidence. Check linked records and retry.');
  const links = revisions(row.gates.requirement.artifacts);
  for (const [id, v] of Object.entries(links)) {
    if (!/^PAGE-\d+$/.test(id)) continue;
    const body = await historicalPage(id.slice(5), v);
    if (!body) throw Error('Cannot verify page wording. Retry after restoring access.');
    words[id] = body;
  }
  const plans = Object.entries(words).flatMap(([source, w]) => {
    const candidates = boundaries(w.text);
    if (!candidates.length) return [];
    return row.gates.verification.artifacts.map((t) => {
      const checks = deltaCases(
        candidates,
        comparisons.find((c) => c.test === t.id && c.source === source)?.before,
      );
      return {
        source,
        version: links[source],
        test: t.id,
        checks,
        missing: gaps(t.evidence?.result?.notes ?? '', checks),
      };
    });
  });
  return {
    ...reviewSummary(row),
    plans,
    token: digest([key, row.evidenceVersion, links, plans]),
    advice:
      'Review suggestions only. Missing wording in notes does not prove missing execution. Confirm expected behavior and units before testing.',
  };
}
export async function reviewAction(data: {
  issueKey: string;
  action?: string;
  raw?: string;
  token?: string;
  test?: string;
}) {
  const { issueKey: key, action, token, test } = data;
  if (action === 'import') {
    await requirePermission(key.split('-')[0], true);
    const row = await evaluateIssueTraceability(key, { readOnly: true });
    if (!token || row.evidenceVersion !== token || row.issueKey !== key || row.verificationUnavailable)
      throw Error('Refresh this change before importing.');
    const review = parseGit(data.raw ?? '', Object.keys(revisions(row.gates.requirement.artifacts)));
    if (row.gitReview?.head === review.head) throw Error('Commit already imported.');
    await kvs.set('pd-git:' + key, { ...review, id: randomUUID(), at: new Date().toISOString() });
    return { saved: true };
  }
  const evidence = await inspectEvidence(key);
  if (action === 'attach') {
    if (!test || !evidence.plans.some((p) => p.test === test) || token !== evidence.token)
      throw Error('Review the latest suggestions first.');
    await requirePermission(test);
    await kvs.set('pd-plan:' + test, { key, token });
    return { saved: true };
  }
  return evidence;
}
export async function linkedChecklist(test: string) {
  const link = await kvs.get<{ key: string; token: string }>('pd-plan:' + test);
  if (!link) return null;
  const current = await inspectEvidence(link.key);
  const plans = current.plans.filter((p) => p.test === test);
  if (!plans.length || link.token !== current.token) return { stale: true };
  return { issueKey: link.key, plans };
}
export async function reviewerTool(payload: any) {
  try {
    return await inspectEvidence(
      String(payload?.issueKey ?? payload?.inputs?.issueKey ?? '')
        .trim()
        .toUpperCase(),
    );
  } catch (e) {
    if (e instanceof Error && e.message.includes('parent change'))
      return {
        decision: 'TEST_ONLY',
        reason:
          'No change score for a verification task. Use the change key in the question for readiness and test plans.',
      };
    return {
      decision: 'UNAVAILABLE',
      reason: 'Check issue key, permissions and evidence history. Retry before closure.',
    };
  }
}
export async function freshness(payload: any) {
  const result = await reviewerTool(payload);
  if (!('plans' in result)) return result;
  const { plans, token, ...summary } = result;
  return summary;
}
export async function explain(payload: any) {
  const result = await reviewerTool(payload);
  if (!('plans' in result)) return result;
  const { token, ...summary } = result;
  return summary;
}
export async function retests(payload: any) {
  const result = await reviewerTool(payload);
  if (!('plans' in result)) return result;
  return {
    issueKey: result.issueKey,
    decision: result.decision,
    tests: result.tests,
    plans: result.plans,
    advice: result.advice,
  };
}
