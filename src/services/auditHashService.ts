import { createHash } from 'crypto';
import { LinkedArtifact, RiskAssessment } from '../types';

export interface EvidenceFingerprintInput {
  issueKey: string;
  requirementArtifacts: LinkedArtifact[];
  riskAssessment: RiskAssessment | null;
  verificationArtifacts: LinkedArtifact[];
}

export function computeEvidenceFingerprint(input: EvidenceFingerprintInput): string {
  const { issueKey, requirementArtifacts, riskAssessment, verificationArtifacts } = input;
  const payload = JSON.stringify({
    issueKey: issueKey.trim().toUpperCase(),
    requirementUrls: requirementArtifacts.map((a) => a.revision ? [a.sourceKey ?? a.id, a.revision].join(':') : a.url).sort(),
    riskRevision: riskAssessment?.assessedAt,
    riskScore: riskAssessment
      ? `${riskAssessment.severity}x${riskAssessment.probability}`
      : 'NONE',
    verifiedTests: verificationArtifacts
      .map((a) => `${a.id}:${a.statusCategory ?? 'unknown'}:${a.evidence?.result?.id ?? 'none'}`)
      .sort(),
  });

  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function verifyEvidenceFingerprint(
  storedFingerprint: string,
  currentInput: EvidenceFingerprintInput,
): boolean {
  const current = computeEvidenceFingerprint(currentInput);
  return storedFingerprint === current;
}

export function formatShortSeal(fingerprint: string, length = 16): string {
  return fingerprint.slice(0, length);
}
