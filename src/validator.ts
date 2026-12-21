import { getIssueWithRemoteLinks, getCurrentUser } from './services/jiraService';
import { getProjectConfig } from './services/storageService';
import { evaluateIssueTraceability } from './services/traceabilityService';
import type { IssueTraceabilityReport } from './types';
type Event = {
  issue?: { key?: string };
  user?: { accountId?: string };
  modifiedFields?: Record<string, unknown>;
};
const deny = (errorMessage: string) => ({ result: false, errorMessage: errorMessage.slice(0, 179) });
const retry = () =>
  deny(
    'Check ProofDrift access and evidence history, then retry. Contact a project admin if the problem persists.',
  );
export function verdict(row: IssueTraceabilityReport) {
  if (row.verificationUnavailable) return retry();
  if (row.isAuditReady) return { result: true };
  if (!row.gates.requirement.passed)
    return deny('Link a requirement in ProofDrift before closing this change.');
  if (!row.gates.risk.passed)
    return deny('Record the risk assessment in ProofDrift before closing this change.');
  const t = row.gates.verification.artifacts.find((a) => a.decision !== 'Passed');
  if (t?.evidence?.pendingReview)
    return deny('Review changed requirements in the ProofDrift release matrix.');
  if (t) return deny('Retest ' + t.id + ' and get fresh QA approval before closing this change.');
  if (!row.gates.verification.passed)
    return deny('Link and complete a verification test, then record a Pass in ProofDrift.');
  return deny('Get fresh QA approval in ProofDrift before closing this change.');
}
export function scope(ids: string[] | undefined, type: string | undefined, fields: Event['modifiedFields']) {
  if (!ids?.length || !type)
    return deny('Configure protected issue type IDs in ProofDrift project settings before using this rule.');
  if (fields && 'issuetype' in fields) return deny('Save issue type changes separately and retry.');
  if (!ids.includes(type)) return { result: true };
  if (
    Object.keys(fields ?? {}).some(
      (k) => !['status', 'resolution', 'comment', 'updated', 'resolutiondate'].includes(k),
    )
  )
    return deny('Save edits separately before moving this change. Then retry the transition.');
}
async function evaluate(event: Event) {
  const key = event.issue?.key;
  if (!key || !event.user?.accountId) return retry();
  const [user, loaded] = await Promise.all([getCurrentUser(), getIssueWithRemoteLinks(key)]);
  if (user.accountId !== event.user.accountId || loaded.issue.key !== key) return retry();
  const config = await getProjectConfig(key.split('-')[0]);
  const early = scope(config.protectedTypeIds, loaded.issue.fields.issuetype?.id, event.modifiedFields);
  if (early) return early;
  return verdict(
    await evaluateIssueTraceability(key, {
      preloadedIssue: loaded.issue,
      preloadedConfig: config,
      readOnly: true,
    }),
  );
}
export async function validateChange(event: Event) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      evaluate(event),
      new Promise<ReturnType<typeof retry>>((resolve) => {
        timer = setTimeout(() => resolve(retry()), 15000);
      }),
    ]);
  } catch {
    return retry();
  } finally {
    clearTimeout(timer);
  }
}
