import React, { useState } from 'react';
import {
  Box,
  Button,
  Inline,
  Lozenge,
  SectionMessage,
  Select,
  Stack,
  Text,
  TextArea,
  xcss,
} from '@forge/react';
import { RiskAssessment, RiskLevel } from '../../types';

interface RiskFormProps {
  initialRisk: RiskAssessment | null;
  submitting: boolean;
  onSave: (input: {
    severity: 1 | 2 | 3 | 4 | 5;
    probability: 1 | 2 | 3 | 4 | 5;
    mitigationSummary: string;
  }) => Promise<void>;
  onCancel: () => void;
}

interface SelectOption {
  label: string;
  value: string;
}

const SEVERITY_OPTIONS: SelectOption[] = [
  { label: '1 — Negligible', value: '1' },
  { label: '2 — Minor', value: '2' },
  { label: '3 — Moderate', value: '3' },
  { label: '4 — Major', value: '4' },
  { label: '5 — Catastrophic', value: '5' },
];

const PROBABILITY_OPTIONS: SelectOption[] = [
  { label: '1 — Rare', value: '1' },
  { label: '2 — Unlikely', value: '2' },
  { label: '3 — Possible', value: '3' },
  { label: '4 — Likely', value: '4' },
  { label: '5 — Frequent', value: '5' },
];

const formBoxStyles = xcss({
  padding: 'space.150',
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.small',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

function computeLevel(score: number): RiskLevel {
  if (score <= 4) return 'Low';
  if (score <= 9) return 'Medium';
  if (score <= 15) return 'High';
  return 'Critical';
}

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

export const RiskForm: React.FC<RiskFormProps> = ({
  initialRisk,
  submitting,
  onSave,
  onCancel,
}) => {
  const [severity, setSeverity] = useState<1 | 2 | 3 | 4 | 5>(initialRisk?.severity ?? 3);
  const [probability, setProbability] = useState<1 | 2 | 3 | 4 | 5>(
    initialRisk?.probability ?? 2,
  );
  const [mitigationSummary, setMitigationSummary] = useState<string>(
    initialRisk?.mitigationSummary ?? '',
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const score = severity * probability;
  const level = computeLevel(score);
  const requiresMitigation = level === 'High' || level === 'Critical';

  const handleSeverityChange = (option: unknown) => {
    const selected = option as SelectOption | null;
    if (selected?.value) {
      setSeverity(Number(selected.value) as 1 | 2 | 3 | 4 | 5);
    }
  };

  const handleProbabilityChange = (option: unknown) => {
    const selected = option as SelectOption | null;
    if (selected?.value) {
      setProbability(Number(selected.value) as 1 | 2 | 3 | 4 | 5);
    }
  };

  const handleSubmit = async () => {
    setValidationError(null);
    if (requiresMitigation && mitigationSummary.trim().length < 10) {
      setValidationError(
        `${level} risk (${score}/25) requires a mitigation summary of at least 10 characters.`,
      );
      return;
    }
    await onSave({
      severity,
      probability,
      mitigationSummary: mitigationSummary.trim(),
    });
  };

  const selectedSeverityOption =
    SEVERITY_OPTIONS.find((o) => o.value === String(severity)) ?? SEVERITY_OPTIONS[2];
  const selectedProbabilityOption =
    PROBABILITY_OPTIONS.find((o) => o.value === String(probability)) ?? PROBABILITY_OPTIONS[1];

  return (
    <Box xcss={formBoxStyles}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Text weight="semibold">Risk Assessment (Severity × Probability)</Text>
          <Inline space="space.075" alignBlock="center">
            <Lozenge appearance={getRiskAppearance(level)}>{level}</Lozenge>
            <Text size="small" weight="bold">
              {score}/25
            </Text>
          </Inline>
        </Inline>

        {validationError ? (
          <SectionMessage appearance="error">
            <Text>{validationError}</Text>
          </SectionMessage>
        ) : null}

        <Stack space="space.100">
          <Text size="small" weight="medium">
            Severity (1–5)
          </Text>
          <Select
            options={SEVERITY_OPTIONS}
            value={selectedSeverityOption}
            onChange={handleSeverityChange}
            isDisabled={submitting}
          />
        </Stack>

        <Stack space="space.100">
          <Text size="small" weight="medium">
            Probability (1–5)
          </Text>
          <Select
            options={PROBABILITY_OPTIONS}
            value={selectedProbabilityOption}
            onChange={handleProbabilityChange}
            isDisabled={submitting}
          />
        </Stack>

        <Stack space="space.100">
          <Text size="small" weight="medium">
            {requiresMitigation
              ? 'Mitigation Summary (Required, min 10 chars)'
              : 'Mitigation Summary (Optional for Low/Medium)'}
          </Text>
          <TextArea
            name="mitigationSummary"
            placeholder="Describe engineering controls, bounds checks, or fail-safe mitigations..."
            value={mitigationSummary}
            onChange={(e) => setMitigationSummary(String(e.target.value ?? ''))}
            isDisabled={submitting}
          />
        </Stack>

        <Inline space="space.100">
          <Button appearance="primary" isDisabled={submitting} onClick={handleSubmit}>
            {submitting ? 'Saving...' : 'Save Risk Assessment'}
          </Button>
          <Button appearance="subtle" isDisabled={submitting} onClick={onCancel}>
            Cancel
          </Button>
        </Inline>
      </Stack>
    </Box>
  );
};
