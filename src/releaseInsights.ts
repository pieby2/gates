import type { IssueTraceabilityReport as Row, ReleaseTraceabilityMatrix, RiskLevel } from './types';

const labels = {requirement: 'Requirements', risk: 'Risk assessments', verification: 'Verification', qaSignOff: 'QA approvals'};
const levels: RiskLevel[] = ['Critical', 'High', 'Medium', 'Low'];

export function nextActions(row: Row) {
  const { requirement, risk, verification, qaSignOff } = row.gates;
  const steps: string[] = [];
  if (!requirement.passed) steps.push('Link a requirement');
  if (!risk.passed) steps.push(row.riskAssessment ? 'Complete the risk mitigation' : 'Record risk');
  if (!verification.passed) steps.push(row.verificationUnavailable ? 'Retry Jira verification' :
    verification.artifacts.length ? verification.detail : 'Create and run a verification test');
  if (!qaSignOff.passed) steps.push(row.sealInvalidated ? 'Obtain fresh QA approval' : 'Obtain QA approval');
  return steps;
}

export function releaseInsights({rows}: ReleaseTraceabilityMatrix) {
  const gates = (Object.keys(labels) as (keyof typeof labels)[]).map(key => ({
    key, label: labels[key], passed: rows.filter(row => row.gates[key].passed).length,
  }));
  const risks = levels.map(level => ({level, count: rows.filter(r => r.riskAssessment?.level === level).length}));
  const blockers = rows.filter(r => !r.isAuditReady).map(r => ({
    issueKey: r.issueKey, url: r.issueUrl, risk: r.riskAssessment?.level ?? 'Unassessed',
    steps: nextActions(r), invalidated: r.sealInvalidated,
    reopened: r.gates.verification.artifacts.filter(t => t.evidence?.reopenedAt)
      .map(t => ({test: t.id, at: t.evidence?.reopenedAt})),
  }));
  const rank = (risk: string) => levels.findIndex(level => level === risk);
  blockers.sort((a,b) => Number(b.invalidated) - Number(a.invalidated) ||
    rank(a.risk) - rank(b.risk) || a.steps.length - b.steps.length || a.issueKey.localeCompare(b.issueKey));
  return {
    decision: !rows.length ? 'NO DATA' : blockers.length ? 'NO-GO' : 'GO',
    scope: 'Visible issues and four evidence checks only. No certification or release authorization.',
    simulations: rows.filter(r=>r.qaSignOff?.selfSignOffOverride || /^SIMULATION ONLY/i.test(r.qaSignOff?.rationale ?? '')).map(r=>r.issueKey),
    gates, risks, unassessed: rows.filter(r => !r.riskAssessment).length, blockers,
    invalidated: blockers.filter(b => b.invalidated).map(b => b.issueKey),
    fewestStepsFirst: [...blockers].sort((a,b) => a.steps.length - b.steps.length).map(b => b.issueKey),
  };
}

export function timeline(row: Row) {
  const events: {at:string; label:string; kind:'success'|'removed'|'default'}[] = [];
  const risk = row.riskAssessment;
  if (risk) events.push({at:risk.assessedAt, label:'Risk assessed · ' + risk.level, kind:'default'});
  for (const t of row.gates.verification.artifacts) {
    const current = t.evidence?.result;
    if (!current) continue;
    for (const entry of [{...current, completedAt:t.evidence?.completedAt, reopenedAt:t.evidence?.reopenedAt}, ...(current.recent ?? [])]) {
      events.push({at:entry.recordedAt, label:t.id + ' · ' + entry.outcome + ' · ' + entry.tester,
        kind:entry.outcome === 'Pass' ? 'success' : 'removed'});
      if(entry.completedAt)events.push({at:entry.completedAt,label:t.id+' returned to Done',kind:'default'});
      if (entry.reopenedAt) events.push({at:entry.reopenedAt,label:t.id + ' reopened · retest required',kind:'removed'});
    }
  }
  const qa = row.qaSignOff;
  if (qa) {
    for (const item of [qa, ...(qa.previous ?? [])]) {
      events.push({at:item.signedAt,label:(item.selfSignOffOverride ? 'Demo override' : 'QA signed') + ' · ' + item.signedByName,kind:'default'});
      if (item.invalidatedAt) events.push({at:item.invalidatedAt,label:'Approval invalidated',kind:'removed'});
    }
  }
  return events.sort((a,b) => Date.parse(a.at)-Date.parse(b.at));
}
