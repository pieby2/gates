import { reviewAction, linkedChecklist } from '../services/evidenceReviewer';
import { Comparison, mayReview, accept } from '../services/review';
import type { Wording } from '../services/wording';
import { revisions } from '../services/revisions';
import { demoRelease } from '../services/demoRelease';
import { randomUUID } from 'node:crypto';
import { recordResult } from '../services/storageService';
import { requirePermission } from '../services/jiraService';
import Resolver from '@forge/resolver';
import {
  ComplianceFramework,
  CreateVerificationResult,
  IssuePanelData,
  ProjectComplianceConfig,
  ProjectVersionInfo,
  RecordSignOffInput,
  ReleaseTraceabilityMatrix,
  ResolverResponse,
  SaveRiskInput,
  SnapshotRecord,
} from '../types';
import { publishAuditSnapshotToConfluence } from '../services/confluenceService';
import { createVerificationTask, getCurrentUser, getProjectVersions } from '../services/jiraService';
import { getProjectConfig, saveProjectConfig } from '../services/storageService';
import {
  evaluateIssueTraceability,
  evaluateReleaseMatrix,
  recordQaSignOffForIssue,
  saveRiskForIssue,
} from '../services/traceabilityService';

interface ResolverExtensionContext {
  issue?: {
    key?: string;
    id?: string;
    type?: string;
  };
  project?: {
    key?: string;
    id?: string;
  };
}

interface ForgeRequestContext {
  accountId?: string;
  cloudId?: string;
  extension?: ResolverExtensionContext;
}

function getExtensionContext(context: unknown): ForgeRequestContext {
  if (context && typeof context === 'object') {
    return context as ForgeRequestContext;
  }
  return {};
}

function resolveIssueKey(payloadIssueKey: string | undefined, context: unknown): string {
  const ctx = getExtensionContext(context);
  if (
    !ctx.extension?.issue?.key ||
    (payloadIssueKey && payloadIssueKey.toUpperCase() !== ctx.extension.issue.key.toUpperCase())
  ) {
    throw new Error('Issue context mismatch.');
  }
  const key = payloadIssueKey?.trim() || ctx.extension?.issue?.key?.trim() || '';
  if (!key) {
    throw new Error('Could not determine Jira issue key from request context.');
  }
  return key.toUpperCase();
}

function resolveProjectKey(payloadProjectKey: string | undefined, context: unknown): string {
  const ctx = getExtensionContext(context);
  const expected = ctx.extension?.project?.key ?? ctx.extension?.issue?.key?.split('-')[0];
  if (!expected || (payloadProjectKey && payloadProjectKey.toUpperCase() !== expected.toUpperCase())) {
    throw new Error('Project context mismatch.');
  }
  const key =
    payloadProjectKey?.trim() ||
    ctx.extension?.project?.key?.trim() ||
    ctx.extension?.issue?.key?.split('-')[0]?.trim() ||
    '';
  if (!key) {
    throw new Error('Could not determine Jira project key from request context.');
  }
  return key.toUpperCase();
}

async function loadIssuePanelData(issueKey: string): Promise<IssuePanelData> {
  const projectKey = issueKey.split('-')[0] ?? '';
  const [report, config, currentUser] = await Promise.all([
    evaluateIssueTraceability(issueKey),
    getProjectConfig(projectKey),
    getCurrentUser(),
  ]);
  return { report, config, currentUser };
}

function toErrorResponse<T>(err: unknown): ResolverResponse<T> {
  const message = err instanceof Error ? err.message : String(err);
  return { ok: false, error: message };
}

const resolver = new Resolver();
resolver.define('previewDemo', () => ({ ok: true, data: demoRelease() }));

resolver.define('getIssuePanelData', async (req): Promise<ResolverResponse<IssuePanelData>> => {
  try {
    const payload = (req.payload ?? {}) as { issueKey?: string };
    const issueKey = resolveIssueKey(payload.issueKey, req.context);
    const data = await loadIssuePanelData(issueKey);
    return { ok: true, data };
  } catch (err) {
    return toErrorResponse<IssuePanelData>(err);
  }
});

resolver.define('saveRiskAssessment', async (req): Promise<ResolverResponse<IssuePanelData>> => {
  try {
    const payload = (req.payload ?? {}) as SaveRiskInput;
    const issueKey = resolveIssueKey(payload.issueKey, req.context);
    await requirePermission(issueKey);
    await saveRiskForIssue({
      issueKey,
      severity: payload.severity,
      probability: payload.probability,
      mitigationSummary: payload.mitigationSummary ?? '',
    });
    const data = await loadIssuePanelData(issueKey);
    return { ok: true, data };
  } catch (err) {
    return toErrorResponse<IssuePanelData>(err);
  }
});

resolver.define(
  'createVerificationTask',
  async (
    req,
  ): Promise<ResolverResponse<{ created: CreateVerificationResult; panelData: IssuePanelData }>> => {
    try {
      const payload = (req.payload ?? {}) as { issueKey?: string; testSummary?: string };
      const issueKey = resolveIssueKey(payload.issueKey, req.context);
      const projectKey = issueKey.split('-')[0] ?? '';
      const config = await getProjectConfig(projectKey);
      const created = await createVerificationTask(issueKey, config, payload.testSummary);
      const panelData = await loadIssuePanelData(issueKey);
      return { ok: true, data: { created, panelData } };
    } catch (err) {
      return toErrorResponse<{ created: CreateVerificationResult; panelData: IssuePanelData }>(err);
    }
  },
);

resolver.define('recordVerification', async (req) => {
  try {
    const { issueKey: key, testKey, outcome, notes, evidenceVersion } = req.payload;
    const issueKey = resolveIssueKey(key, req.context);
    if (
      !['Pass', 'Fail'].includes(outcome) ||
      typeof notes !== 'string' ||
      !notes.trim() ||
      notes.length > 2000
    ) {
      throw new Error('Choose Pass or Fail and enter 1–2000 characters of evidence.');
    }
    const wording: Record<string, Wording> = {};
    const [report, currentUser] = await Promise.all([
      evaluateIssueTraceability(issueKey, { capture: wording }),
      getCurrentUser(),
    ]);
    const test = report.gates.verification.artifacts.find((t) => t.id === testKey);
    if (
      !test ||
      !currentUser.accountId ||
      currentUser.accountId !== req.context.accountId ||
      report.evidenceVersion !== evidenceVersion ||
      report.verificationUnavailable
    ) {
      throw new Error('Cannot verify test or user. Refresh and retry.');
    }
    if (outcome === 'Pass' && test.statusCategory !== 'done')
      throw new Error('Complete the Jira test first.');
    await requirePermission(test.id);
    const previous = test.evidence?.result;
    const recent = previous
      ? [
          {
            outcome: previous.outcome,
            tester: previous.tester,
            recordedAt: previous.recordedAt,
            ...(test.evidence?.completedAt ? { completedAt: test.evidence.completedAt } : {}),
            ...(test.evidence?.reopenedAt ? { reopenedAt: test.evidence.reopenedAt } : {}),
          },
          ...(previous.recent ?? []),
        ].slice(0, 4)
      : [];
    await recordResult(issueKey, test.id, {
      ...(report.gitReview ? { gitReviewId: report.gitReview.id } : {}),
      ...(outcome === 'Pass' ? { wording } : {}),
      requirements: revisions(report.gates.requirement.artifacts),
      recent,
      id: randomUUID(),
      outcome,
      notes: notes.trim(),
      testerId: currentUser.accountId,
      tester: currentUser.displayName,
      recordedAt: new Date().toISOString(),
    });
    return { ok: true, data: await loadIssuePanelData(issueKey) };
  } catch (err) {
    return toErrorResponse<IssuePanelData>(err);
  }
});

resolver.define('recordQaSignOff', async (req): Promise<ResolverResponse<IssuePanelData>> => {
  try {
    const payload = (req.payload ?? {}) as RecordSignOffInput;
    const issueKey = resolveIssueKey(payload.issueKey, req.context);
    const ctx = getExtensionContext(req.context);

    await requirePermission(issueKey);
    if (!ctx.accountId) throw new Error('Authenticated reviewer required.');
    await recordQaSignOffForIssue({
      evidenceVersion: req.payload.evidenceVersion,
      issueKey,
      rationale: payload.rationale ?? '',
      authenticatedAccountId: ctx.accountId,
    });

    const data = await loadIssuePanelData(issueKey);
    return { ok: true, data };
  } catch (err) {
    return toErrorResponse<IssuePanelData>(err);
  }
});

resolver.define(
  'getProjectVersions',
  async (
    req,
  ): Promise<
    ResolverResponse<{
      projectKey: string;
      versions: ProjectVersionInfo[];
      config: ProjectComplianceConfig;
    }>
  > => {
    try {
      const payload = (req.payload ?? {}) as { projectKey?: string };
      const projectKey = resolveProjectKey(payload.projectKey, req.context);
      const [versions, config] = await Promise.all([
        getProjectVersions(projectKey),
        getProjectConfig(projectKey),
      ]);
      return { ok: true, data: { projectKey, versions, config } };
    } catch (err) {
      return toErrorResponse<{
        projectKey: string;
        versions: ProjectVersionInfo[];
        config: ProjectComplianceConfig;
      }>(err);
    }
  },
);

resolver.define('getReleaseMatrix', async (req): Promise<ResolverResponse<ReleaseTraceabilityMatrix>> => {
  try {
    const payload = (req.payload ?? {}) as { projectKey?: string; fixVersion?: string };
    const projectKey = resolveProjectKey(payload.projectKey, req.context);
    const fixVersion = payload.fixVersion?.trim() ?? '';
    if (!fixVersion) {
      throw new Error('Please select a Fix Version to evaluate.');
    }
    const matrix = await evaluateReleaseMatrix(projectKey, fixVersion);
    return { ok: true, data: matrix };
  } catch (err) {
    return toErrorResponse<ReleaseTraceabilityMatrix>(err);
  }
});

resolver.define('publishAuditSnapshot', async (req): Promise<ResolverResponse<SnapshotRecord>> => {
  try {
    const payload = (req.payload ?? {}) as {
      projectKey?: string;
      fixVersion?: string;
      spaceKey?: string;
    };
    const projectKey = resolveProjectKey(payload.projectKey, req.context);
    const fixVersion = payload.fixVersion?.trim() ?? '';
    if (!fixVersion) {
      throw new Error('Please select a Fix Version before publishing an Audit Snapshot.');
    }
    const snapshot = await publishAuditSnapshotToConfluence({
      projectKey,
      fixVersion,
      spaceKeyOverride: payload.spaceKey,
    });
    return { ok: true, data: snapshot };
  } catch (err) {
    return toErrorResponse<SnapshotRecord>(err);
  }
});

resolver.define('getProjectSettings', async (req): Promise<ResolverResponse<ProjectComplianceConfig>> => {
  try {
    const payload = (req.payload ?? {}) as { projectKey?: string };
    const projectKey = resolveProjectKey(payload.projectKey, req.context);
    const config = await getProjectConfig(projectKey);
    return { ok: true, data: config };
  } catch (err) {
    return toErrorResponse<ProjectComplianceConfig>(err);
  }
});

resolver.define('saveProjectSettings', async (req): Promise<ResolverResponse<ProjectComplianceConfig>> => {
  try {
    const payload = (req.payload ?? {}) as Partial<ProjectComplianceConfig>;
    const projectKey = resolveProjectKey(payload.projectKey, req.context);
    await requirePermission(projectKey, true);
    if (
      payload.enforceSegregationOfDuties !== undefined &&
      typeof payload.enforceSegregationOfDuties !== 'boolean'
    ) {
      throw new Error('Invalid approval policy.');
    }
    const existing = await getProjectConfig(projectKey);
    const validFrameworks: ComplianceFramework[] = ['FDA_21_CFR_11', 'ISO_13485', 'SOC2', 'ASPICE'];
    const framework =
      payload.framework && validFrameworks.includes(payload.framework)
        ? payload.framework
        : existing.framework;

    const qaRoleId = payload.qaRoleId ?? existing.qaRoleId ?? '';
    const protectedTypeIds = payload.protectedTypeIds ?? existing.protectedTypeIds ?? [];
    if (
      typeof qaRoleId !== 'string' ||
      !/^\d*$/.test(qaRoleId) ||
      !Array.isArray(protectedTypeIds) ||
      protectedTypeIds.some((id) => typeof id !== 'string' || !/^\d+$/.test(id))
    )
      throw Error('Use numeric Jira role and type IDs.');
    const updated = await saveProjectConfig({
      qaRoleId,
      protectedTypeIds,
      projectKey,
      framework,
      confluenceSpaceKey:
        payload.confluenceSpaceKey !== undefined ? payload.confluenceSpaceKey : existing.confluenceSpaceKey,
      verificationIssueType:
        payload.verificationIssueType !== undefined
          ? payload.verificationIssueType
          : existing.verificationIssueType,
      verificationLabel:
        payload.verificationLabel !== undefined ? payload.verificationLabel : existing.verificationLabel,
      enforceSegregationOfDuties:
        payload.enforceSegregationOfDuties !== undefined
          ? Boolean(payload.enforceSegregationOfDuties)
          : existing.enforceSegregationOfDuties,
    });

    return { ok: true, data: updated };
  } catch (err) {
    return toErrorResponse<ProjectComplianceConfig>(err);
  }
});

resolver.define('compareRequirements', async (req) => {
  try {
    const project = resolveProjectKey(undefined, req.context);
    const { issueKey, token, rationale } = req.payload;
    const key = typeof issueKey === 'string' ? issueKey.trim().toUpperCase() : '';
    const user = req.context.accountId;
    if (!user || !/^[A-Z0-9_]+-\d+$/.test(key) || key.split('-')[0] !== project)
      throw Error('Invalid project.');
    const comparisons: Comparison[] = [];
    const report = await evaluateIssueTraceability(key, { comparisons, readOnly: true });
    if (report.issueKey !== key || report.verificationUnavailable)
      throw Error('Evidence unavailable. Check access and retry.');
    const config = await getProjectConfig(project);
    const eligible = await mayReview(project, config.qaRoleId, user, report.assigneeAccountId);
    if (token) {
      const currentUser = await getCurrentUser();
      const c = comparisons.find((x) => x.token === token);
      const t = report.gates.verification.artifacts.find((t) => t.id === c?.test);
      if (
        !eligible ||
        currentUser.accountId !== user ||
        !c ||
        c.before === c.after ||
        !t?.evidence?.pendingReview ||
        !t.evidence.result ||
        t.evidence.reopenedAt ||
        typeof rationale !== 'string'
      )
        throw Error('Review denied. Check role, assignment and revisions.');
      await accept(
        c,
        user,
        rationale,
        t.evidence.result.id,
        report.qaSignOff?.reviewOrigin ?? report.qaSignOff?.id ?? '',
        currentUser.displayName,
      );
      return { ok: true };
    }
    return { ok: true, data: { comparisons, eligible } };
  } catch (err) {
    return toErrorResponse(err);
  }
});

resolver.define('evidenceReview', async (req) => {
  try {
    const key = req.payload.issueKey;
    if (
      typeof key !== 'string' ||
      !/^[A-Z][A-Z0-9_]*-\d+$/.test(key) ||
      resolveProjectKey(undefined, req.context) !== key.split('-')[0] ||
      !req.context.accountId
    )
      throw Error('Invalid project.');
    return { ok: true, data: await reviewAction({ ...req.payload, issueKey: key }) };
  } catch (e) {
    return toErrorResponse(e);
  }
});
resolver.define('linkedChecklist', async (req) => {
  try {
    return { ok: true, data: await linkedChecklist(resolveIssueKey(undefined, req.context)) };
  } catch (e) {
    return toErrorResponse(e);
  }
});
export const handler = resolver.getDefinitions();
