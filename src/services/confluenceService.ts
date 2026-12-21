import api, { route } from '@forge/api';
import {
  ComplianceFramework,
  IssueTraceabilityReport,
  ReleaseTraceabilityMatrix,
  SnapshotRecord,
} from '../types';
import { formatShortSeal } from './auditHashService';
import { getCurrentUser } from './jiraService';
import { getProjectConfig, saveLatestSnapshot } from './storageService';
import { evaluateReleaseMatrix } from './traceabilityService';

interface ConfluenceSpacesResponse {
  results: Array<{
    id: string;
    key: string;
    name: string;
  }>;
  _links?: {
    base?: string;
  };
}

interface ConfluenceCreatePageResponse {
  id: string;
  title: string;
  _links?: {
    base?: string;
    webui?: string;
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFrameworkLabel(framework: ComplianceFramework): string {
  switch (framework) {
    case 'FDA_21_CFR_11':
      return 'FDA 21 CFR Part 11';
    case 'ISO_13485':
      return 'ISO 13485 (Medical Devices QMS)';
    case 'SOC2':
      return 'SOC 2 Type II';
    case 'ASPICE':
      return 'Automotive SPICE (ASPICE)';
  }
}

async function parseConfluenceError(res: { status: number; text: () => Promise<string> }): Promise<string> {
  try {
    const raw = await res.text();
    if (!raw) return `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(raw) as {
        message?: string;
        errors?: Array<{ title?: string; detail?: string }>;
      };
      if (parsed.errors?.length) {
        return parsed.errors
          .map((e) => [e.title, e.detail].filter(Boolean).join(': '))
          .join('; ');
      }
      return parsed.message ?? `HTTP ${res.status}: ${raw}`;
    } catch {
      return `HTTP ${res.status}: ${raw}`;
    }
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function resolveSpaceByKey(spaceKey: string): Promise<{
  spaceId: string;
  spaceName: string;
  baseUrl: string;
}> {
  const normalized = spaceKey.trim().toUpperCase();
  if (!normalized) {
    throw new Error(
      'No Confluence Space Key configured. Open ProofDrift Compliance Settings in Project Settings to set a target Confluence space key (e.g., QMS).',
    );
  }

  try {
    const res = await api.asUser().requestConfluence(
      route`/wiki/api/v2/spaces?keys=${normalized}`,
      { headers: { Accept: 'application/json' } },
    );

    if (!res.ok) {
      throw new Error(await parseConfluenceError(res));
    }

    const data = (await res.json()) as ConfluenceSpacesResponse;
    const match = data.results?.[0];
    if (!match) {
      throw new Error(
        `Confluence space "${normalized}" was not found or you do not have permission to view it.`,
      );
    }

    return {
      spaceId: match.id,
      spaceName: match.name,
      baseUrl: data._links?.base ?? '',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to resolve Confluence space ${normalized}: ${message}`);
  }
}

function renderStatusMacro(text: string, color: 'Green' | 'Red' | 'Yellow' | 'Grey'): string {
  return `<ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${color}</ac:parameter><ac:parameter ac:name="title">${escapeXml(text)}</ac:parameter></ac:structured-macro>`;
}

function buildRowHtml(row: IssueTraceabilityReport): string {
  const reqHtml =
    row.gates.requirement.artifacts.length > 0
      ? row.gates.requirement.artifacts
          .map(
            (a) =>
              `<div><a href="${escapeXml(a.browserUrl ?? a.url)}">${escapeXml(a.title)}</a></div>`,
          )
          .join('')
      : renderStatusMacro('MISSING', 'Red');

  const riskHtml = row.riskAssessment
    ? `${escapeXml(row.riskAssessment.level)} (${row.riskAssessment.score}/25)${
        row.riskAssessment.mitigationSummary
          ? `<br/><small>${escapeXml(row.riskAssessment.mitigationSummary)}</small>`
          : ''
      }`
    : renderStatusMacro('MISSING', 'Red');

  const verifHtml =
    row.gates.verification.artifacts.length > 0
      ? row.gates.verification.artifacts
          .map(
            (a) =>
              `<div><a href="${escapeXml(a.browserUrl ?? a.url)}">${escapeXml(a.id)}</a> (${escapeXml(a.decision ?? a.status ?? 'Unknown')})</div>`,
          )
          .join('')
      : renderStatusMacro('MISSING', 'Red');

  let qaHtml = row.verificationUnavailable ? 'Verification unavailable' : renderStatusMacro('PENDING', 'Yellow');
  if (row.sealInvalidated) {
    qaHtml = `${renderStatusMacro('SEAL INVALIDATED', 'Red')}<br/><small>Evidence modified after sign-off</small>`;
  } else if (row.qaSignOff && row.gates.qaSignOff.passed) {
    const overrideTag = row.qaSignOff.selfSignOffOverride ? ' (Solo Demo Override)' : /^SIMULATION ONLY/i.test(row.qaSignOff.rationale) ? ' (Simulation only)' : '';
    qaHtml = `${escapeXml(row.qaSignOff.signedByName)}${escapeXml(overrideTag)}<br/><small>${escapeXml(row.qaSignOff.signedAt)}</small>`;
  }

  const sealHtml = row.qaSignOff
    ? `<code>${escapeXml(formatShortSeal(row.qaSignOff.evidenceFingerprint))}...</code>`
    : '—';

  const gateStatusHtml = row.isAuditReady
    ? renderStatusMacro('PASS (100%)', 'Green')
    : renderStatusMacro(`BLOCKED (${row.readinessScore}%)`, 'Red');

  const issueLinkCell = `<strong>${escapeXml(row.issueKey)}</strong><br/>${escapeXml(row.summary)}<br/><small>Assignee: ${escapeXml(row.assigneeName)} | Status: ${escapeXml(row.status)}</small>`;

  return `<tr>
    <td>${issueLinkCell}</td>
    <td>${reqHtml}</td>
    <td>${riskHtml}</td>
    <td>${verifHtml}</td>
    <td>${qaHtml}</td>
    <td>${sealHtml}</td>
    <td>${gateStatusHtml}</td>
  </tr>`;
}

export function buildAuditSnapshotStorageHtml(params: {
  matrix: ReleaseTraceabilityMatrix;
  generatedAt: string;
  generatedBy: string;
}): string {
  const { matrix, generatedAt, generatedBy } = params;
  const frameworkLabel = formatFrameworkLabel(matrix.framework);
  const overallStatusMacro =
    matrix.totalIssues > 0 && matrix.blockedCount === 0
      ? renderStatusMacro('RELEASE AUDIT-READY', 'Green')
      : renderStatusMacro('RELEASE BLOCKED', 'Red');

  const rowsHtml =
    matrix.rows.length > 0
      ? matrix.rows.map(buildRowHtml).join('\n')
      : `<tr><td colspan="7"><em>No Change Requests found in Fix Version ${escapeXml(matrix.fixVersion)}.</em></td></tr>`;

  return `
<ac:structured-macro ac:name="info">
  <ac:parameter ac:name="title">ProofDrift Compliance Audit Snapshot — ${escapeXml(matrix.projectKey)} / ${escapeXml(matrix.fixVersion)}</ac:parameter>
  <ac:rich-text-body>
    <p><strong>Compliance Framework:</strong> ${escapeXml(frameworkLabel)}</p>
    <p><strong>Project Key:</strong> ${escapeXml(matrix.projectKey)} | <strong>Fix Version:</strong> ${escapeXml(matrix.fixVersion)}</p>
    <p><strong>Generated Timestamp (UTC):</strong> ${escapeXml(generatedAt)} | <strong>Generated By:</strong> ${escapeXml(generatedBy)}</p>
    <p>Scope covers the four evidence checks for visible Jira issues. Release authorization stays with your team.</p>
    <p><strong>Overall Readiness:</strong> ${matrix.averageScore}% (${matrix.readyCount}/${matrix.totalIssues} Audit-Ready, ${matrix.blockedCount} Blocked) — ${overallStatusMacro}</p>
  </ac:rich-text-body>
</ac:structured-macro>

<h2>Release Traceability Matrix</h2>
<table>
  <thead>
    <tr>
      <th>Change Request</th>
      <th>Requirement Link</th>
      <th>Risk Score &amp; Level</th>
      <th>Verification Evidence</th>
      <th>QA Sign-Off &amp; Timestamp</th>
      <th>SHA-256 Seal</th>
      <th>Gate Status</th>
    </tr>
  </thead>
  <tbody>
    ${rowsHtml}
  </tbody>
</table>

<p><small>Generated natively inside Atlassian Cloud by ProofDrift (zero external servers, zero data egress). SHA-256 evidence seals bind requirement links, risk scores, and verification result IDs and statuses at the time of QA sign-off.</small></p>
`.trim();
}

export function buildAuditSnapshotMarkdown(params: {
  matrix: ReleaseTraceabilityMatrix;
  generatedAt: string;
  generatedBy: string;
}): string {
  const { matrix, generatedAt, generatedBy } = params;
  const frameworkLabel = formatFrameworkLabel(matrix.framework);
  const overallStatus =
    matrix.totalIssues > 0 && matrix.blockedCount === 0
      ? 'RELEASE AUDIT-READY'
      : 'RELEASE BLOCKED';

  const header = [
    `# ProofDrift Compliance Audit Snapshot — ${matrix.projectKey} / ${matrix.fixVersion}`,
    '',
    `- **Compliance Framework:** ${frameworkLabel}`,
    `- **Project Key:** ${matrix.projectKey}`,
    `- **Fix Version:** ${matrix.fixVersion}`,
    `- **Generated Timestamp (UTC):** ${generatedAt}`,
    `- **Generated By:** ${generatedBy}`,
    `- **Overall Readiness:** ${matrix.averageScore}% (${matrix.readyCount}/${matrix.totalIssues} Audit-Ready, ${matrix.blockedCount} Blocked) — **${overallStatus}**`,
    '',
    '## Release Traceability Matrix',
    '',
    '| Change Request | Requirement | Risk | Verification | QA Sign-Off | SHA-256 Seal | Status |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  const rows =
    matrix.rows.length > 0
      ? matrix.rows.map((row) => {
          const safeSummary = row.summary.replace(/\|/g, '\\|');
          const reqCell =
            row.gates.requirement.artifacts.length > 0
              ? row.gates.requirement.artifacts
                  .map((a) => `[${a.title.replace(/\|/g, '\\|')}](${a.browserUrl ?? a.url})`)
                  .join('<br/>')
              : 'MISSING';
          const riskCell = row.riskAssessment
            ? `${row.riskAssessment.level} (${row.riskAssessment.score}/25)`
            : 'MISSING';
          const testCell =
            row.gates.verification.artifacts.length > 0
              ? row.gates.verification.artifacts
                  .map((a) => `${a.id} (${a.decision ?? a.status ?? 'Unknown'})`)
                  .join(', ')
              : 'MISSING';
          let qaCell = row.verificationUnavailable ? 'Verification unavailable' : 'PENDING';
          if (row.sealInvalidated) {
            qaCell = 'SEAL INVALIDATED';
          } else if (row.qaSignOff && row.gates.qaSignOff.passed) {
            qaCell = `${row.qaSignOff.signedByName} (${row.qaSignOff.signedAt})${row.qaSignOff.selfSignOffOverride ? ' [Solo Demo Override]' : ''}`;
          }
          const sealCell = row.qaSignOff
            ? `\`${formatShortSeal(row.qaSignOff.evidenceFingerprint)}...\``
            : '—';
          const statusCell = row.isAuditReady
            ? 'PASS (100%)'
            : `BLOCKED (${row.readinessScore}%)`;
          return `| **${row.issueKey}**: ${safeSummary} | ${reqCell} | ${riskCell} | ${testCell} | ${qaCell} | ${sealCell} | ${statusCell} |`;
        })
      : [`| _No Change Requests found in Fix Version ${matrix.fixVersion}._ | | | | | | |`];

  return [...header, ...rows, '', '_Generated natively inside Atlassian Cloud by ProofDrift (zero external egress)._'].join('\n');
}

function isConfluenceUnavailableError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('not installed on this instance') ||
    lower.includes('app is not installed') ||
    lower.includes('no confluence space key configured') ||
    lower.includes('confluence is not installed') ||
    lower.includes('http 401') ||
    lower.includes('http 403') ||
    lower.includes('http 404')
  );
}

export async function publishAuditSnapshotToConfluence(params: {
  projectKey: string;
  fixVersion: string;
  spaceKeyOverride?: string;
}): Promise<SnapshotRecord> {
  const normalizedProject = params.projectKey.trim().toUpperCase();
  const normalizedVersion = params.fixVersion.trim();

  if (!normalizedProject || !normalizedVersion) {
    throw new Error('Both projectKey and fixVersion are required to publish an Audit Snapshot.');
  }

  const [config, currentUser, matrix] = await Promise.all([
    getProjectConfig(normalizedProject),
    getCurrentUser(),
    evaluateReleaseMatrix(normalizedProject, normalizedVersion),
  ]);

  const targetSpaceKey = (params.spaceKeyOverride?.trim() || config.confluenceSpaceKey).toUpperCase();
  const generatedAt = new Date().toISOString();
  const compactTimestamp = generatedAt.replace('T', ' ').slice(0, 19) + ' UTC';
  const title = `ProofDrift Audit Snapshot — ${normalizedProject} ${normalizedVersion} (${compactTimestamp})`;
  const storageValue = buildAuditSnapshotStorageHtml({
    matrix,
    generatedAt,
    generatedBy: currentUser.displayName,
  });
  const markdownReport = buildAuditSnapshotMarkdown({
    matrix,
    generatedAt,
    generatedBy: currentUser.displayName,
  });

  if (!targetSpaceKey) {
    return {
      pageId: 'jira-fallback',
      title,
      url: '',
      publishedAt: generatedAt,
      publishedBy: currentUser.displayName,
      fallbackExport: true,
      fallbackReason:
        'No Confluence Space Key is configured in ProofDrift Compliance Settings. Generated a timestamped Audit Snapshot report directly in Jira.',
      markdownReport,
      htmlReport: storageValue,
    };
  }

  try {
    const spaceInfo = await resolveSpaceByKey(targetSpaceKey);
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        spaceId: spaceInfo.spaceId,
        status: 'current',
        title,
        body: {
          representation: 'storage',
          value: storageValue,
        },
      }),
    });

    if (!res.ok) {
      throw new Error(await parseConfluenceError(res));
    }

    const created = (await res.json()) as ConfluenceCreatePageResponse;
    const baseUrl = created._links?.base || spaceInfo.baseUrl || '';
    const webUi = created._links?.webui || `/wiki/spaces/${targetSpaceKey}/pages/${created.id}`;
    const pageUrl = baseUrl
      ? `${baseUrl.replace(/\/$/, '')}${webUi.startsWith('/') ? '' : '/'}${webUi}`
      : webUi;

    const record: SnapshotRecord = {
      pageId: created.id,
      title: created.title || title,
      url: pageUrl,
      publishedAt: generatedAt,
      publishedBy: currentUser.displayName,
    };

    await saveLatestSnapshot(normalizedProject, normalizedVersion, record);
    return record;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isConfluenceUnavailableError(message)) {
      return {
        pageId: 'jira-fallback',
        title,
        url: '',
        publishedAt: generatedAt,
        publishedBy: currentUser.displayName,
        fallbackExport: true,
        fallbackReason: `Confluence publishing unavailable (${message}). Exported a timestamped Audit Snapshot report directly inside Jira.`,
        markdownReport,
        htmlReport: storageValue,
      };
    }
    throw new Error(`Failed to publish Confluence Audit Snapshot: ${message}`);
  }
}
