import api, { route } from '@forge/api';
import {
  CreateVerificationResult,
  CurrentUserInfo,
  ProjectComplianceConfig,
  ProjectVersionInfo,
} from '../types';

export interface JiraStatusField {
  name: string;
  statusCategory?: {
    key: string;
    name?: string;
  };
}

export interface JiraIssueTypeField {
  id?: string;
  name: string;
}

export interface JiraUserField {
  accountId: string;
  displayName: string;
}

export interface JiraVersionField {
  id: string;
  name: string;
  released?: boolean;
  archived?: boolean;
}

export interface JiraLinkedIssueRef {
  id: string;
  key: string;
  self?: string;
  fields?: {
    summary?: string;
    status?: JiraStatusField;
    issuetype?: JiraIssueTypeField;
    labels?: string[];
  };
}

export interface JiraIssueLink {
  id: string;
  type: {
    id?: string;
    name: string;
    inward?: string;
    outward?: string;
  };
  inwardIssue?: JiraLinkedIssueRef;
  outwardIssue?: JiraLinkedIssueRef;
}

export interface JiraIssueRaw {
  id: string;
  key: string;
  self: string;
  fields: {
    summary: string;
    description?: unknown;
    issuetype: JiraIssueTypeField;
    status: JiraStatusField;
    assignee: JiraUserField | null;
    fixVersions?: JiraVersionField[];
    issuelinks?: JiraIssueLink[];
    subtasks?: JiraLinkedIssueRef[];
    labels?: string[];
    project?: {
      id: string;
      key: string;
      name?: string;
    };
  };
}

export interface JiraRemoteLinkRaw {
  id: number;
  globalId?: string;
  application?: {
    type?: string;
    name?: string;
  };
  relationship?: string;
  object: {
    url: string;
    title: string;
    summary?: string;
  };
}

interface JiraSearchJqlResponse {
  issues: JiraIssueRaw[];
  nextPageToken?: string;
  isLast?: boolean;
}

interface JiraCreateIssueResponse {
  id: string;
  key: string;
  self: string;
}

function escapeJqlValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function extractSiteOrigin(selfUrl?: string): string {
  if (!selfUrl) return '';
  try {
    return new URL(selfUrl).origin;
  } catch {
    return '';
  }
}

// Forge rewrites Jira REST self links to its gateway. Browser links need the tenant.
export async function browserOrigin(self?: string): Promise<string> {
  const origin = extractSiteOrigin(self);
  if (origin && origin !== 'https://api.atlassian.com') return origin;
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/serverInfo`);
    if (response.ok) return extractSiteOrigin((await response.json()).baseUrl);
  } catch {
    // Relative Jira links still work when the server metadata is unavailable.
  }
  return '';
}

async function parseErrorMessage(response: { status: number; text: () => Promise<string> }): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(text) as {
        errorMessages?: string[];
        errors?: Record<string, string>;
        message?: string;
      };
      const parts: string[] = [];
      if (parsed.errorMessages?.length) {
        parts.push(...parsed.errorMessages);
      }
      if (parsed.errors) {
        for (const [k, v] of Object.entries(parsed.errors)) {
          parts.push(`${k}: ${v}`);
        }
      }
      if (parsed.message) {
        parts.push(parsed.message);
      }
      return parts.length > 0 ? parts.join('; ') : `HTTP ${response.status}: ${text}`;
    } catch {
      return `HTTP ${response.status}: ${text}`;
    }
  } catch {
    return `HTTP ${response.status}`;
  }
}

export async function getCurrentUser(): Promise<CurrentUserInfo> {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    const data = (await res.json()) as { accountId: string; displayName: string };
    return {
      accountId: data.accountId,
      displayName: data.displayName || 'Unknown User',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch current Jira user: ${message}`);
  }
}

export async function getIssue(issueKey: string): Promise<JiraIssueRaw> {
  try {
    const res = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,issuetype,status,assignee,fixVersions,issuelinks,subtasks,labels,project`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return (await res.json()) as JiraIssueRaw;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch Jira issue ${issueKey}: ${message}`);
  }
}

export async function getIssueRemoteLinks(issueKey: string): Promise<JiraRemoteLinkRaw[]> {
  try {
    const res = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}/remotelink`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return (await res.json()) as JiraRemoteLinkRaw[];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch remote links for ${issueKey}: ${message}`);
  }
}

export async function getIssueWithRemoteLinks(issueKey: string): Promise<{
  issue: JiraIssueRaw;
  remoteLinks: JiraRemoteLinkRaw[];
}> {
  const [issue, remoteLinks] = await Promise.all([
    getIssue(issueKey),
    getIssueRemoteLinks(issueKey),
  ]);
  return { issue, remoteLinks };
}

export async function getIssuesDetailsByKeys(
  issueKeys: string[],
): Promise<Map<string, JiraIssueRaw>> {
  const uniqueKeys = Array.from(new Set(issueKeys.map((k) => k.trim()).filter(Boolean)));
  const result = new Map<string, JiraIssueRaw>();
  if (uniqueKeys.length === 0) {
    return result;
  }

  // Query in chunks of 50 to avoid overly long JQL clauses
  for (let i = 0; i < uniqueKeys.length; i += 50) {
    const chunk = uniqueKeys.slice(i, i + 50);
    const jql = `key in (${chunk.map((k) => `"${escapeJqlValue(k)}"`).join(', ')})`;
    try {
      const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jql,
          maxResults: 50,
          fields: ['summary', 'description', 'issuetype', 'status', 'labels'],
        }),
      });
      if (!res.ok) {
        // Non-fatal fallback: continue with partial metadata if user lacks browse on one linked issue
        continue;
      }
      const data = (await res.json()) as JiraSearchJqlResponse;
      for (const issue of data.issues ?? []) {
        result.set(issue.key, issue);
      }
    } catch {
      // Ignore batch error so primary issue evaluation still completes gracefully
    }
  }
  return result;
}

export async function getProjectVersions(projectKey: string): Promise<ProjectVersionInfo[]> {
  try {
    const res = await api.asUser().requestJira(
      route`/rest/api/3/project/${projectKey}/versions`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    const versions = (await res.json()) as JiraVersionField[];
    return (versions ?? [])
      .filter((v) => !v.archived)
      .map((v) => ({
        id: v.id,
        name: v.name,
        released: Boolean(v.released),
        archived: Boolean(v.archived),
      }));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch versions for project ${projectKey}: ${message}`);
  }
}

export function buildReleaseIssuesJql(
  projectKey: string,
  fixVersion: string,
  verificationLabel: string,
): string {
  const safeProject = escapeJqlValue(projectKey.trim().toUpperCase());
  const safeVersion = escapeJqlValue(fixVersion.trim());
  const safeLabel = escapeJqlValue(verificationLabel.trim() || 'verification-test');

  // Include issues with no labels at all (Jira JQL `labels != X` excludes unlabeled issues)
  return `project = "${safeProject}" AND fixVersion = "${safeVersion}" AND (labels IS EMPTY OR labels != "${safeLabel}") ORDER BY key ASC`;
}

export async function searchReleaseIssues(
  projectKey: string,
  fixVersion: string,
  verificationLabel: string,
): Promise<JiraIssueRaw[]> {
  const jql = buildReleaseIssuesJql(projectKey, fixVersion, verificationLabel);

  const issues: JiraIssueRaw[] = [];
  let nextPageToken: string | undefined;

  try {
    do {
      const bodyPayload: {
        jql: string;
        maxResults: number;
        fields: string[];
        nextPageToken?: string;
      } = {
        jql,
        maxResults: 50,
        fields: [
          'summary',
          'issuetype',
          'status',
          'assignee',
          'fixVersions',
          'issuelinks',
          'subtasks',
          'labels',
          'project',
        ],
      };
      if (nextPageToken) {
        bodyPayload.nextPageToken = nextPageToken;
      }

      const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });

      if (!res.ok) {
        throw new Error(await parseErrorMessage(res));
      }

      const data = (await res.json()) as JiraSearchJqlResponse;
      if (Array.isArray(data.issues)) {
        issues.push(...data.issues);
      }
      nextPageToken = data.nextPageToken;
    } while (nextPageToken);

    return issues;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to query release issues for ${projectKey} (${fixVersion}): ${message}`);
  }
}

function buildVerificationProtocolAdf(parentIssueKey: string, parentSummary: string): object {
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: 'ProofDrift Verification Protocol' }],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Parent Change Request: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: `${parentIssueKey} — ${parentSummary}` },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 4 },
        content: [{ type: 'text', text: '1. Preconditions' }],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Requirement specification reviewed and approved in Confluence.' }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Target build deployed to validated verification environment.' }],
              },
            ],
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 4 },
        content: [{ type: 'text', text: '2. Test Steps' }],
      },
      {
        type: 'orderedList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Execute functional and boundary verification cases covering the change scope.' }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Verify risk mitigation controls operate as specified.' }],
              },
            ],
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 4 },
        content: [{ type: 'text', text: '3. Expected Result' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'All acceptance criteria pass with zero critical or unmitigated defects.' }],
      },
      {
        type: 'heading',
        attrs: { level: 4 },
        content: [{ type: 'text', text: '4. Actual Evidence' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Attach test execution logs, screenshots, or automated CI run results before transitioning to Done.' }],
      },
    ],
  };
}

async function attemptCreateIssue(
  projectId: string,
  issueTypeName: string,
  summary: string,
  labels: string[],
  fixVersionIds: Array<{ id: string }>,
  descriptionAdf: object,
): Promise<JiraCreateIssueResponse> {
  const fields: Record<string, unknown> = {
    project: { id: projectId },
    issuetype: { name: issueTypeName },
    summary,
    labels,
    description: descriptionAdf,
  };
  if (fixVersionIds.length > 0) {
    fields.fixVersions = fixVersionIds;
  }

  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }

  return (await res.json()) as JiraCreateIssueResponse;
}

export async function createVerificationTask(
  parentIssueKey: string,
  config: ProjectComplianceConfig,
  customSummary?: string,
): Promise<CreateVerificationResult> {
  const parent = await getIssue(parentIssueKey);
  const projectId = parent.fields.project?.id;
  if (!projectId) {
    throw new Error(`Could not determine project ID for parent issue ${parentIssueKey}`);
  }

  const rawSummary = customSummary?.trim()
    ? customSummary.trim()
    : `Verify: ${parent.fields.summary}`;
  const summary = rawSummary.length > 250 ? `${rawSummary.slice(0, 247)}...` : rawSummary;

  const labels = Array.from(
    new Set([config.verificationLabel || 'verification-test', 'tracegate-evidence']),
  );
  const fixVersionIds = (parent.fields.fixVersions ?? []).map((v) => ({ id: v.id }));
  const descriptionAdf = buildVerificationProtocolAdf(parent.key, parent.fields.summary);

  let usedIssueType = config.verificationIssueType || 'Task';
  let created: JiraCreateIssueResponse;

  try {
    created = await attemptCreateIssue(
      projectId,
      usedIssueType,
      summary,
      labels,
      fixVersionIds,
      descriptionAdf,
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const shouldFallbackToTask =
      usedIssueType.toLowerCase() !== 'task' &&
      (errMsg.toLowerCase().includes('issuetype') || errMsg.toLowerCase().includes('issue type'));

    if (!shouldFallbackToTask) {
      throw new Error(`Failed to create verification task for ${parentIssueKey}: ${errMsg}`);
    }

    usedIssueType = 'Task';
    try {
      created = await attemptCreateIssue(
        projectId,
        usedIssueType,
        summary,
        labels,
        fixVersionIds,
        descriptionAdf,
      );
    } catch (fallbackErr) {
      const fallbackMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
      throw new Error(`Failed to create fallback Task for ${parentIssueKey}: ${fallbackMsg}`);
    }
  }

  // Link the created verification ticket back to the parent Change Request
  try {
    const linkRes = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: { name: 'Relates' },
        inwardIssue: { key: created.key },
        outwardIssue: { key: parent.key },
      }),
    });
    if (!linkRes.ok) {
      throw new Error(await parseErrorMessage(linkRes));
    }
  } catch (linkErr) {
    const linkMsg = linkErr instanceof Error ? linkErr.message : String(linkErr);
    throw new Error(
      `Created verification task ${created.key}, but failed to link it to ${parent.key}: ${linkMsg}`,
    );
  }

  const origin = await browserOrigin(parent.self || created.self);
  const issueUrl = origin ? `${origin}/browse/${created.key}` : `/browse/${created.key}`;

  return {
    issueKey: created.key,
    issueUrl,
    summary,
    issueType: usedIssueType,
  };
}

export async function postAuditComment(
  issueKey: string,
  params: {
    signerName: string;
    signedAt: string;
    framework: string;
    shortSeal: string;
    rationale: string;
    selfSignOffOverride: boolean;
  },
): Promise<void> {
  const overrideNote = params.selfSignOffOverride
    ? ' [Solo Demo Mode: Self-Approval Override]'
    : '';
  const bodyAdf = {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: `ProofDrift QA Sign-Off Recorded${overrideNote}`,
            marks: [{ type: 'strong' }],
          },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `Framework: ${params.framework}` }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `Signed By: ${params.signerName}` }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `Timestamp (UTC): ${params.signedAt}` }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `SHA-256 Evidence Seal: ${params.shortSeal}` }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `Rationale: ${params.rationale}` }],
              },
            ],
          },
        ],
      },
    ],
  };

  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: bodyAdf }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to post audit trail comment to ${issueKey}: ${message}`);
  }
}

export async function requirePermission(target: string, admin = false,
  request = (path: ReturnType<typeof route>) => api.asUser().requestJira(path)) {
  const permission = admin ? 'ADMINISTER_PROJECTS' : 'EDIT_ISSUES';
  const path = admin
    ? route`/rest/api/3/mypermissions?projectKey=${target}&permissions=${permission}`
    : route`/rest/api/3/mypermissions?issueKey=${target}&permissions=${permission}`;
  const res = await request(path);
  if (!res.ok || !(await res.json()).permissions?.[permission]?.havePermission) {
    throw new Error('Required Jira permission: ' + permission);
  }
}

interface HistoryPage {
  values: {created: string; items: {fieldId?: string; field?: string; from?: string; to?: string}[]}[];
  isLast: boolean;
  startAt: number;
}

// The test was complete when the tester recorded Pass. Its first later
// transition out of Done retires that result, even if it is Done again now.
export async function lastReopening(
  key: string, recordedAt: string,
  load = async (start: number): Promise<HistoryPage> => {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/changelog?startAt=${start}&maxResults=100`);
    if (!res.ok) throw new Error('History unavailable');
    return res.json();
  },
  isDone = async (id: string) => {
    const res = await api.asUser().requestJira(route`/rest/api/3/status/${id}`);
    const category = res.ok && (await res.json()).statusCategory?.key;
    if (!category) throw new Error('Unknown status');
    return category === 'done';
  },
  categories = new Map<string,boolean>(),
  history?: {completedAt?:string},
) {
  let start = 0;
  let latest: string | undefined;

  for (;;) {
    const page = await load(start);
    if (page.startAt !== start || typeof page.isLast !== 'boolean') throw new Error('Incomplete history');
    for (const event of page.values) {
      const time = Date.parse(event.created);
      if (!Number.isFinite(time)) throw new Error('Invalid history date');
      if (time <= Date.parse(recordedAt)) continue;
      for (const change of event.items) {
        if ((change.fieldId ?? change.field) !== 'status') continue;
        if (!change.to) throw new Error('Missing destination status');
        if (!categories.has(change.to)) categories.set(change.to, await isDone(change.to));
        if (!categories.get(change.to)) { latest = new Date(time).toISOString(); if(history)delete history.completedAt; }
        else if(history && latest)history.completedAt=new Date(time).toISOString();
      }
    }
    if (page.isLast) return latest;
    if (!page.values.length) throw new Error('Incomplete history');
    start += page.values.length;
  }
}
