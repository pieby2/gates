export type ComplianceFramework = 'FDA_21_CFR_11' | 'ISO_13485' | 'SOC2' | 'ASPICE';

export type RiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export interface ProjectComplianceConfig {
  qaRoleId?: string;
  protectedTypeIds?: string[];
  projectKey: string;
  framework: ComplianceFramework; // Default: 'ISO_13485'
  confluenceSpaceKey: string; // Target space for Audit Snapshots (e.g., 'QMS')
  verificationIssueType: string; // Default: 'Task' (or 'Test' if present in project)
  verificationLabel: string; // Default: 'verification-test'
  enforceSegregationOfDuties: boolean; // Default: true (can toggle off for solo-account demos)
}

export interface RiskAssessment {
  issueKey: string;
  severity: 1 | 2 | 3 | 4 | 5;
  probability: 1 | 2 | 3 | 4 | 5;
  score: number; // severity * probability (1–25)
  level: RiskLevel; // 1-4 Low, 5-9 Medium, 10-15 High, 16-25 Critical
  mitigationSummary: string;
  assessedByAccountId: string;
  assessedByName: string;
  assessedAt: string; // ISO-8601 timestamp
}

export interface TestResult {
  gitReviewId?:string;
  wording?: Record<string,import("../services/wording").Wording>;
  snapshotTruncated?: boolean;
  requirements?: Record<string,string>;
  id: string;
  outcome: 'Pass' | 'Fail';
  notes: string;
  recent?: Array<Pick<TestResult, 'outcome' | 'tester' | 'recordedAt'> & { reopenedAt?: string; completedAt?:string }>;
  testerId: string;
  tester: string;
  recordedAt: string;
}

export interface TestEvidence {
  completedAt?:string;
  equivalent?: boolean;
  pendingReview?: boolean;
  result?: TestResult;
  reopenedAt?: string;
  unavailable?: boolean;
  revisionChange?: string;
}

export interface QaSignOff {
  reviewOrigin?:string;
  requirements?: Record<string,string>;
  invalidatedAt?: string;
  previous?: Array<Pick<QaSignOff, 'signedAt' | 'signedByName' | 'selfSignOffOverride' | 'invalidatedAt'>>;
  id?: string;
  issueKey: string;
  signedByAccountId: string;
  signedByName: string;
  signedAt: string; // ISO-8601 timestamp
  rationale: string;
  evidenceFingerprint: string; // SHA-256 digest of requirement + risk + test state
  selfSignOffOverride: boolean; // True only if enforceSegregationOfDuties was disabled
}

export interface LinkedArtifact {
  id: string;
  title: string;
  url: string;
  browserUrl?: string;
  revision?: string;
  sourceKey?: string;
  evidence?: TestEvidence;
  decision?: string;
  status?: string;
  statusCategory?: 'new' | 'indeterminate' | 'done';
}

export interface GateItem {
  id: 'requirement' | 'risk' | 'verification' | 'qa_signoff';
  label: string;
  passed: boolean;
  detail: string;
  artifacts: LinkedArtifact[];
}

export interface IssueTraceabilityReport {
  verificationTask?: boolean;
  gitReview?:import('../reviewer').ImportedReview;
  issueKey: string;
  summary: string;
  issueType: string;
  status: string;
  assigneeAccountId?: string;
  assigneeName: string;
  fixVersions: string[];
  readinessScore: number; // 0, 25, 50, 75, or 100
  isAuditReady: boolean; // True when readinessScore === 100 && !sealInvalidated
  sealInvalidated: boolean; // True if linked evidence changed after QA sign-off
  gates: {
    requirement: GateItem;
    risk: GateItem;
    verification: GateItem;
    qaSignOff: GateItem;
  };
  riskAssessment: RiskAssessment | null;
  qaSignOff: QaSignOff | null;
  issueUrl?: string;
  verificationUnavailable?: boolean;
  evidenceVersion?: string;
  evaluatedAt: string;
}

export interface SnapshotRecord {
  pageId: string;
  title: string;
  url: string;
  publishedAt: string;
  publishedBy: string;
  fallbackExport?: boolean;
  fallbackReason?: string;
  markdownReport?: string;
  htmlReport?: string;
}

export interface ReleaseTraceabilityMatrix {
  projectKey: string;
  fixVersion: string;
  framework: ComplianceFramework;
  totalIssues: number;
  readyCount: number;
  blockedCount: number;
  averageScore: number;
  rows: IssueTraceabilityReport[];
  lastSnapshot?: SnapshotRecord;
}

export interface ProjectVersionInfo {
  id: string;
  name: string;
  released: boolean;
  archived: boolean;
}

export interface CurrentUserInfo {
  accountId: string;
  displayName: string;
}

export interface IssuePanelData {
  report: IssueTraceabilityReport;
  config: ProjectComplianceConfig;
  currentUser: CurrentUserInfo;
  siteUrl?: string;
}

export interface ResolverResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface CreateVerificationResult {
  issueKey: string;
  issueUrl: string;
  summary: string;
  issueType: string;
}

export interface SaveRiskInput {
  issueKey?: string;
  severity: 1 | 2 | 3 | 4 | 5;
  probability: 1 | 2 | 3 | 4 | 5;
  mitigationSummary: string;
}

export interface RecordSignOffInput {
  issueKey?: string;
  rationale: string;
}
