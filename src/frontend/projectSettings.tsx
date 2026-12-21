import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import ForgeReconciler, {
  Button,
  Checkbox,
  Heading,
  Inline,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  useProductContext,
} from '@forge/react';
import { ComplianceFramework, ProjectComplianceConfig, ResolverResponse } from '../types';

interface SelectOption {
  label: string;
  value: ComplianceFramework;
}

const FRAMEWORK_OPTIONS: SelectOption[] = [
  { label: 'ISO 13485 (Medical Devices QMS)', value: 'ISO_13485' },
  { label: 'FDA 21 CFR Part 11', value: 'FDA_21_CFR_11' },
  { label: 'SOC 2 Type II', value: 'SOC2' },
  { label: 'Automotive SPICE (ASPICE)', value: 'ASPICE' },
];

const ProjectSettingsApp: React.FC = () => {
  const context = useProductContext();
  const projectKey = (context?.extension as { project?: { key?: string } } | undefined)?.project?.key;

  const [framework, setFramework] = useState<ComplianceFramework>('ISO_13485');
  const [confluenceSpaceKey, setConfluenceSpaceKey] = useState<string>('');
  const [verificationIssueType, setVerificationIssueType] = useState<string>('Task');
  const [verificationLabel, setVerificationLabel] = useState<string>('verification-test');
  const [enforceSegregationOfDuties, setEnforceSegregationOfDuties] = useState<boolean>(true);

  const [role, setRole] = useState('');
  const [types, setTypes] = useState('');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectKey) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await invoke<ResolverResponse<ProjectComplianceConfig>>('getProjectSettings', {
          projectKey,
        });
        if (!active) return;

        if (!res.ok || !res.data) {
          setError(res.error ?? 'Failed to load ProofDrift Compliance Settings.');
        } else {
          setRole(res.data.qaRoleId ?? '');
          setTypes((res.data.protectedTypeIds ?? []).join(', '));
          setFramework(res.data.framework);
          setConfluenceSpaceKey(res.data.confluenceSpaceKey);
          setVerificationIssueType(res.data.verificationIssueType);
          setVerificationLabel(res.data.verificationLabel);
          setEnforceSegregationOfDuties(res.data.enforceSegregationOfDuties);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [projectKey]);

  const handleFrameworkChange = (option: unknown) => {
    const selected = option as SelectOption | null;
    if (selected?.value) {
      setFramework(selected.value);
    }
  };

  const handleSave = async () => {
    if (!projectKey) return;
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const res = await invoke<ResolverResponse<ProjectComplianceConfig>>('saveProjectSettings', {
        projectKey,
        framework,
        qaRoleId: role.trim(),
        protectedTypeIds: types
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        confluenceSpaceKey: confluenceSpaceKey.trim().toUpperCase(),
        verificationIssueType: verificationIssueType.trim() || 'Task',
        verificationLabel: verificationLabel.trim() || 'verification-test',
        enforceSegregationOfDuties,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to save ProofDrift Compliance Settings.');
      } else {
        setRole(res.data.qaRoleId ?? '');
        setTypes((res.data.protectedTypeIds ?? []).join(', '));
        setFramework(res.data.framework);
        setConfluenceSpaceKey(res.data.confluenceSpaceKey);
        setVerificationIssueType(res.data.verificationIssueType);
        setVerificationLabel(res.data.verificationLabel);
        setEnforceSegregationOfDuties(res.data.enforceSegregationOfDuties);
        setSavedNotice(`Compliance settings saved for project ${res.data.projectKey}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (!context || loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Loading settings..." size="medium" />
        <Text>Loading ProofDrift Compliance Settings...</Text>
      </Inline>
    );
  }

  const selectedFrameworkOption =
    FRAMEWORK_OPTIONS.find((o) => o.value === framework) ?? FRAMEWORK_OPTIONS[0];

  return (
    <Stack space="space.200">
      <Stack space="space.075">
        <Heading as="h2" size="large">
          ProofDrift Compliance Settings
        </Heading>
        <Text color="color.text.subtlest">
          Configure regulated change-control rules for project {projectKey}. All data remains 100% inside
          Atlassian Cloud.
        </Text>
      </Stack>

      {error ? (
        <SectionMessage appearance="error" title="Error">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      {savedNotice ? (
        <SectionMessage appearance="success" title="Settings Saved">
          <Text>{savedNotice}</Text>
        </SectionMessage>
      ) : null}

      <Stack space="space.150">
        <Stack space="space.050">
          <Text weight="semibold" size="small">
            Report Framework Label
          </Text>
          <Select
            options={FRAMEWORK_OPTIONS}
            value={selectedFrameworkOption}
            onChange={handleFrameworkChange}
            isDisabled={saving}
          />
          <Text size="small" color="color.text.subtlest">
            Used on reports and comments only; gate rules apply equally across labels.
          </Text>
        </Stack>

        <Stack space="space.050">
          <Text weight="semibold" size="small">
            Target Confluence Space Key
          </Text>
          <Textfield
            name="confluenceSpaceKey"
            placeholder="e.g., QMS or ENG"
            value={confluenceSpaceKey}
            onChange={(e) => setConfluenceSpaceKey(String(e.target.value ?? ''))}
            isDisabled={saving}
          />
          <Text size="small" color="color.text.subtlest">
            Audit Snapshot pages will be published to this Confluence space.
          </Text>
        </Stack>

        <Stack space="space.050">
          <Text weight="semibold" size="small">
            Verification Issue Type
          </Text>
          <Textfield
            name="verificationIssueType"
            placeholder="Task"
            value={verificationIssueType}
            onChange={(e) => setVerificationIssueType(String(e.target.value ?? ''))}
            isDisabled={saving}
          />
          <Text size="small" color="color.text.subtlest">
            Default issue type used when creating missing verification tickets (falls back to Task if
            unavailable).
          </Text>
        </Stack>

        <Stack space="space.050">
          <Text weight="semibold" size="small">
            Verification Label
          </Text>
          <Textfield
            name="verificationLabel"
            placeholder="verification-test"
            value={verificationLabel}
            onChange={(e) => setVerificationLabel(String(e.target.value ?? ''))}
            isDisabled={saving}
          />
        </Stack>

        <Stack space="space.050">
          <Text weight="semibold">Protected issue type IDs</Text>
          <Textfield
            name="typeIds"
            placeholder="10001, 10002"
            value={types}
            onChange={(e) => setTypes(e.target.value)}
          />
          <Text>
            Enter comma-separated IDs before attaching the ProofDrift rule to a transition. Leave verification
            Tasks outside this list.
          </Text>
          <Text weight="semibold">QA project role ID for equivalence review</Text>
          <Textfield
            name="qaRole"
            placeholder="Role ID"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          />
          <Text>
            Direct user role members only. Group membership does not qualify. An assignee cannot review their
            own change.
          </Text>
          <Checkbox
            name="enforceSegregationOfDuties"
            label="Enforce Segregation of Duties (Prevent Assignee Self-Approval)"
            isChecked={enforceSegregationOfDuties}
            onChange={(e) => setEnforceSegregationOfDuties(Boolean(e.target.checked))}
            isDisabled={saving}
          />
          <Text size="small" color="color.text.subtlest">
            Uncheck only for single-account testing/demos; self-approvals are explicitly flagged in audit
            snapshots.
          </Text>
        </Stack>

        <Inline>
          <Button appearance="primary" isDisabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        </Inline>
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectSettingsApp />
  </React.StrictMode>,
);
