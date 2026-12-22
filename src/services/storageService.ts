import {boundedResult} from './wording';
import { kvs } from '@forge/kvs';
import {
  ProjectComplianceConfig,
  QaSignOff,
  RiskAssessment,
  SnapshotRecord,
  TestResult,
} from '../types';

function sanitizeKeySegment(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function getDefaultProjectConfig(projectKey: string): ProjectComplianceConfig {
  return {
    projectKey: projectKey.toUpperCase(),
    framework: 'ISO_13485',
    confluenceSpaceKey: '',
    verificationIssueType: 'Task',
    verificationLabel: 'verification-test',
    enforceSegregationOfDuties: true,
  };
}

export async function getProjectConfig(projectKey: string): Promise<ProjectComplianceConfig> {
  const normalizedKey = projectKey.trim().toUpperCase();
  const key = `config:project:${sanitizeKeySegment(normalizedKey)}`;
  const stored = await kvs.get<ProjectComplianceConfig>(key);
  if (!stored) {
    return getDefaultProjectConfig(normalizedKey);
  }
  return {
    ...getDefaultProjectConfig(normalizedKey),
    ...stored,
    projectKey: normalizedKey,
  };
}

export async function saveProjectConfig(
  config: ProjectComplianceConfig,
): Promise<ProjectComplianceConfig> {
  const normalized: ProjectComplianceConfig = {
    projectKey: config.projectKey.trim().toUpperCase(),
    framework: config.framework,
    qaRoleId: config.qaRoleId ?? "", protectedTypeIds: config.protectedTypeIds ?? [],
    confluenceSpaceKey: config.confluenceSpaceKey.trim().toUpperCase(),
    verificationIssueType: config.verificationIssueType.trim() || 'Task',
    verificationLabel: config.verificationLabel.trim() || 'verification-test',
    enforceSegregationOfDuties: Boolean(config.enforceSegregationOfDuties),
  };
  const key = `config:project:${sanitizeKeySegment(normalized.projectKey)}`;
  await kvs.set(key, normalized);
  return normalized;
}

export async function getRiskAssessment(issueKey: string): Promise<RiskAssessment | null> {
  const key = `risk:issue:${sanitizeKeySegment(issueKey.trim().toUpperCase())}`;
  const stored = await kvs.get<RiskAssessment>(key);
  return stored ?? null;
}

export async function saveRiskAssessment(
  assessment: RiskAssessment,
): Promise<RiskAssessment> {
  const normalizedIssueKey = assessment.issueKey.trim().toUpperCase();
  const normalized: RiskAssessment = {
    ...assessment,
    issueKey: normalizedIssueKey,
  };
  const key = `risk:issue:${sanitizeKeySegment(normalizedIssueKey)}`;
  await kvs.set(key, normalized);
  return normalized;
}

export async function getQaSignOff(issueKey: string): Promise<QaSignOff | null> {
  const key = `signoff:issue:${sanitizeKeySegment(issueKey.trim().toUpperCase())}`;
  const stored = await kvs.get<QaSignOff>(key);
  return stored ?? null;
}

export async function saveQaSignOff(signOff: QaSignOff): Promise<QaSignOff> {
  const normalizedIssueKey = signOff.issueKey.trim().toUpperCase();
  const normalized: QaSignOff = {
    ...signOff,
    issueKey: normalizedIssueKey,
  };
  const key = `signoff:issue:${sanitizeKeySegment(normalizedIssueKey)}`;
  if (normalized.id) await kvs.set(key + ':' + normalized.id, normalized);
  await kvs.set(key, normalized);
  return normalized;
}

export async function getLatestSnapshot(
  projectKey: string,
  fixVersion: string,
): Promise<SnapshotRecord | undefined> {
  const key = `snapshot:latest:${sanitizeKeySegment(projectKey.trim().toUpperCase())}:${sanitizeKeySegment(fixVersion)}`;
  const stored = await kvs.get<SnapshotRecord>(key);
  return stored ?? undefined;
}

export async function saveLatestSnapshot(
  projectKey: string,
  fixVersion: string,
  snapshot: SnapshotRecord,
): Promise<SnapshotRecord> {
  const key = `snapshot:latest:${sanitizeKeySegment(projectKey.trim().toUpperCase())}:${sanitizeKeySegment(fixVersion)}`;
  await kvs.set(key, snapshot);
  return snapshot;
}

export async function recordResult(parent: string, test: string, result: TestResult) {
  result = boundedResult(result);
  const key = 'result:' + parent + ':' + test;
  await kvs.set(key + ':' + result.id, result);
  await kvs.set(key, result);
}

export function latestResult(parent: string, test: string) {
  return kvs.get<TestResult>('result:' + parent + ':' + test);
}

export function invalidation(id: string) {
  return kvs.get<string>('invalid:' + id);
}

export async function invalidate(id: string, reason: string) {
  await kvs.set('invalid:' + id, reason);
}

export const gitReviewFor=(key:string)=>kvs.get<import('../reviewer').ImportedReview>('pd-git:'+key);
