import { gitReviewFor } from './storageService';

import { capture, compare, Comparison } from './review';
import type { Wording } from './wording';
import { contentRevision, difference, pageId, pageRevision, revisions } from './revisions';
import { randomUUID } from 'node:crypto';
import { lastReopening } from './jiraService';
import { latestResult, invalidation, invalidate } from './storageService';
import { TestEvidence } from '../types';
import {
  GateItem,
  IssueTraceabilityReport,
  LinkedArtifact,
  ProjectComplianceConfig,
  QaSignOff,
  ReleaseTraceabilityMatrix,
  RiskAssessment,
  RiskLevel,
} from '../types';
import { computeEvidenceFingerprint, formatShortSeal } from './auditHashService';
import {
  browserOrigin,
  extractSiteOrigin,
  getCurrentUser,
  getIssuesDetailsByKeys,
  getIssueRemoteLinks,
  getIssueWithRemoteLinks,
  JiraIssueRaw,
  JiraRemoteLinkRaw,
  postAuditComment,
  searchReleaseIssues,
} from './jiraService';
import {
  getLatestSnapshot,
  getProjectConfig,
  getQaSignOff,
  getRiskAssessment,
  saveQaSignOff,
  saveRiskAssessment,
} from './storageService';

const REQUIREMENT_ISSUE_TYPES = new Set(['requirement', 'epic', 'story']);
const VERIFICATION_ISSUE_TYPES = new Set(['test', 'verification', 'qa test', 'test case']);

function normalizeStatusCategory(key?: string): 'new' | 'indeterminate' | 'done' {
  if (key === 'done') return 'done';
  if (key === 'indeterminate') return 'indeterminate';
  return 'new';
}

export function calculateRiskLevel(score: number): RiskLevel {
  if (score <= 4) return 'Low';
  if (score <= 9) return 'Medium';
  if (score <= 15) return 'High';
  return 'Critical';
}

function isConfluenceRemoteLink(link: JiraRemoteLinkRaw): boolean {
  const appType = link.application?.type?.toLowerCase() ?? '';
  const url = link.object?.url?.toLowerCase() ?? '';
  return appType === 'com.atlassian.confluence' || url.includes('/wiki/spaces/');
}

function buildIssueUrl(siteOrigin: string, key: string): string {
  return siteOrigin ? `${siteOrigin}/browse/${key}` : `/browse/${key}`;
}

export interface IssueEvaluationInputs {
  pageVersions?: Map<string, string>;
  trackRevisions?: boolean;
  evidence?: Map<string, TestEvidence>;
  revoked?: string;
  incomplete?: boolean;
  issue: JiraIssueRaw;
  remoteLinks: JiraRemoteLinkRaw[];
  detailsMap: Map<string, JiraIssueRaw>;
  config: ProjectComplianceConfig;
  riskAssessment: RiskAssessment | null;
  qaSignOff: QaSignOff | null;
}

export function evaluateIssueFromData(inputs: IssueEvaluationInputs): IssueTraceabilityReport {
  const { issue, remoteLinks, detailsMap, config, riskAssessment, qaSignOff } = inputs;
  const siteOrigin = extractSiteOrigin(issue.self);

  // Collect all linked issue keys (issuelinks + subtasks)
  const linkedRefsMap = new Map<
    string,
    {
      key: string;
      summary?: string;
      issueTypeName?: string;
      statusName?: string;
      statusCategoryKey?: string;
    }
  >();

  for (const link of issue.fields.issuelinks ?? []) {
    const target = link.outwardIssue ?? link.inwardIssue;
    if (target?.key) {
      linkedRefsMap.set(target.key, {
        key: target.key,
        summary: target.fields?.summary,
        issueTypeName: target.fields?.issuetype?.name,
        statusName: target.fields?.status?.name,
        statusCategoryKey: target.fields?.status?.statusCategory?.key,
      });
    }
  }

  for (const sub of issue.fields.subtasks ?? []) {
    if (sub.key) {
      linkedRefsMap.set(sub.key, {
        key: sub.key,
        summary: sub.fields?.summary,
        issueTypeName: sub.fields?.issuetype?.name,
        statusName: sub.fields?.status?.name,
        statusCategoryKey: sub.fields?.status?.statusCategory?.key,
      });
    }
  }

  // Gate 1: Requirement Spec Linked
  const requirementArtifacts: LinkedArtifact[] = [];

  for (const rl of remoteLinks) {
    if (isConfluenceRemoteLink(rl) && rl.object?.url) {
      requirementArtifacts.push({
        id: String(rl.id),
        sourceKey: 'PAGE-' + (pageId(rl.object.url) ?? rl.id),
        revision: inputs.pageVersions?.get(rl.object.url),
        title: rl.object.title || rl.object.url,
        url: rl.object.url,
      });
    }
  }

  for (const ref of linkedRefsMap.values()) {
    const full = detailsMap.get(ref.key);
    const issueTypeName = full?.fields.issuetype?.name ?? ref.issueTypeName ?? '';
    if (REQUIREMENT_ISSUE_TYPES.has(issueTypeName.toLowerCase())) {
      const statusName = full?.fields.status?.name ?? ref.statusName;
      const statusCategory = normalizeStatusCategory(
        full?.fields.status?.statusCategory?.key ?? ref.statusCategoryKey,
      );
      requirementArtifacts.push({
        id: ref.key,
        revision:
          full && inputs.trackRevisions
            ? contentRevision(full.fields.summary, full.fields.description)
            : undefined,
        title: `${ref.key}: ${full?.fields.summary ?? ref.summary ?? issueTypeName}`,
        url: buildIssueUrl(siteOrigin, ref.key),
        status: statusName,
        statusCategory,
      });
    }
  }

  const gate1Passed = requirementArtifacts.length > 0;
  const gate1: GateItem = {
    id: 'requirement',
    label: 'Requirement Spec Linked',
    passed: gate1Passed,
    detail: gate1Passed
      ? `${requirementArtifacts.length} linked requirement artifact(s)`
      : 'Link a Confluence requirement page or Requirement/Story/Epic issue',
    artifacts: requirementArtifacts,
  };

  // Gate 2: Risk Assessment Recorded
  let gate2Passed = false;
  let gate2Detail = 'No risk assessment recorded';

  if (riskAssessment) {
    const isHighOrCritical = riskAssessment.level === 'High' || riskAssessment.level === 'Critical';
    const hasValidMitigation = riskAssessment.mitigationSummary.trim().length >= 10;

    if (isHighOrCritical && !hasValidMitigation) {
      gate2Passed = false;
      gate2Detail = `${riskAssessment.level} (${riskAssessment.score}/25) — Mitigation summary must be at least 10 characters`;
    } else {
      gate2Passed = true;
      gate2Detail = `${riskAssessment.level} (${riskAssessment.score}/25) — Assessed by ${riskAssessment.assessedByName}`;
    }
  }

  const gate2: GateItem = {
    id: 'risk',
    label: 'Risk Assessment Recorded',
    passed: gate2Passed,
    detail: gate2Detail,
    artifacts: [],
  };

  // Gate 3: Verification / Test Evidence Passed
  const configuredVerificationLabel = (config.verificationLabel || 'verification-test').toLowerCase();
  const configuredVerificationType = (config.verificationIssueType || 'Task').toLowerCase();
  const verificationArtifacts: LinkedArtifact[] = [];

  for (const ref of linkedRefsMap.values()) {
    const full = detailsMap.get(ref.key);
    const labels = (full?.fields.labels ?? []).map((l) => l.toLowerCase());
    const issueTypeName = (full?.fields.issuetype?.name ?? ref.issueTypeName ?? '').toLowerCase();

    const hasVerificationLabel =
      labels.includes(configuredVerificationLabel) || labels.includes('verification-test');
    const hasVerificationIssueType =
      VERIFICATION_ISSUE_TYPES.has(issueTypeName) ||
      (configuredVerificationType !== 'task' && issueTypeName === configuredVerificationType);

    if (hasVerificationLabel || hasVerificationIssueType) {
      const statusName = full?.fields.status?.name ?? ref.statusName ?? 'Unknown';
      const statusCategory = normalizeStatusCategory(
        full?.fields.status?.statusCategory?.key ?? ref.statusCategoryKey,
      );
      verificationArtifacts.push({
        id: ref.key,
        title: `${ref.key}: ${full?.fields.summary ?? ref.summary ?? 'Verification Task'}`,
        url: buildIssueUrl(siteOrigin, ref.key),
        status: statusName,
        statusCategory,
      });
    }
  }

  const currentRevisions = revisions(requirementArtifacts);
  let passedCount = 0;
  let unavailable = Boolean(inputs.incomplete);
  for (const test of verificationArtifacts) {
    const evidence = inputs.evidence?.get(test.id);
    test.evidence = evidence;
    const result = evidence?.result;
    if (inputs.incomplete || evidence?.unavailable) {
      unavailable = true;
      test.decision = 'Verification unavailable. Retry after checking Jira access.';
    } else if (evidence?.reopenedAt) {
      test.decision = 'Reopened ' + evidence.reopenedAt + '. Retest and record a new Pass.';
    } else if (result?.outcome === 'Fail') {
      test.decision = 'Failed. Resolve the failure and retest.';
    } else if (evidence?.pendingReview) {
      test.decision = 'Requirement wording changed. Request QA review.';
    } else if (
      inputs.trackRevisions &&
      result &&
      !evidence?.equivalent &&
      (evidence?.revisionChange || difference(result.requirements, currentRevisions))
    ) {
      test.evidence = {
        ...evidence,
        revisionChange: evidence?.revisionChange || difference(result.requirements, currentRevisions),
      };
      test.decision = test.evidence.revisionChange + '. Retest against the current evidence.';
    } else if (test.statusCategory !== 'done') {
      test.decision = 'Complete the test and record a Pass.';
    } else if (result?.outcome !== 'Pass') {
      test.decision = 'Record a test result.';
    } else {
      test.decision = 'Passed';
      passedCount++;
    }
  }
  const allTestsDone = !unavailable && passedCount > 0 && passedCount === verificationArtifacts.length;
  const gate3Detail = inputs.incomplete
    ? 'Verification unavailable. Check linked issues and canonical Confluence page URLs, then retry.'
    : !verificationArtifacts.length
      ? 'No linked verification test tickets found'
      : allTestsDone
        ? passedCount + ' test(s) passed'
        : verificationArtifacts
            .filter((t) => t.decision !== 'Passed')
            .map((t) => t.id + ' · ' + t.decision)
            .join(' | ');

  const gate3: GateItem = {
    id: 'verification',
    label: 'Verification Evidence Passed',
    passed: allTestsDone,
    detail: gate3Detail,
    artifacts: verificationArtifacts,
  };

  // Gate 4: Independent QA Sign-Off + SHA-256 Tamper-Evident Check
  const currentFingerprint = computeEvidenceFingerprint({
    issueKey: issue.key,
    requirementArtifacts,
    riskAssessment,
    verificationArtifacts,
  });

  const assigneeAccountId = issue.fields.assignee?.accountId;
  let sealInvalidated = false;
  let gate4Passed = false;
  let gate4Detail = 'Awaiting independent QA sign-off';

  if (qaSignOff) {
    const canCompare =
      verificationArtifacts.length > 0 &&
      verificationArtifacts.every(
        (t) => t.evidence?.result && !t.evidence.revisionChange && !t.evidence.reopenedAt,
      );
    const baseline = qaSignOff.requirements ?? verificationArtifacts[0]?.evidence?.result?.requirements;
    const priorFingerprint =
      canCompare &&
      baseline &&
      verificationArtifacts.some((t) => t.evidence?.equivalent || t.evidence?.pendingReview)
        ? computeEvidenceFingerprint({
            issueKey: issue.key,
            riskAssessment,
            verificationArtifacts,
            requirementArtifacts: requirementArtifacts.map((a) => ({
              ...a,
              revision: baseline[a.sourceKey ?? a.id],
            })),
          })
        : undefined;
    sealInvalidated =
      Boolean(inputs.revoked) ||
      (!unavailable &&
        ((qaSignOff.evidenceFingerprint !== currentFingerprint &&
          qaSignOff.evidenceFingerprint !== priorFingerprint) ||
          verificationArtifacts.some((t) => t.evidence?.reopenedAt || t.evidence?.revisionChange)));
    const isSelfApproved = Boolean(assigneeAccountId) && qaSignOff.signedByAccountId === assigneeAccountId;
    const segregationViolation =
      config.enforceSegregationOfDuties && (isSelfApproved || qaSignOff.selfSignOffOverride);

    if (sealInvalidated) {
      gate4Passed = false;
      gate4Detail = inputs.revoked || 'Evidence changed after QA sign-off. Fresh approval required.';
    } else if (unavailable) {
      gate4Detail = 'Verification unavailable. Approval preserved pending retry.';
    } else if (!allTestsDone || !gate1Passed || !gate2Passed) {
      gate4Detail = 'Complete gates 1–3 before approval.';
    } else if (segregationViolation) {
      gate4Passed = false;
      gate4Detail = 'Blocked by Segregation of Duties: assignee cannot self-approve this change.';
    } else {
      gate4Passed = true;
      const overrideLabel = qaSignOff.selfSignOffOverride ? ' (Solo Demo Override)' : '';
      gate4Detail = `Signed by ${qaSignOff.signedByName}${overrideLabel} — SHA-256: ${formatShortSeal(qaSignOff.evidenceFingerprint)}...`;
    }
  } else if (!gate1Passed || !gate2Passed || !gate3.passed) {
    gate4Detail = 'Complete Gates 1–3 before recording QA sign-off';
  }

  const gate4: GateItem = {
    id: 'qa_signoff',
    label: 'Independent QA Sign-Off',
    passed: gate4Passed,
    detail: gate4Detail,
    artifacts: [],
  };

  const passedGatesCount = [gate1Passed, gate2Passed, allTestsDone, gate4Passed].filter(Boolean).length;
  const readinessScore = passedGatesCount * 25;
  const isAuditReady = readinessScore === 100 && !sealInvalidated;

  return {
    issueKey: issue.key,
    verificationTask:
      issue.fields.labels?.some((label) =>
        [configuredVerificationLabel, 'verification-test'].includes(label.toLowerCase()),
      ) || VERIFICATION_ISSUE_TYPES.has((issue.fields.issuetype?.name ?? '').toLowerCase()),
    summary: issue.fields.summary,
    issueType: issue.fields.issuetype?.name ?? 'Issue',
    status: issue.fields.status?.name ?? 'Unknown',
    assigneeAccountId,
    assigneeName: issue.fields.assignee?.displayName ?? 'Unassigned',
    fixVersions: (issue.fields.fixVersions ?? []).map((v) => v.name),
    readinessScore,
    isAuditReady,
    sealInvalidated,
    gates: {
      requirement: gate1,
      risk: gate2,
      verification: gate3,
      qaSignOff: gate4,
    },
    riskAssessment,
    qaSignOff,
    issueUrl: buildIssueUrl(siteOrigin, issue.key),
    verificationUnavailable: unavailable,
    evidenceVersion: currentFingerprint,
    evaluatedAt: new Date().toISOString(),
  };
}

export async function evaluateIssueTraceability(
  issueKey: string,
  options?: {
    readOnly?: boolean;
    capture?: Record<string, Wording>;
    comparisons?: Comparison[];
    statuses?: Map<string, boolean>;
    preloadedIssue?: JiraIssueRaw;
    browserBase?: string;
    preloadedConfig?: ProjectComplianceConfig;
  },
): Promise<IssueTraceabilityReport> {
  const normalizedKey = issueKey.trim().toUpperCase();

  let issue: JiraIssueRaw;
  let remoteLinks: JiraRemoteLinkRaw[];

  if (options?.preloadedIssue) {
    issue = options.preloadedIssue;
    remoteLinks = await getIssueRemoteLinks(normalizedKey);
  } else {
    const fetched = await getIssueWithRemoteLinks(normalizedKey);
    issue = fetched.issue;
    remoteLinks = fetched.remoteLinks;
  }

  const projectKey = issue.fields.project?.key ?? normalizedKey.split('-')[0] ?? '';

  const [config, riskAssessment, qaSignOff, gitReview] = await Promise.all([
    options?.preloadedConfig ? Promise.resolve(options.preloadedConfig) : getProjectConfig(projectKey),
    getRiskAssessment(normalizedKey),
    getQaSignOff(normalizedKey),
    gitReviewFor(normalizedKey),
  ]);

  const linkedKeys: string[] = [];
  for (const link of issue.fields.issuelinks ?? []) {
    const target = link.outwardIssue ?? link.inwardIssue;
    if (target?.key) linkedKeys.push(target.key);
  }
  for (const sub of issue.fields.subtasks ?? []) {
    if (sub.key) linkedKeys.push(sub.key);
  }

  const [detailsMap, browserBase] = await Promise.all([
    getIssuesDetailsByKeys(linkedKeys),
    options?.browserBase ?? browserOrigin(issue.self),
  ]);

  let incomplete = linkedKeys.some((key) => !detailsMap.has(key));
  const pageVersions = new Map<string, string>();
  for (const link of remoteLinks.filter(isConfluenceRemoteLink)) {
    const url = link.object?.url;
    if (!url) continue;
    const id = pageId(url);
    const revision = id && extractSiteOrigin(url) === browserBase ? await pageRevision(id) : undefined;
    if (revision) pageVersions.set(url, revision);
    else incomplete = true;
  }
  const base = {
    issue,
    remoteLinks,
    detailsMap,
    config,
    riskAssessment,
    qaSignOff,
    incomplete,
    pageVersions,
    trackRevisions: true,
  };
  const testsReport = evaluateIssueFromData(base);
  const current = revisions(testsReport.gates.requirement.artifacts);
  if (options?.capture && !incomplete) Object.assign(options.capture, capture(current, detailsMap));
  const statuses = options?.statuses ?? new Map<string, boolean>();
  const tests = testsReport.gates.verification.artifacts;
  const evidence = new Map<string, TestEvidence>();
  for (const test of tests) {
    if (incomplete) continue;
    const result = await latestResult(normalizedKey, test.id);
    if (!result) continue;
    const { wording: privateSnapshot, ...safe } = result;
    const item: TestEvidence = { result: safe };
    evidence.set(test.id, item);
    if (result.outcome !== 'Pass') continue;
    const revisionKey = 'revision:' + result.id;
    item.revisionChange = await invalidation(revisionKey);
    if (gitReview && result.gitReviewId !== gitReview.id)
      item.revisionChange = 'Repository changed at ' + gitReview.head.slice(0, 8);
    const changed = difference(result.requirements, current);
    if (changed) {
      const changes = await compare(
        normalizedKey,
        test.id,
        result,
        qaSignOff?.reviewOrigin ?? qaSignOff?.id ?? '',
        current,
        detailsMap,
        Boolean(options?.comparisons),
      );
      options?.comparisons?.push(...changes);
      if (changes.some((c) => c.state === 'unavailable')) item.unavailable = true;
      else if (!item.revisionChange) {
        if (
          !changes.length ||
          changes.some((c) => c.state === 'material' || c.state === 'truncated' || c.state === 'legacy')
        ) {
          item.revisionChange = changed;
          if (!options?.readOnly) await invalidate(revisionKey, changed);
        } else if (changes.some((c) => c.state === 'review')) item.pendingReview = true;
        else item.equivalent = true;
      }
    }
    item.reopenedAt = await invalidation(result.id);
    if (!incomplete) {
      try {
        const observed = await lastReopening(
          test.id,
          result.recordedAt,
          undefined,
          undefined,
          statuses,
          item,
        );
        if (!options?.readOnly && observed && !item.reopenedAt) await invalidate(result.id, observed);
        item.reopenedAt = observed ?? item.reopenedAt;
        if (!item.reopenedAt && test.statusCategory !== 'done') item.unavailable = true;
      } catch {
        item.unavailable = true;
      }
    }
  }
  const revoked = qaSignOff?.id ? await invalidation(qaSignOff.id) : undefined;
  const report = evaluateIssueFromData({
    ...base,
    evidence,
    revoked: revoked ? 'Evidence changed. Fresh approval required.' : undefined,
  });
  if (gitReview) {
    report.gitReview = gitReview;
    report.evidenceVersion += ':' + gitReview.id;
  }
  if (report.sealInvalidated && qaSignOff?.id) {
    const at = revoked ?? report.evaluatedAt;
    if (!options?.readOnly && !revoked) await invalidate(qaSignOff.id, at);
    if (Number.isFinite(Date.parse(at))) report.qaSignOff = { ...qaSignOff, invalidatedAt: at };
  }
  // Keep the original evidence URLs stable for previously signed records.
  report.issueUrl = buildIssueUrl(browserBase, issue.key);
  for (const artifact of [...report.gates.requirement.artifacts, ...report.gates.verification.artifacts]) {
    if (artifact.url === 'https://api.atlassian.com/browse/' + artifact.id) {
      artifact.browserUrl = buildIssueUrl(browserBase, artifact.id);
    }
  }
  return report;
}

export async function evaluateReleaseMatrix(
  projectKey: string,
  fixVersion: string,
  readOnly = false,
): Promise<ReleaseTraceabilityMatrix> {
  const normalizedProject = projectKey.trim().toUpperCase();
  const normalizedVersion = fixVersion.trim();

  const [config, lastSnapshot] = await Promise.all([
    getProjectConfig(normalizedProject),
    getLatestSnapshot(normalizedProject, normalizedVersion),
  ]);

  const issues = await searchReleaseIssues(normalizedProject, normalizedVersion, config.verificationLabel);

  const browserBase = issues.length ? await browserOrigin(issues[0].self) : '';
  // Evaluate in chunks of 5 to respect Forge rate limits
  const rows: IssueTraceabilityReport[] = [];
  const statuses = new Map<string, boolean>();
  for (let i = 0; i < issues.length; i += 5) {
    const chunk = issues.slice(i, i + 5);
    const evaluatedChunk = await Promise.all(
      chunk.map((issue) =>
        evaluateIssueTraceability(issue.key, {
          browserBase,
          readOnly,
          statuses,
          preloadedIssue: issue,
          preloadedConfig: config,
        }),
      ),
    );
    rows.push(...evaluatedChunk);
  }

  const totalIssues = rows.length;
  const readyCount = rows.filter((r) => r.isAuditReady).length;
  const blockedCount = totalIssues - readyCount;
  const averageScore =
    totalIssues > 0 ? Math.round(rows.reduce((sum, r) => sum + r.readinessScore, 0) / totalIssues) : 0;

  return {
    projectKey: normalizedProject,
    fixVersion: normalizedVersion,
    framework: config.framework,
    totalIssues,
    readyCount,
    blockedCount,
    averageScore,
    rows,
    lastSnapshot,
  };
}

export async function saveRiskForIssue(params: {
  issueKey: string;
  severity: 1 | 2 | 3 | 4 | 5;
  probability: 1 | 2 | 3 | 4 | 5;
  mitigationSummary: string;
}): Promise<RiskAssessment> {
  const severity = Number(params.severity) as 1 | 2 | 3 | 4 | 5;
  const probability = Number(params.probability) as 1 | 2 | 3 | 4 | 5;

  if (![1, 2, 3, 4, 5].includes(severity) || ![1, 2, 3, 4, 5].includes(probability)) {
    throw new Error('Severity and probability must each be between 1 and 5.');
  }

  const score = severity * probability;
  const level = calculateRiskLevel(score);
  const mitigationSummary = params.mitigationSummary.trim();

  if ((level === 'High' || level === 'Critical') && mitigationSummary.length < 10) {
    throw new Error(`Mitigation summary must be at least 10 characters for ${level} risk (${score}/25).`);
  }

  const currentUser = await getCurrentUser();
  const assessment: RiskAssessment = {
    issueKey: params.issueKey.trim().toUpperCase(),
    severity,
    probability,
    score,
    level,
    mitigationSummary,
    assessedByAccountId: currentUser.accountId,
    assessedByName: currentUser.displayName,
    assessedAt: new Date().toISOString(),
  };

  return saveRiskAssessment(assessment);
}

export async function recordQaSignOffForIssue(params: {
  issueKey: string;
  rationale: string;
  evidenceVersion?: string;
  authenticatedAccountId?: string;
}): Promise<QaSignOff> {
  const normalizedKey = params.issueKey.trim().toUpperCase();
  const rationale = params.rationale.trim();
  if (rationale.length < 3) {
    throw new Error('Please provide a QA sign-off rationale (at least 3 characters).');
  }

  const [report, currentUser] = await Promise.all([
    evaluateIssueTraceability(normalizedKey),
    getCurrentUser(),
  ]);

  // Verify authenticated Forge context.accountId if supplied by resolver
  const signerAccountId = params.authenticatedAccountId || currentUser.accountId;
  if (params.authenticatedAccountId && params.authenticatedAccountId !== currentUser.accountId) {
    throw new Error('Authenticated Forge user mismatch during QA sign-off.');
  }

  if (!report.gates.requirement.passed || !report.gates.risk.passed || !report.gates.verification.passed) {
    throw new Error(
      'Cannot record QA sign-off until Requirement Spec, Risk Assessment, and Verification Evidence gates all pass.',
    );
  }

  const projectKey = normalizedKey.split('-')[0] ?? '';
  const config = await getProjectConfig(projectKey);

  const isAssignee = Boolean(report.assigneeAccountId) && report.assigneeAccountId === signerAccountId;
  if (config.enforceSegregationOfDuties && isAssignee) {
    throw new Error(
      'Segregation of Duties: the issue assignee cannot self-approve QA sign-off. Assign an independent QA reviewer or disable Segregation of Duties in ProofDrift Compliance Settings for solo demos.',
    );
  }

  const evidenceFingerprint = computeEvidenceFingerprint({
    issueKey: normalizedKey,
    requirementArtifacts: report.gates.requirement.artifacts,
    riskAssessment: report.riskAssessment,
    verificationArtifacts: report.gates.verification.artifacts,
  });

  if (params.evidenceVersion !== report.evidenceVersion) {
    throw new Error('Evidence changed. Refresh and review before signing.');
  }
  const prior = report.qaSignOff;
  const signOff: QaSignOff = {
    ...(report.gates.verification.artifacts.some((t) => t.evidence?.equivalent)
      ? { reviewOrigin: prior?.reviewOrigin ?? prior?.id ?? '' }
      : {}),
    requirements: revisions(report.gates.requirement.artifacts),
    previous: prior
      ? [
          {
            signedAt: prior.signedAt,
            signedByName: prior.signedByName,
            selfSignOffOverride: prior.selfSignOffOverride,
            ...(prior.invalidatedAt ? { invalidatedAt: prior.invalidatedAt } : {}),
          },
          ...(prior.previous ?? []),
        ].slice(0, 4)
      : [],
    id: randomUUID(),
    issueKey: normalizedKey,
    signedByAccountId: signerAccountId,
    signedByName: currentUser.displayName,
    signedAt: new Date().toISOString(),
    rationale,
    evidenceFingerprint,
    selfSignOffOverride: !config.enforceSegregationOfDuties && isAssignee,
  };

  const saved = await saveQaSignOff(signOff);

  try {
    await postAuditComment(normalizedKey, {
      signerName: saved.signedByName,
      signedAt: saved.signedAt,
      framework: config.framework,
      shortSeal: formatShortSeal(saved.evidenceFingerprint),
      rationale: saved.rationale,
      selfSignOffOverride: saved.selfSignOffOverride,
    });
  } catch (commentErr) {
    // Sign-off is persisted in Forge KVS; log comment error without discarding the sign-off
    console.error(`Audit comment failed for ${normalizedKey}:`, commentErr);
  }

  return saved;
}
