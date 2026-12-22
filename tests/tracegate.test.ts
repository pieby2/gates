import {simulate} from '../src/impact';
import * as revisionService from '../src/services/revisions';
import { demoRelease } from '../src/services/demoRelease';
import { releaseInsights, timeline } from '../src/releaseInsights';
import * as jira from '../src/services/jiraService';
import * as storage from '../src/services/storageService';
import { evaluateIssueTraceability, recordQaSignOffForIssue } from '../src/services/traceabilityService';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEvidenceFingerprint,
  formatShortSeal,
  verifyEvidenceFingerprint,
} from '../src/services/auditHashService';
import {
  buildAuditSnapshotMarkdown,
  buildAuditSnapshotStorageHtml,
} from '../src/services/confluenceService';
import { requirePermission, lastReopening, buildReleaseIssuesJql } from '../src/services/jiraService';
import { getDefaultProjectConfig } from '../src/services/storageService';
import {
  calculateRiskLevel,
  evaluateIssueFromData,
} from '../src/services/traceabilityService';
import type { JiraIssueRaw, JiraRemoteLinkRaw } from '../src/services/jiraService';
import type { TestEvidence, QaSignOff, RiskAssessment } from '../src/types';

function makeBaseIssue(overrides?: Partial<JiraIssueRaw['fields']>): JiraIssueRaw {
  return {
    id: '10001',
    key: 'MED-104',
    self: 'https://medcore.atlassian.net/rest/api/3/issue/10001',
    fields: {
      summary: 'Update Infusion Pump Bolus Rate Limit',
      issuetype: { name: 'Story' },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { accountId: 'dev-user-1', displayName: 'Alex Developer' },
      fixVersions: [{ id: 'v1', name: 'v2.4.0-FDA' }],
      issuelinks: [],
      subtasks: [],
      labels: [],
      project: { id: '100', key: 'MED', name: 'MedCore Infusion Pump' },
      ...overrides,
    },
  };
}

function makeConfluenceRemoteLink(url: string, title = 'Bolus Rate Requirement Spec'): JiraRemoteLinkRaw {
  return {
    id: 501,
    application: { type: 'com.atlassian.confluence', name: 'Confluence' },
    object: { url, title },
  };
}

describe('auditHashService', () => {
  it('computes a deterministic SHA-256 fingerprint independent of artifact ordering', () => {
    const hashA = computeEvidenceFingerprint({
      issueKey: 'med-104',
      requirementArtifacts: [
        { id: '1', title: 'Req B', url: 'https://site/wiki/spaces/QMS/pages/2' },
        { id: '2', title: 'Req A', url: 'https://site/wiki/spaces/QMS/pages/1' },
      ],
      riskAssessment: {
        issueKey: 'MED-104',
        severity: 4,
        probability: 3,
        score: 12,
        level: 'High',
        mitigationSummary: 'Hardware clamp + software watchdog limit.',
        assessedByAccountId: 'u1',
        assessedByName: 'Alex',
        assessedAt: '2026-12-14T10:00:00.000Z',
      },
      verificationArtifacts: [
        { id: 'MED-109', title: 'Test 1', url: 'https://site/browse/MED-109', statusCategory: 'done' },
        { id: 'MED-110', title: 'Test 2', url: 'https://site/browse/MED-110', statusCategory: 'done' },
      ],
    });

    const hashB = computeEvidenceFingerprint({
      issueKey: 'MED-104',
      requirementArtifacts: [
        { id: '2', title: 'Req A', url: 'https://site/wiki/spaces/QMS/pages/1' },
        { id: '1', title: 'Req B', url: 'https://site/wiki/spaces/QMS/pages/2' },
      ],
      riskAssessment: {
        issueKey: 'MED-104',
        severity: 4,
        probability: 3,
        score: 12,
        level: 'High',
        mitigationSummary: 'Hardware clamp + software watchdog limit.',
        assessedByAccountId: 'u1',
        assessedByName: 'Alex',
        assessedAt: '2026-12-14T10:00:00.000Z',
      },
      verificationArtifacts: [
        { id: 'MED-110', title: 'Test 2', url: 'https://site/browse/MED-110', statusCategory: 'done' },
        { id: 'MED-109', title: 'Test 1', url: 'https://site/browse/MED-109', statusCategory: 'done' },
      ],
    });

    assert.equal(hashA, hashB);
    assert.equal(hashA.length, 64);
    assert.equal(formatShortSeal(hashA).length, 16);
  });

  it('detects tampering when verification status changes', () => {
    const baseInput = {
      issueKey: 'MED-104',
      requirementArtifacts: [{ id: '1', title: 'Req', url: 'https://site/wiki/spaces/QMS/pages/1' }],
      riskAssessment: null,
      verificationArtifacts: [
        { id: 'MED-109', title: 'Test', url: 'https://site/browse/MED-109', statusCategory: 'done' as const },
      ],
    };
    const stored = computeEvidenceFingerprint(baseInput);
    assert.equal(verifyEvidenceFingerprint(stored, baseInput), true);

    const reopened = {
      ...baseInput,
      verificationArtifacts: [
        {
          id: 'MED-109',
          title: 'Test',
          url: 'https://site/browse/MED-109',
          statusCategory: 'indeterminate' as const,
        },
      ],
    };
    assert.equal(verifyEvidenceFingerprint(stored, reopened), false);
  });
});

describe('calculateRiskLevel', () => {
  it('maps severity x probability ranges accurately', () => {
    assert.equal(calculateRiskLevel(1), 'Low');
    assert.equal(calculateRiskLevel(4), 'Low');
    assert.equal(calculateRiskLevel(5), 'Medium');
    assert.equal(calculateRiskLevel(9), 'Medium');
    assert.equal(calculateRiskLevel(10), 'High');
    assert.equal(calculateRiskLevel(15), 'High');
    assert.equal(calculateRiskLevel(16), 'Critical');
    assert.equal(calculateRiskLevel(25), 'Critical');
  });
});

const evidence = { result: {id: 'pass-1', outcome: 'Pass' as const, notes: 'All checks passed', testerId: 'tester', tester: 'Tester', recordedAt: '2026-12-14T10:00:00Z'} };
const results = new Map([['MED-109', evidence]]);
describe('evaluateIssueFromData 4-Point Gate Engine', () => {
  it('scores 0% when no gates are satisfied', () => {
    const report = evaluateIssueFromData({
      issue: makeBaseIssue(),
      remoteLinks: [],
      detailsMap: new Map(),
      config: getDefaultProjectConfig('MED'),
      riskAssessment: null,
      qaSignOff: null,
    });

    assert.equal(report.readinessScore, 0);
    assert.equal(report.isAuditReady, false);
    assert.equal(report.gates.requirement.passed, false);
    assert.equal(report.gates.risk.passed, false);
    assert.equal(report.gates.verification.passed, false);
    assert.equal(report.gates.qaSignOff.passed, false);
  });

  it('blocks High risk assessment if mitigation summary is shorter than 10 chars', () => {
    const shortRisk: RiskAssessment = {
      issueKey: 'MED-104',
      severity: 4,
      probability: 3,
      score: 12,
      level: 'High',
      mitigationSummary: 'Too short',
      assessedByAccountId: 'dev-user-1',
      assessedByName: 'Alex Developer',
      assessedAt: '2026-12-14T10:00:00.000Z',
    };

    const report = evaluateIssueFromData({
      issue: makeBaseIssue(),
      remoteLinks: [makeConfluenceRemoteLink('https://medcore.atlassian.net/wiki/spaces/QMS/pages/42')],
      detailsMap: new Map(),
      config: getDefaultProjectConfig('MED'),
      riskAssessment: shortRisk,
      qaSignOff: null,
    });

    assert.equal(report.gates.requirement.passed, true);
    assert.equal(report.gates.risk.passed, false);
    assert.equal(report.readinessScore, 25);
  });

  it('scores 100% when all 4 gates pass with independent QA sign-off and valid SHA-256 seal', () => {
    const testIssue: JiraIssueRaw = {
      id: '10099',
      key: 'MED-109',
      self: 'https://medcore.atlassian.net/rest/api/3/issue/10099',
      fields: {
        summary: 'Verify: Update Infusion Pump Bolus Rate Limit',
        issuetype: { name: 'Task' },
        status: { name: 'Done', statusCategory: { key: 'done' } },
        assignee: null,
        labels: ['verification-test', 'tracegate-evidence'],
      },
    };

    const issue = makeBaseIssue({
      issuelinks: [
        {
          id: 'l1',
          type: { name: 'Relates' },
          inwardIssue: {
            id: testIssue.id,
            key: testIssue.key,
            fields: {
              summary: testIssue.fields.summary,
              issuetype: testIssue.fields.issuetype,
              status: testIssue.fields.status,
            },
          },
        },
      ],
    });

    const remoteLinks = [
      makeConfluenceRemoteLink('https://medcore.atlassian.net/wiki/spaces/QMS/pages/42'),
    ];
    const detailsMap = new Map<string, JiraIssueRaw>([['MED-109', testIssue]]);
    const riskAssessment: RiskAssessment = {
      issueKey: 'MED-104',
      severity: 4,
      probability: 3,
      score: 12,
      level: 'High',
      mitigationSummary: 'Dual-channel bolus rate clamp enforced in firmware.',
      assessedByAccountId: 'dev-user-1',
      assessedByName: 'Alex Developer',
      assessedAt: '2026-12-14T10:00:00.000Z',
    };

    const fingerprint = computeEvidenceFingerprint({
      issueKey: 'MED-104',
      requirementArtifacts: [
        { id: '501', title: 'Bolus Rate Requirement Spec', url: remoteLinks[0].object.url },
      ],
      riskAssessment,
      verificationArtifacts: [
        {
          id: 'MED-109',
          title: 'MED-109: Verify: Update Infusion Pump Bolus Rate Limit',
          url: 'https://medcore.atlassian.net/browse/MED-109',
          status: 'Done',
          evidence,
          statusCategory: 'done',
        },
      ],
    });

    const qaSignOff: QaSignOff = {
      issueKey: 'MED-104',
      signedByAccountId: 'qa-user-2',
      signedByName: 'Priya QA',
      signedAt: '2026-12-14T12:00:00.000Z',
      rationale: 'All verification steps and bounds checks passed.',
      evidenceFingerprint: fingerprint,
      selfSignOffOverride: false,
    };

    const readyReport = evaluateIssueFromData({
      evidence: results,
      issue,
      remoteLinks,
      detailsMap,
      config: getDefaultProjectConfig('MED'),
      riskAssessment,
      qaSignOff,
    });

    assert.equal(readyReport.readinessScore, 100);
    assert.equal(readyReport.isAuditReady, true);
    assert.equal(readyReport.sealInvalidated, false);

    const base = { issue, remoteLinks, detailsMap, config: getDefaultProjectConfig('MED'), riskAssessment, qaSignOff };
    const unavailable = evaluateIssueFromData({...base, evidence: new Map([
      ['MED-109', {...evidence, unavailable: true}],
    ])});
    assert.equal(unavailable.sealInvalidated, false);
    assert.equal(unavailable.isAuditReady, false);
    assert.match(unavailable.gates.verification.detail, /Verification unavailable/);
    assert.equal(evaluateIssueFromData({...base, evidence: results}).isAuditReady, true);
    assert.equal(evaluateIssueFromData({...base, evidence: results, revoked: 'Prior change'}).isAuditReady, false);
    assert.equal(evaluateIssueFromData({...base, evidence: results, incomplete: true}).sealInvalidated, false);

    const reopened = evaluateIssueFromData({...base, evidence: new Map([
      ['MED-109', {...evidence, reopenedAt: '2026-12-14T13:00:00Z'}],
    ])});
    assert.equal(reopened.readinessScore, 50);
    assert.equal(reopened.sealInvalidated, true);
    assert.match(reopened.gates.verification.detail, /MED-109.*Retest/);
    const retry = new Map([['MED-109', {result: {...evidence.result, id: 'pass-2', recordedAt: '2026-12-14T14:00:00Z'}}]]);
    const retested = evaluateIssueFromData({...base, evidence: retry});
    assert.equal(retested.readinessScore, 75);
    assert.equal(retested.sealInvalidated, true);
    const fresh = {...qaSignOff, signedAt: '2026-12-14T15:00:00Z', evidenceFingerprint: retested.evidenceVersion!};
    assert.equal(evaluateIssueFromData({...base, evidence: retry, qaSignOff: fresh}).readinessScore, 100);

    // Reopening the verification ticket invalidates the SHA-256 seal and drops score to 50%
    const reopenedTest: JiraIssueRaw = {
      ...testIssue,
      fields: {
        ...testIssue.fields,
        status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      },
    };
    const invalidatedReport = evaluateIssueFromData({
      evidence: results,
      issue,
      remoteLinks,
      detailsMap: new Map([['MED-109', reopenedTest]]),
      config: getDefaultProjectConfig('MED'),
      riskAssessment,
      qaSignOff,
    });

    assert.equal(invalidatedReport.sealInvalidated, true);
    assert.equal(invalidatedReport.gates.verification.passed, false);
    assert.equal(invalidatedReport.gates.qaSignOff.passed, false);
    assert.equal(invalidatedReport.readinessScore, 50);
    assert.equal(invalidatedReport.isAuditReady, false);
  });

  it('enforces Segregation of Duties unless disabled in project config', () => {
    const testIssue: JiraIssueRaw = {
      id: '10099',
      key: 'MED-109',
      self: 'https://medcore.atlassian.net/rest/api/3/issue/10099',
      fields: {
        summary: 'Verify bolus',
        issuetype: { name: 'Task' },
        status: { name: 'Done', statusCategory: { key: 'done' } },
        assignee: null,
        labels: ['verification-test'],
      },
    };
    const issue = makeBaseIssue({
      issuelinks: [{ id: 'l1', type: { name: 'Relates' }, inwardIssue: { id: '10099', key: 'MED-109' } }],
    });
    const remoteLinks = [
      makeConfluenceRemoteLink('https://medcore.atlassian.net/wiki/spaces/QMS/pages/42'),
    ];
    const riskAssessment: RiskAssessment = {
      issueKey: 'MED-104',
      severity: 2,
      probability: 2,
      score: 4,
      level: 'Low',
      mitigationSummary: 'Standard check',
      assessedByAccountId: 'dev-user-1',
      assessedByName: 'Alex Developer',
      assessedAt: '2026-12-14T10:00:00.000Z',
    };
    const fingerprint = computeEvidenceFingerprint({
      issueKey: 'MED-104',
      requirementArtifacts: [{ id: '501', title: 'Req', url: remoteLinks[0].object.url }],
      riskAssessment,
      verificationArtifacts: [
        { id: 'MED-109', title: 'Verify bolus', evidence, url: 'https://medcore.atlassian.net/browse/MED-109', statusCategory: 'done' },
      ],
    });
    const selfSignOff: QaSignOff = {
      issueKey: 'MED-104',
      signedByAccountId: 'dev-user-1',
      signedByName: 'Alex Developer',
      signedAt: '2026-12-14T12:00:00.000Z',
      rationale: 'Self-signed test',
      evidenceFingerprint: fingerprint,
      selfSignOffOverride: false,
    };

    const enforced = evaluateIssueFromData({
      evidence: results,
      issue,
      remoteLinks,
      detailsMap: new Map([['MED-109', testIssue]]),
      config: { ...getDefaultProjectConfig('MED'), enforceSegregationOfDuties: true },
      riskAssessment,
      qaSignOff: selfSignOff,
    });
    assert.equal(enforced.gates.qaSignOff.passed, false);
    assert.equal(enforced.readinessScore, 75);

    const demoMode = evaluateIssueFromData({
      evidence: results,
      issue,
      remoteLinks,
      detailsMap: new Map([['MED-109', testIssue]]),
      config: { ...getDefaultProjectConfig('MED'), enforceSegregationOfDuties: false },
      riskAssessment,
      qaSignOff: { ...selfSignOff, selfSignOffOverride: true },
    });
    assert.equal(demoMode.gates.qaSignOff.passed, true);
    assert.equal(demoMode.readinessScore, 100);
  });
});

describe('confluenceService storage HTML builder', () => {
  it('escapes XML special characters safely in Confluence Storage Format', () => {
    const report = evaluateIssueFromData({
      issue: makeBaseIssue({ summary: 'Pump <Bolus> & "Rate" Check' }),
      remoteLinks: [],
      detailsMap: new Map(),
      config: getDefaultProjectConfig('MED'),
      riskAssessment: null,
      qaSignOff: null,
    });

    const html = buildAuditSnapshotStorageHtml({
      matrix: {
        projectKey: 'MED',
        fixVersion: 'v2.4.0-FDA',
        framework: 'FDA_21_CFR_11',
        totalIssues: 1,
        readyCount: 0,
        blockedCount: 1,
        averageScore: 0,
        rows: [report],
      },
      generatedAt: '2026-12-15T12:00:00.000Z',
      generatedBy: 'Priya & QA <Lead>',
    });

    assert.ok(html.includes('FDA 21 CFR Part 11'));
    assert.ok(html.includes('Pump &lt;Bolus&gt; &amp; &quot;Rate&quot; Check'));
    assert.ok(html.includes('Priya &amp; QA &lt;Lead&gt;'));
    assert.ok(html.includes('RELEASE BLOCKED'));
  });

  it('builds a clean Markdown fallback Audit Snapshot report', () => {
    const report = evaluateIssueFromData({
      issue: makeBaseIssue(),
      remoteLinks: [],
      detailsMap: new Map(),
      config: getDefaultProjectConfig('MED'),
      riskAssessment: null,
      qaSignOff: null,
    });

    const md = buildAuditSnapshotMarkdown({
      matrix: {
        projectKey: 'MED',
        fixVersion: 'v2.4.0-FDA',
        framework: 'ISO_13485',
        totalIssues: 1,
        readyCount: 0,
        blockedCount: 1,
        averageScore: 0,
        rows: [report],
      },
      generatedAt: '2026-12-15T12:00:00.000Z',
      generatedBy: 'Priya QA',
    });

    assert.ok(md.includes('# ProofDrift Compliance Audit Snapshot — MED / v2.4.0-FDA'));
    assert.ok(md.includes('| **MED-104**: Update Infusion Pump Bolus Rate Limit |'));
    assert.ok(md.includes('BLOCKED (0%)'));
  });
});

describe('jiraService JQL builder', () => {
  it('includes labels IS EMPTY so unlabeled Change Requests are not excluded', () => {
    const jql = buildReleaseIssuesJql('med', 'v2.4.0-FDA', 'verification-test');
    assert.equal(
      jql,
      'project = "MED" AND fixVersion = "v2.4.0-FDA" AND (labels IS EMPTY OR labels != "verification-test") ORDER BY key ASC',
    );
  });
});


describe('Jira history since the last Pass', () => {
  const at = '2026-12-14T10:00:00Z';
  const change = (hour: string, to: string) => ({
    created: '2026-12-14T' + hour + ':00:00Z', items: [{fieldId: 'status', to}],
  });
  const isDone = async (id: string) => id === '3';

  it('finds a reopened and restored test across pages, ignoring earlier changes', async () => {
    const load = async (startAt: number) => ({
      startAt, isLast: startAt > 0,
      values: startAt ? [change('11','1'), change('12','3')] : [change('09','1')],
    });
    assert.equal(await lastReopening('T-1', at, load, isDone), '2026-12-14T11:00:00.000Z');
    assert.equal(await lastReopening('T-1', '2026-12-14T13:00:00Z', load, isDone), undefined);
  });
  it('rejects a partial history instead of treating a failed second page as clean', async () => {
    await assert.rejects(lastReopening('T-1', at, async startAt => {
      if (startAt) throw new Error('rate limited');
      return {startAt, isLast: false, values: [change('09','3')]};
    }, isDone), /rate limited/);
  });
  it('handles repeated events and rejects unknown status metadata', async () => {
    const load = async () => ({startAt: 0, isLast: true, values: [change('11','1'), change('11','1')]});
    assert.equal(await lastReopening('T-1', at, load, isDone), '2026-12-14T11:00:00.000Z');
    await assert.rejects(lastReopening('T-1', at, load, async () => {throw new Error('unknown');}));
  });
});

describe('Explicit results', () => {
  const keys = ['MED-109', 'MED-110'];
  const detailsMap = new Map(keys.map(key => [key, {...makeBaseIssue({
    issuetype: {name: 'Test'}, status: {name:'Done', statusCategory:{key:'done'}},
  }), key}]));
  const issue = makeBaseIssue({issuelinks: keys.map(key => ({
    id: key, type: {name:'Relates'}, outwardIssue: {id:key,key},
  }))});
  const base = {issue, detailsMap, remoteLinks: [], riskAssessment: null, qaSignOff:null, config:getDefaultProjectConfig('MED')};
  it('never treats Done alone or a partial set of Pass results as passed', () => {
    assert.equal(evaluateIssueFromData(base).gates.verification.passed, false);
    assert.equal(evaluateIssueFromData({...base,evidence:results}).gates.verification.passed, false);
  });
  it('blocks Fail even when both tasks are Done', () => {
    const report = evaluateIssueFromData({...base, evidence:new Map<string, TestEvidence>([
      ['MED-109',evidence], ['MED-110',{result:{...evidence.result,outcome:'Fail' as const}}],
    ])});
    assert.match(report.gates.verification.detail, /MED-110.*Failed/);
    assert.equal(report.gates.verification.passed,false);
  });
});

describe('Jira write permissions', () => {
  it('rejects editing settings without project administration', async () => {
    await assert.rejects(requirePermission('MED', true, async () => Response.json({
      permissions: {EDIT_ISSUES:{havePermission:true}},
    })), /ADMINISTER_PROJECTS/);
  });
  it('rejects a failed permission lookup', async () => {
    await assert.rejects(requirePermission('MED-104', false, async () => new Response(null,{status:403})), /EDIT_ISSUES/);
  });
});

describe('Signed evidence lifecycle with simulated Jira and storage', () => {
  it('preserves a signature during outage and isolates old invalidations after retest', async t => {
    const test = {...makeBaseIssue({issuetype:{name:'Test'},status:{name:'Done',statusCategory:{key:'done'}}}),key:'MED-109'};
    const issue = makeBaseIssue({issuelinks:[{
      id:'1', type:{name:'Relates'}, outwardIssue:{key:test.key,id:test.id},
    }]});
    let signed: QaSignOff | null = null;
    let result = {...evidence.result,requirements:{'PAGE-42':'v1'}};
    t.mock.method(revisionService,'pageRevision',async ()=>'v1');
    let history: 'clean' | 'unavailable' | 'reopened' = 'clean';
    const invalid = new Map<string,string>();
    t.mock.method(jira,'getIssueWithRemoteLinks',async () => ({
      issue,remoteLinks:[makeConfluenceRemoteLink('https://medcore.atlassian.net/wiki/spaces/QMS/pages/42')],
    }));
    t.mock.method(jira,'getIssuesDetailsByKeys',async () => new Map([[test.key,test]]));
    t.mock.method(jira,'getCurrentUser',async () => ({accountId:'reviewer',displayName:'Reviewer'}));
    t.mock.method(jira,'postAuditComment',async () => {});
    t.mock.method(jira,'lastReopening',async () => {
      if (history === 'unavailable') throw new Error('Temporary failure');
      return history === 'reopened' ? '2026-12-15T00:00:00Z' : undefined;
    });
    t.mock.method(storage,'getProjectConfig',async () => getDefaultProjectConfig('MED'));
    t.mock.method(storage,'getRiskAssessment',async () => ({
      issueKey:issue.key,severity:1,probability:2,level:'Low',score:2,mitigationSummary:'Boundary checks',
      assessedAt:'2026-12-14T08:00:00Z',assessedByName:'Tester',assessedByAccountId:'tester',
    }));
    let imported=false; t.mock.method(storage,'gitReviewFor',async()=>imported?{id:'rev-1',head:'abcd1234'}:undefined);
    t.mock.method(storage,'getQaSignOff',async () => signed);
    t.mock.method(storage,'saveQaSignOff',async (v:QaSignOff) => signed = v);
    t.mock.method(storage,'latestResult',async () => result);
    t.mock.method(storage,'invalidation',async (id:string) => invalid.get(id));
    t.mock.method(storage,'invalidate',async (id:string,reason:string) => invalid.set(id,reason));
    const check = () => evaluateIssueTraceability(issue.key);
    const sign = (evidenceVersion?:string) => recordQaSignOffForIssue({
      issueKey:issue.key,rationale:'Reviewed evidence',authenticatedAccountId:'reviewer',evidenceVersion,
    });
    issue.self = 'https://api.atlassian.com/ex/jira/cloud/rest/api/3/issue/10001';
    t.mock.method(jira, 'browserOrigin', async () => 'https://medcore.atlassian.net');
    const firstReport = await check();
    assert.equal(firstReport.gates.verification.artifacts[0].browserUrl,'https://medcore.atlassian.net/browse/MED-109');
    const original = firstReport.evidenceVersion;
    await sign(original);
    assert.equal((await check()).readinessScore,100);
    imported=true;
    const staleGit=await evaluateIssueTraceability(issue.key,{readOnly:true});
    assert.equal(staleGit.readinessScore,50);assert.equal(staleGit.sealInvalidated,true);assert.notEqual(staleGit.evidenceVersion,original);
    imported=false; history = 'unavailable';
    assert.equal((await check()).verificationUnavailable,true);
    assert.equal(invalid.size,0);
    history = 'clean';
    assert.equal((await check()).isAuditReady,true);
    history = 'reopened';
    assert.equal((await check()).readinessScore,50);
    history = 'clean';
    assert.equal((await check()).readinessScore,50);
    assert.equal(invalid.size,2);
    result = {...result,id:'new-result',recordedAt:'2026-12-16T10:00:00Z'};
    assert.equal((await check()).readinessScore,75);
    await assert.rejects(sign(original),/Evidence changed/);
    await sign((await check()).evidenceVersion);
    assert.equal((await check()).isAuditReady,true);
  });
});

describe('Release dashboard and Rovo decisions', () => {
  it('computes sample gates, risk distribution and recovery steps', () => {
    const m=demoRelease();
    const info=releaseInsights(m);
    assert.equal(m.rows.length,10);
    assert.equal(m.readyCount,6);
    assert.equal(info.decision,'NO-GO');
    assert.deepEqual(info.gates.map(g=>g.passed),[10,9,8,6]);
    assert.equal(info.risks.reduce((n,r)=>n+r.count,info.unassessed),10);
    assert.deepEqual(info.invalidated,['DEMO-101']);
    assert.equal(info.fewestStepsFirst[0],'DEMO-103');
    assert.equal(info.blockers[0].reopened[0].test,'TEST-101');
  });
  it('never approves an empty release and requires every row to pass', () => {
    const m=demoRelease();
    assert.equal(releaseInsights({...m,rows:[]}).decision,'NO DATA');
    assert.equal(releaseInsights({...m,rows:m.rows.filter(r=>r.isAuditReady)}).decision,'GO');
  });
  it('orders recorded events without inventing missing dates', () => {
    const events=timeline(demoRelease().rows[0]);
    assert.deepEqual(events.map(e=>e.at),events.map(e=>e.at).sort());
    assert.match(events.at(-1)!.label,/invalidated/);
  });
});

describe('Impact simulation and revision identity',()=>{
  it('simulates only direct dependants and never mutates the evaluated release',()=>{
    const m=demoRelease(),before=JSON.stringify(m);
    const plan=simulate(m,'REQ-101');
    assert.deepEqual(plan.affected.map(p=>p.key),['DEMO-101','DEMO-105','DEMO-106']);
    assert.equal(plan.approvalsLost,2);
    assert.equal(plan.retestCount,2);
    assert.equal(plan.untouched.length,7);
    assert.equal(plan.projected,m.averageScore-10);
    assert.equal(plan.affected[0].projected,50);
    assert.equal(JSON.stringify(m),before);
    assert.throws(()=>simulate(m,'MISSING'));
  });
  it('identifies page links and changed descriptions',()=>{
    assert.equal(revisionService.pageId('https://a.atlassian.net/wiki/spaces/M/pages/123/title'),'123');
    assert.equal(revisionService.pageId('https://a.atlassian.net/wiki/pages/viewpage.action?pageId=22'),'22');
    assert.notEqual(revisionService.contentRevision('Rate','5'),revisionService.contentRevision('Rate','10'));
    assert.notEqual(revisionService.contentRevision('Old','5'),revisionService.contentRevision('New','5'));
    assert.match(revisionService.difference({'PAGE-123':'v1'},{'PAGE-123':'v2'}),/v1.*v2/);
    assert.equal(revisionService.difference({'A':'same'},{'A':'same'}),'');
  });
  it('blocks stale Jira and Confluence baselines and accepts a fresh result',()=>{
    const req={...makeBaseIssue({summary:'Updated limit',description:'5'}),key:'REQ-1'};
    const test={...makeBaseIssue({issuetype:{name:'Test'},status:{name:'Done',statusCategory:{key:'done'}}}),key:'TEST-1'};
    const issue=makeBaseIssue({issuelinks:[req,test].map(t=>({id:t.key,type:{name:'Relates'},outwardIssue:t}))});
    const url='https://medcore.atlassian.net/wiki/spaces/QMS/pages/42';
    const base={issue,remoteLinks:[makeConfluenceRemoteLink(url)],detailsMap:new Map([[req.key,req],[test.key,test]]),config:getDefaultProjectConfig('MED'),qaSignOff:null,riskAssessment:null,trackRevisions:true,pageVersions:new Map([[url,'v2']])};
    const current=revisionService.revisions(evaluateIssueFromData(base).gates.requirement.artifacts);
    const evaluate=(requirements?:Record<string,string>)=>evaluateIssueFromData({...base,evidence:new Map([[test.key,{result:{...evidence.result,requirements}}]])}).gates.verification;
    assert.equal(evaluate().passed,false);
    assert.match(evaluate({...current,'PAGE-42':'v1'}).detail,/PAGE-42/);
    assert.match(evaluate({...current,'REQ-1':'old'}).detail,/REQ-1/);
    assert.equal(evaluate(current).passed,true);
  });
});
