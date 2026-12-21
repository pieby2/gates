import React, { useState } from 'react';
import {
  Box,
  Button,
  Code,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  TextArea,
  xcss,
} from '@forge/react';
import {
  CurrentUserInfo,
  IssueTraceabilityReport,
  ProjectComplianceConfig,
} from '../../types';

interface SignOffCardProps {
  report: IssueTraceabilityReport;
  config: ProjectComplianceConfig;
  currentUser: CurrentUserInfo;
  submitting: boolean;
  onSignOff: (rationale: string) => Promise<void>;
}

const cardStyles = xcss({
  padding: 'space.150',
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.small',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

export const SignOffCard: React.FC<SignOffCardProps> = ({
  report,
  config,
  currentUser,
  submitting,
  onSignOff,
}) => {
  const [rationale, setRationale] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const prerequisitesMet =
    report.gates.requirement.passed &&
    report.gates.risk.passed &&
    report.gates.verification.passed;

  const isAssignee =
    Boolean(report.assigneeAccountId) &&
    report.assigneeAccountId === currentUser.accountId;

  const blockedBySod = config.enforceSegregationOfDuties && isAssignee;
  const alreadySignedAndValid =
    Boolean(report.qaSignOff) && report.gates.qaSignOff.passed && !report.sealInvalidated;

  const handleSubmit = async () => {
    setValidationError(null);
    if (rationale.trim().length < 3) {
      setValidationError('Enter a QA approval rationale (at least 3 characters).');
      return;
    }
    await onSignOff(rationale.trim());
    setRationale('');
  };

  return (
    <Box xcss={cardStyles}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Heading as="h4" size="small">
            Independent QA Sign-Off &amp; SHA-256 Seal
          </Heading>
          {report.sealInvalidated ? (
            <Lozenge appearance="removed">Seal Invalidated</Lozenge>
          ) : alreadySignedAndValid ? (
            <Lozenge appearance="success">Sealed</Lozenge>
          ) : (
            <Lozenge appearance="default">Pending</Lozenge>
          )}
        </Inline>

        <Text>{report.gates.qaSignOff.detail}</Text>
        {report.sealInvalidated && report.qaSignOff ? (
          <SectionMessage appearance="error" title="QA Sign-Off Invalidated">
            <Text>
              Linked compliance evidence changed after {report.qaSignOff.signedByName} signed
              on {report.qaSignOff.signedAt}. Re-verify gates and record a fresh QA sign-off.
            </Text>
          </SectionMessage>
        ) : null}

        {alreadySignedAndValid && report.qaSignOff ? (
          <Stack space="space.075">
            <Inline space="space.100" alignBlock="center">
              <Text size="small">
                <Text weight="semibold">Signed By:</Text> {report.qaSignOff.signedByName}
              </Text>
              {report.qaSignOff.selfSignOffOverride ? (
                <Lozenge appearance="moved">Solo Demo Override</Lozenge>
              ) : null}
            </Inline>
            <Text size="small">
              <Text weight="semibold">Timestamp (UTC):</Text> {report.qaSignOff.signedAt}
            </Text>
            <Text size="small">
              <Text weight="semibold">Rationale:</Text> {report.qaSignOff.rationale}
            </Text>
            <Inline space="space.075" alignBlock="center" shouldWrap>
              <Text size="small" weight="semibold">
                SHA-256 Seal:
              </Text>
              <Code>{report.qaSignOff.evidenceFingerprint.slice(0, 24)}...</Code>
            </Inline>
          </Stack>
        ) : null}

        {!alreadySignedAndValid ? (
          !prerequisitesMet ? (
            <SectionMessage appearance="information" title="Prerequisites Incomplete">
              <Text>
                QA sign-off is locked until Requirement Spec, Risk Assessment, and
                Verification Evidence gates all pass.
              </Text>
            </SectionMessage>
          ) : blockedBySod ? (
            <SectionMessage appearance="warning" title="Segregation of Duties Enforced">
              <Text>
                Assignee ({report.assigneeName}) cannot self-approve under Segregation of
                Duties. Assign another QA reviewer or toggle Solo Demo Mode in ProofDrift
                Compliance Settings.
              </Text>
            </SectionMessage>
          ) : (
            <Stack space="space.100">
              {!config.enforceSegregationOfDuties && isAssignee ? (
                <SectionMessage appearance="information">
                  <Text>
                    Solo Demo Mode active: self-approval will be explicitly flagged in audit
                    snapshots.
                  </Text>
                </SectionMessage>
              ) : null}

              {validationError ? (
                <SectionMessage appearance="error">
                  <Text>{validationError}</Text>
                </SectionMessage>
              ) : null}

              <Label labelFor="qaRationale">QA Approval Rationale</Label>
              <TextArea
                id="qaRationale"
                name="qaRationale"
                placeholder="Verified requirement traceability, risk mitigation controls, and passed test evidence."
                value={rationale}
                onChange={(e) => setRationale(String(e.target.value ?? ''))}
                isDisabled={submitting}
              />

              <Button appearance="primary" isDisabled={submitting} onClick={handleSubmit}>
                {submitting ? 'Sealing Evidence...' : 'Record QA Sign-Off & Seal'}
              </Button>
            </Stack>
          )
        ) : null}
      </Stack>
    </Box>
  );
};
