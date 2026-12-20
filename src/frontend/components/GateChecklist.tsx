import React from 'react';
import {
  Box,
  Button,
  Inline,
  Link,
  Lozenge,
  Stack,
  Text,
  TextArea,
  xcss,
} from '@forge/react';
import { IssueTraceabilityReport, RiskLevel } from '../../types';
import { RiskForm } from './RiskForm';

interface GateChecklistProps {
  report: IssueTraceabilityReport;
  editingRisk: boolean;
  busyAction: string | null;
  onToggleRiskForm: () => void;
  onSaveRisk: (input: {
    severity: 1 | 2 | 3 | 4 | 5;
    probability: 1 | 2 | 3 | 4 | 5;
    mitigationSummary: string;
  }) => Promise<void>;
  onResult: (testKey: string, outcome: "Pass" | "Fail", notes: string) => Promise<boolean>;
  onCreateVerificationTask: () => Promise<void>;
}

const gateRowStyles = xcss({
  padding: 'space.150',
  borderRadius: 'radius.small',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

function getRiskAppearance(level: RiskLevel): 'success' | 'moved' | 'inprogress' | 'removed' {
  switch (level) {
    case 'Low':
      return 'success';
    case 'Medium':
      return 'moved';
    case 'High':
      return 'inprogress';
    case 'Critical':
      return 'removed';
  }
}

function getTestStatusAppearance(
  category?: 'new' | 'indeterminate' | 'done',
): 'default' | 'inprogress' | 'success' {
  if (category === 'done') return 'success';
  if (category === 'indeterminate') return 'inprogress';
  return 'default';
}

export const GateChecklist: React.FC<GateChecklistProps> = ({
  report,
  editingRisk,
  busyAction,
  onToggleRiskForm,
  onSaveRisk,
  onResult,
  onCreateVerificationTask,
}) => {
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const { requirement, risk, verification } = report.gates;

  return (
    <Stack space="space.150">
      {/* Gate 1: Requirement Spec */}
      <Box xcss={gateRowStyles}>
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" spread="space-between">
            <Text weight="semibold">1. Requirement Spec</Text>
            <Lozenge appearance={requirement.passed ? 'success' : 'removed'}>
              {requirement.passed ? 'Linked' : 'Missing'}
            </Lozenge>
          </Inline>
          {requirement.artifacts.length > 0 ? (
            <Stack space="space.050">
              {requirement.artifacts.map((artifact) => (
                <Link key={artifact.id} href={artifact.browserUrl ?? artifact.url} openNewTab>
                  {artifact.title}{artifact.revision ? " · revision " + artifact.revision.slice(0,9) : ""}
                </Link>
              ))}
            </Stack>
          ) : (
            <Text size="small" color="color.text.subtlest">
              Link a same-site Confluence page using its full /wiki/spaces/.../pages/... URL or link a Requirement/Story/Epic issue.
            </Text>
          )}
        </Stack>
      </Box>

      {/* Gate 2: Risk Assessment */}
      <Box xcss={gateRowStyles}>
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" spread="space-between">
            <Text weight="semibold">2. Risk Assessment</Text>
            {report.riskAssessment ? (
              <Inline space="space.075" alignBlock="center">
                <Lozenge appearance={getRiskAppearance(report.riskAssessment.level)}>
                  {report.riskAssessment.level} ({report.riskAssessment.score}/25)
                </Lozenge>
                {!risk.passed ? (
                  <Lozenge appearance="removed">Mitigation Required</Lozenge>
                ) : null}
              </Inline>
            ) : (
              <Lozenge appearance="removed">Missing</Lozenge>
            )}
          </Inline>

          {report.riskAssessment ? (
            <Stack space="space.050">
              <Text size="small">
                Severity {report.riskAssessment.severity} × Probability{' '}
                {report.riskAssessment.probability} — Assessed by{' '}
                {report.riskAssessment.assessedByName}
              </Text>
              {report.riskAssessment.mitigationSummary ? (
                <Text size="small" color="color.text.subtlest">
                  Mitigation: {report.riskAssessment.mitigationSummary}
                </Text>
              ) : null}
            </Stack>
          ) : (
            <Text size="small" color="color.text.subtlest">
              {risk.detail}
            </Text>
          )}

          {!editingRisk ? (
            <Inline>
              <Button
                appearance={report.riskAssessment ? 'default' : 'primary'}
                isDisabled={busyAction !== null}
                onClick={onToggleRiskForm}
              >
                {report.riskAssessment ? 'Edit Risk Assessment' : 'Record Risk Assessment'}
              </Button>
            </Inline>
          ) : (
            <RiskForm
              initialRisk={report.riskAssessment}
              submitting={busyAction === 'risk'}
              onSave={onSaveRisk}
              onCancel={onToggleRiskForm}
            />
          )}
        </Stack>
      </Box>

      {/* Gate 3: Verification Evidence */}
      <Box xcss={gateRowStyles}>
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" spread="space-between">
            <Text weight="semibold">3. Verification Evidence</Text>
            <Lozenge
              appearance={
                verification.passed
                  ? 'success'
                  : verification.artifacts.length > 0
                    ? 'inprogress'
                    : 'removed'
              }
            >
              {verification.passed
                ? 'Passed'
                : verification.artifacts.length > 0
                  ? 'In Progress'
                  : 'Missing'}
            </Lozenge>
          </Inline>

          {verification.artifacts.length > 0 ? (
            <Stack space="space.075">
              {verification.artifacts.map((artifact) => (
                <Stack key={artifact.id} space="space.075">
                  <Inline space="space.100" alignBlock="center">
                    <Link href={artifact.browserUrl ?? artifact.url} openNewTab>
                      {artifact.title}
                    </Link>
                    <Lozenge appearance={getTestStatusAppearance(artifact.statusCategory)}>
                      Jira · {artifact.status ?? 'Unknown'}
                    </Lozenge>
                  </Inline>
                  <Text weight="semibold">{artifact.decision}</Text>
                  {artifact.evidence?.result && <Text size="small">
                    Last result · {artifact.evidence.result.outcome} · {artifact.evidence.result.tester} · {artifact.evidence.result.recordedAt} · {artifact.evidence.result.notes}
                  </Text>}

                  <Text weight="semibold">Evidence notes</Text>
                  <TextArea name={'notes-' + artifact.id} placeholder="Describe the test and observed result"
                    value={notes[artifact.id] ?? ''} isDisabled={busyAction !== null}
                    onChange={e => setNotes({...notes, [artifact.id]: e.target.value})} />
                  <Inline space="space.100">
                    {(['Pass', 'Fail'] as const).map(outcome => (
                      <Button key={outcome} appearance={outcome === 'Pass' ? 'primary' : 'default'}
                        isDisabled={busyAction !== null || !notes[artifact.id]?.trim() ||
                          (outcome === 'Pass' && artifact.statusCategory !== 'done') ||
                          report.verificationUnavailable}
                        onClick={async () => {
                          if (await onResult(artifact.id, outcome, notes[artifact.id])) {
                            setNotes(old => ({...old, [artifact.id]: ''}));
                          }
                        }}>Record {outcome}</Button>
                    ))}
                  </Inline>
                </Stack>
              ))}
            </Stack>
          ) : (
            <Text size="small" color="color.text.subtlest">
              No linked verification tasks found. Generate one with a pre-filled Verification Protocol.
            </Text>
          )}

          <Inline>
            <Button
              appearance={verification.artifacts.length === 0 ? 'primary' : 'default'}
              isDisabled={busyAction !== null}
              onClick={onCreateVerificationTask}
            >
              {busyAction === 'verification'
                ? 'Creating Verification Task...'
                : 'Create Verification Task'}
            </Button>
          </Inline>
        </Stack>
      </Box>
    </Stack>
  );
};
