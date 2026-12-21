import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { classify, digest, wording, Wording } from './wording';
import { historicalPage, contentRevision } from './revisions';
import type { JiraIssueRaw } from './jiraService';
import type { TestResult } from '../types';

export type Comparison = {
  test: string;
  source: string;
  from: string;
  to: string;
  token: string;
  state: 'material' | 'formatting' | 'review' | 'accepted' | 'unavailable' | 'truncated' | 'legacy';
  before?: string;
  after?: string;
  review?: Decision;
};
type Decision = {
  reviewer: string;
  reviewerName?: string;
  at: string;
  rationale: string;
  from: string;
  to: string;
  result: string;
  approval: string;
  source: string;
};
export function directMember(
  actors: { actorUser?: { accountId?: string } }[],
  id: string,
  assignee?: string,
) {
  return Boolean(id && id !== assignee && actors.some((a) => a.actorUser?.accountId === id));
}
export async function mayReview(project: string, role: string | undefined, id: string, assignee?: string) {
  if (!role || !/^\d+$/.test(role) || !id || id === assignee) return false;
  try {
    const response = await api.asApp().requestJira(route`/rest/api/3/project/${project}/role/${role}`);
    if (!response.ok) return false;
    return directMember((await response.json()).actors, id, assignee);
  } catch {
    return false;
  }
}
export function capture(current: Record<string, string>, details: Map<string, JiraIssueRaw>) {
  const out: Record<string, Wording> = {};
  for (const key of Object.keys(current)) {
    const issue = details.get(key);
    if (!issue) continue;
    const { summary, description } = issue.fields;
    if (contentRevision(summary, description) !== current[key])
      throw Error('Requirement changed. Refresh before testing.');
    out[key] = wording(summary, description);
  }
  return out;
}
export async function compare(
  key: string,
  test: string,
  result: TestResult,
  approval: string,
  current: Record<string, string>,
  details: Map<string, JiraIssueRaw>,
  includeText: boolean,
): Promise<Comparison[]> {
  const prior = result.requirements ?? {};
  const changes: Comparison[] = [];
  for (const source of new Set([...Object.keys(prior), ...Object.keys(current)])) {
    const from = prior[source] ?? '',
      to = current[source] ?? '';
    if (from === to) continue;
    const token = digest([key, test, result.id, approval, source, from, to, Object.entries(current).sort()]);
    const c: Comparison = { test, source, from, to, token, state: 'material' };
    changes.push(c);
    if (!from || !to) continue;
    const page = source.match(/^PAGE-(\d+)$/);
    let old: Wording | undefined, now: Wording | undefined;
    if (page) {
      [old, now] = await Promise.all([historicalPage(page[1], from), historicalPage(page[1], to)]);
      if (!old || !now) {
        c.state = 'unavailable';
        continue;
      }
    } else {
      old = result.wording?.[source];
      const issue = details.get(source);
      if (!old || !issue) {
        c.state = result.snapshotTruncated ? 'truncated' : 'legacy';
        continue;
      }
      now = wording(issue.fields.summary, issue.fields.description);
    }
    if (includeText) {
      c.before = old.text;
      c.after = now.text;
    }
    c.state = classify(old, now);
    if (c.state === 'review') {
      const review = await kvs.get<Decision>('equivalent:' + token);
      if (review) {
        c.state = 'accepted';
        if (includeText) c.review = review;
      }
    }
  }
  return changes;
}
export async function accept(
  c: Comparison,
  reviewer: string,
  rationale: string,
  result: string,
  approval: string,
  reviewerName?: string,
) {
  if (c.state !== 'review' || !reviewer || !rationale.trim() || rationale.length > 1200)
    throw Error('Refresh and provide a reason of 1–1200 characters.');
  const decision: Decision = {
    reviewer,
    ...(reviewerName ? { reviewerName } : {}),
    rationale: rationale.trim(),
    at: new Date().toISOString(),
    source: c.source,
    from: c.from,
    to: c.to,
    result,
    approval,
  };
  await kvs.set('equivalent:' + c.token, decision, { keyPolicy: 'FAIL_IF_EXISTS' });
}
