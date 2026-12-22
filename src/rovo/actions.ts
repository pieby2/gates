import {simulate,sources} from '../impact';
import {releaseInsights} from '../releaseInsights';
import { publishAuditSnapshotToConfluence } from '../services/confluenceService';
import { createVerificationTask, getProjectVersions } from '../services/jiraService';
import { getProjectConfig } from '../services/storageService';
import {
  evaluateIssueTraceability,
  evaluateReleaseMatrix,
} from '../services/traceabilityService';

interface RovoJiraContext {
  issueKey?: string;
  issueId?: string;
  projectKey?: string;
  projectId?: string;
}

interface RovoExtensionContext {
  issue?: {
    key?: string;
    id?: string;
  };
  project?: {
    key?: string;
    id?: string;
  };
}

interface RovoPayloadBase {
  inputs?: Record<string, string | undefined>;
  context?: {
    jira?: RovoJiraContext;
    extension?: RovoExtensionContext;
    cloudId?: string;
    moduleKey?: string;
  };
  [key: string]: unknown;
}

interface ForgeInvocationContext {
  accountId?: string;
  installContext?: string;
  principal?: {
    accountId?: string;
  };
  [key: string]: unknown;
}

function readInput(payload: RovoPayloadBase, fieldName: string): string | undefined {
  const direct = payload[fieldName];
  if (typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  const nested = payload.inputs?.[fieldName];
  if (typeof nested === 'string' && nested.trim()) {
    return nested.trim();
  }
  return undefined;
}

function extractRovoJiraContext(
  payload: RovoPayloadBase,
  invocationContext?: ForgeInvocationContext,
): {
  issueKey?: string;
  projectKey?: string;
  accountId?: string;
} {
  const jiraCtx = payload.context?.jira;
  const extCtx = payload.context?.extension;

  const issueKey = jiraCtx?.issueKey ?? extCtx?.issue?.key;
  const projectKey =
    jiraCtx?.projectKey ??
    extCtx?.project?.key ??
    (issueKey ? issueKey.split('-')[0] : undefined);
  const accountId = invocationContext?.principal?.accountId ?? invocationContext?.accountId;

  return { issueKey, projectKey, accountId };
}


export async function auditTraceabilityHandler(
  rawPayload: RovoPayloadBase,
  rawContext?: ForgeInvocationContext,
): Promise<Record<string, unknown>> {
  const payload = rawPayload ?? {};

  const ctx = extractRovoJiraContext(payload, rawContext);
  const issueKey = readInput(payload, 'issueKey') ?? ctx.issueKey;
  const projectKey =
    readInput(payload, 'projectKey') ??
    ctx.projectKey ??
    (issueKey ? issueKey.split('-')[0] : undefined);
  const fixVersion = readInput(payload, 'fixVersion');

  try {
    // Release-level audit when fixVersion is provided
    if (fixVersion && projectKey) {
      const matrix = await evaluateReleaseMatrix(projectKey, fixVersion);
      const blockingIssues = matrix.rows
        .filter((row) => !row.isAuditReady)
        .map((row) => ({
          issueKey: row.issueKey,
          summary: row.summary,
          readinessScore: row.readinessScore,
          sealInvalidated: row.sealInvalidated,
          failedGates: [
            row.gates.requirement,
            row.gates.risk,
            row.gates.verification,
            row.gates.qaSignOff,
          ]
            .filter((g) => !g.passed)
            .map((g) => ({ gate: g.label, detail: g.detail })),
        }));

      return {
        ok: true,
        scope: 'release',
        insights: releaseInsights(matrix),
        projectKey: matrix.projectKey,
        fixVersion: matrix.fixVersion,
        framework: matrix.framework,
        totalIssues: matrix.totalIssues,
        readyCount: matrix.readyCount,
        blockedCount: matrix.blockedCount,
        averageScore: matrix.averageScore,
        blockingIssues,
        allIssues: matrix.rows.map((r) => ({
          issueKey: r.issueKey,
          summary: r.summary,
          readinessScore: r.readinessScore,
          isAuditReady: r.isAuditReady,
          sealInvalidated: r.sealInvalidated,
          verification: r.gates.verification.detail,
        })),
      };
    }

    if (issueKey) {
      const report = await evaluateIssueTraceability(issueKey,{readOnly:true});
      if(report.verificationTask) return {ok:true,issueKey:report.issueKey,scope:'verification task',status:report.status,instructions:'This is a test, not a change. Use the linked change in the request for its readiness. Do not calculate a score for this task.'};
      const failedGates = [
        report.gates.requirement,
        report.gates.risk,
        report.gates.verification,
        report.gates.qaSignOff,
      ]
        .filter((g) => !g.passed)
        .map((g) => ({ id: g.id, label: g.label, detail: g.detail }));

      return {
        ok: true,
        scope: 'issue',
 gitReview:report.gitReview,
        issueKey: report.issueKey,
        summary: report.summary,
        assigneeName: report.assigneeName,
        fixVersions: report.fixVersions,
        readinessScore: report.readinessScore,
        isAuditReady: report.isAuditReady,
        sealInvalidated: report.sealInvalidated,
        verification: report.gates.verification.detail,
        tests: report.gates.verification.artifacts.map(t => ({key: t.id, url: t.browserUrl ?? t.url, currentJiraStatus: t.status, reopenedAt: t.evidence?.reopenedAt, decision: t.decision})),
        gates: report.gates,
        failedGates,
        canOfferVerificationTaskCreation: !report.verificationUnavailable && !report.gates.verification.artifacts.length,
      };
    }

    if (projectKey && !fixVersion) {
      const versions = await getProjectVersions(projectKey);
      if (versions.length === 1) {
        const onlyVersion = versions[0].name;
        const matrix = await evaluateReleaseMatrix(projectKey, onlyVersion);
        return {
          ok: true,
          scope: 'release',
        insights: releaseInsights(matrix),
          projectKey: matrix.projectKey,
          fixVersion: matrix.fixVersion,
          framework: matrix.framework,
          totalIssues: matrix.totalIssues,
          readyCount: matrix.readyCount,
          blockedCount: matrix.blockedCount,
          averageScore: matrix.averageScore,
          rows: matrix.rows.map((r) => ({
            issueKey: r.issueKey,
            summary: r.summary,
            readinessScore: r.readinessScore,
            isAuditReady: r.isAuditReady,
          })),
        };
      }

      return {
        ok: false,
        needsClarification: true,
        projectKey,
        availableFixVersions: versions.map((v) => v.name),
        message:
          versions.length > 0
            ? `Multiple Fix Versions exist in ${projectKey}. Ask the user which Fix Version to audit: ${versions.map((v) => v.name).join(', ')}.`
            : `No Fix Versions found in project ${projectKey}. Provide a specific issueKey to audit instead.`,
      };
    }

    return {
      ok: false,
      error:
        'Missing target issue or release. Provide an issueKey (e.g., MED-104) or both projectKey and fixVersion (e.g., MED, v2.4.0).',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

export async function createEvidenceTaskHandler(
  rawPayload: RovoPayloadBase,
  rawContext?: ForgeInvocationContext,
): Promise<Record<string, unknown>> {
  const payload = rawPayload ?? {};

  const ctx = extractRovoJiraContext(payload, rawContext);
  const parentIssueKey =
    readInput(payload, 'parentIssueKey') ??
    readInput(payload, 'issueKey') ??
    ctx.issueKey;
  const testSummary = readInput(payload, 'testSummary');

  if (!parentIssueKey) {
    return {
      ok: false,
      error: 'parentIssueKey is required (e.g., MED-104).',
    };
  }

  try {
    const report = await evaluateIssueTraceability(parentIssueKey);
    if (report.verificationUnavailable || report.gates.verification.artifacts.length > 0) {
      return { ok: false, error: 'Check existing verification evidence before creating another task.', detail: report.gates.verification.detail };
    }
    const projectKey = parentIssueKey.split('-')[0] ?? '';
    const config = await getProjectConfig(projectKey);
    const created = await createVerificationTask(parentIssueKey, config, testSummary);
    return {
      ok: true,
      parentIssueKey: parentIssueKey.toUpperCase(),
      createdIssueKey: created.issueKey,
      createdIssueUrl: created.issueUrl,
      summary: created.summary,
      issueType: created.issueType,
      message: `Created verification task ${created.issueKey} and linked it to ${parentIssueKey.toUpperCase()}.`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

export async function publishAuditSnapshotHandler(
  rawPayload: RovoPayloadBase,
  rawContext?: ForgeInvocationContext,
): Promise<Record<string, unknown>> {
  const payload = rawPayload ?? {};

  const ctx = extractRovoJiraContext(payload, rawContext);
  const projectKey = readInput(payload, 'projectKey') ?? ctx.projectKey;
  const fixVersion = readInput(payload, 'fixVersion');
  const spaceKey = readInput(payload, 'spaceKey');

  if (!projectKey || !fixVersion) {
    return {
      ok: false,
      error: 'Both projectKey and fixVersion are required to publish an Audit Snapshot.',
    };
  }

  try {
    const snapshot = await publishAuditSnapshotToConfluence({
      projectKey,
      fixVersion,
      spaceKeyOverride: spaceKey,
    });

    if (snapshot.fallbackExport) {
      return {
        ok: true,
        fallbackExport: true,
        title: snapshot.title,
        publishedAt: snapshot.publishedAt,
        publishedBy: snapshot.publishedBy,
        fallbackReason: snapshot.fallbackReason,
        markdownReport: snapshot.markdownReport,
        message: `Confluence publishing was unavailable (${snapshot.fallbackReason}). Generated inline Audit Snapshot "${snapshot.title}".`,
      };
    }

    return {
      ok: true,
      fallbackExport: false,
      pageId: snapshot.pageId,
      title: snapshot.title,
      url: snapshot.url,
      publishedAt: snapshot.publishedAt,
      publishedBy: snapshot.publishedBy,
      message: `Published Confluence Audit Snapshot "${snapshot.title}" at ${snapshot.url}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

export async function simulateImpactHandler(payload:RovoPayloadBase) {
  try {
    const project=readInput(payload,'projectKey')?.toUpperCase();
    const version=readInput(payload,'fixVersion');
    const requirement=readInput(payload,'requirementKey')?.toUpperCase();
    if(!project || !version) return {ok:false,error:'Provide the Jira project and exact Fix Version.'};
    const matrix=await evaluateReleaseMatrix(project,version,true);
    if(!requirement || !sources(matrix).includes(requirement)) {
      return {ok:false,error:'Select a visible requirement.',choices:sources(matrix)};
    }
    return {ok:true, ...simulate(matrix,requirement)};
  } catch(error) { return {ok:false,error:String(error)}; }
}
