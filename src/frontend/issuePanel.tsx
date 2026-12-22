import { EvidenceTimeline } from './components/EvidenceTimeline';
import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import ForgeReconciler, {
  Button,
  Heading,
  Inline,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { CreateVerificationResult, IssuePanelData, ResolverResponse } from '../types';
import { GateChecklist } from './components/GateChecklist';
import { SignOffCard } from './components/SignOffCard';

function LinkedPlan({ issueKey }: { issueKey: string }) {
  const [plan, set] = useState<
    | {
        stale?: boolean;
        issueKey?: string;
        plans?: Array<{ source: string; checks: Array<{ input: number; expected: string }> }>;
      }
    | null
    | undefined
  >(undefined);
  const [done, mark] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    invoke<ResolverResponse<typeof plan>>('linkedChecklist', { issueKey })
      .then((r) => {
        if (current) set(r.ok ? r.data : { stale: true });
      })
      .catch(() => {
        if (current) set({ stale: true });
      });
    return () => {
      current = false;
    };
  }, [issueKey]);
  if (plan === undefined) return <Spinner label="Loading checklist" />;
  if (!plan)
    return <Text>To attach a checklist, open Evidence review on the change in the release matrix.</Text>;
  if (plan.stale || !plan.plans)
    return <Text>Refresh the source evidence review before using a saved checklist.</Text>;
  return (
    <SectionMessage title={'Retest checklist for ' + plan.issueKey}>
      <Stack space="space.100">
        <Text>Local progress only. Record actual outcomes on the change.</Text>
        {plan.plans.flatMap((p) =>
          p.checks.map((c) => {
            const id = p.source + ' / ' + c.input;
            return (
              <Button
                key={id}
                onClick={() => mark(done.includes(id) ? done.filter((v) => v !== id) : [...done, id])}
              >
                {(done.includes(id) ? 'Checked · ' : '') + id + ' → ' + c.expected}
              </Button>
            );
          }),
        )}
      </Stack>
    </SectionMessage>
  );
}
const IssuePanelApp: React.FC = () => {
  const context = useProductContext();
  const issueKey = (context?.extension as { issue?: { key?: string } } | undefined)?.issue?.key;

  const [panelData, setPanelData] = useState<IssuePanelData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [editingRisk, setEditingRisk] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!issueKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<ResolverResponse<IssuePanelData>>('getIssuePanelData', {
        issueKey,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to load ProofDrift audit readiness.');
      } else {
        setPanelData(res.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [issueKey]);

  useEffect(() => {
    if (issueKey) {
      void loadData();
    }
  }, [issueKey, loadData]);

  const handleSaveRisk = async (input: {
    severity: 1 | 2 | 3 | 4 | 5;
    probability: 1 | 2 | 3 | 4 | 5;
    mitigationSummary: string;
  }) => {
    if (!issueKey) return;
    setBusyAction('risk');
    setError(null);
    setInfoNotice(null);
    try {
      const res = await invoke<ResolverResponse<IssuePanelData>>('saveRiskAssessment', {
        issueKey,
        ...input,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to save risk assessment.');
      } else {
        setPanelData(res.data);
        setEditingRisk(false);
        setInfoNotice('Risk assessment recorded.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateVerificationTask = async () => {
    if (!issueKey) return;
    setBusyAction('verification');
    setError(null);
    setInfoNotice(null);
    try {
      const res = await invoke<
        ResolverResponse<{ created: CreateVerificationResult; panelData: IssuePanelData }>
      >('createVerificationTask', { issueKey });
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to create verification task.');
      } else {
        setPanelData(res.data.panelData);
        setInfoNotice(
          `Created and linked verification task ${res.data.created.issueKey}. Complete the test in Jira, refresh here and record its result.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleResult = async (testKey: string, outcome: 'Pass' | 'Fail', notes: string) => {
    setBusyAction('verification');
    setError(null);
    setInfoNotice(null);
    try {
      const res = await invoke<ResolverResponse<IssuePanelData>>('recordVerification', {
        issueKey,
        testKey,
        outcome,
        notes,
        evidenceVersion: panelData?.report.evidenceVersion,
      });
      if (!res.ok || !res.data) throw new Error(res.error ?? 'Could not record result.');
      setPanelData(res.data);
      setInfoNotice(testKey + ' · ' + outcome + ' recorded');
      return true;
    } catch (err) {
      setError(String(err));
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOff = async (rationale: string) => {
    if (!issueKey) return;
    setBusyAction('signoff');
    setError(null);
    setInfoNotice(null);
    try {
      const res = await invoke<ResolverResponse<IssuePanelData>>('recordQaSignOff', {
        issueKey,
        rationale,
        evidenceVersion: panelData?.report.evidenceVersion,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to record QA sign-off.');
      } else {
        setPanelData(res.data);
        setInfoNotice('QA sign-off recorded with SHA-256 tamper-evident seal.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  if (!context || loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Evaluating compliance gates..." size="small" />
        <Text>Evaluating 4-point compliance readiness...</Text>
      </Inline>
    );
  }

  if (error && !panelData) {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="error" title="ProofDrift Error">
          <Text>{error}</Text>
        </SectionMessage>
        <Inline>
          <Button onClick={() => void loadData()}>Retry</Button>
        </Inline>
      </Stack>
    );
  }

  if (!panelData) {
    return <Text>No issue data available.</Text>;
  }

  const { report, config, currentUser } = panelData;
  if (report.verificationTask) {
    return (
      <Stack space="space.150">
        <Heading as="h3" size="medium">
          Verification task · {report.issueKey}
        </Heading>
        <Text>Run the verification here. Record the result and review readiness on the linked change.</Text>
        <LinkedPlan key={report.evaluatedAt} issueKey={report.issueKey} />
        <Button onClick={() => void loadData()}>Refresh checklist</Button>
      </Stack>
    );
  }
  const { readinessScore, isAuditReady, sealInvalidated } = report;

  return (
    <Stack space="space.200">
      {report.gitReview && (
        <Text>
          Imported Git review · {report.gitReview.head.slice(0, 8)} · {report.gitReview.findings.length}{' '}
          findings. Check the repository before recording results.
        </Text>
      )}
      {/* Header & Readiness Score */}
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Heading as="h3" size="medium">
            Audit Readiness: {readinessScore}%
          </Heading>
          <Button appearance="subtle" isDisabled={busyAction !== null} onClick={() => void loadData()}>
            Refresh
          </Button>
        </Inline>
        <ProgressBar
          ariaLabel="Audit Readiness Score"
          appearance={isAuditReady ? 'success' : 'default'}
          value={readinessScore / 100}
        />
      </Stack>

      {/* Status Banner */}
      {report.verificationUnavailable ? (
        <SectionMessage appearance="warning" title="Verification unavailable">
          <Text>Check Jira access and refresh. A missing check cannot clear this release.</Text>
        </SectionMessage>
      ) : sealInvalidated ? (
        <SectionMessage appearance="error" title="QA Sign-Off Invalidated">
          <Text>
            Linked evidence changed after QA sign-off — re-verification and fresh QA approval are required.
          </Text>
        </SectionMessage>
      ) : isAuditReady ? (
        <SectionMessage appearance="success" title="100% Audit-Ready">
          <Text>
            All 4 compliance gates verified. SHA-256: {report.qaSignOff?.evidenceFingerprint.slice(0, 16)}...
          </Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="Release Blocked — Missing Compliance Evidence">
          <Text>
            Complete all remaining gates below before releasing {report.issueKey} under{' '}
            {config.framework.replace(/_/g, ' ')}.
          </Text>
        </SectionMessage>
      )}

      {error ? (
        <SectionMessage appearance="error" title="Action Failed">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      {infoNotice ? (
        <SectionMessage appearance="information">
          <Text>{infoNotice}</Text>
        </SectionMessage>
      ) : null}

      {/* Gates 1-3 Checklist */}
      <GateChecklist
        onResult={handleResult}
        report={report}
        editingRisk={editingRisk}
        busyAction={busyAction}
        onToggleRiskForm={() => setEditingRisk((prev) => !prev)}
        onSaveRisk={handleSaveRisk}
        onCreateVerificationTask={handleCreateVerificationTask}
      />

      <EvidenceTimeline row={report} />

      {/* Gate 4: Independent QA Sign-Off */}
      <SignOffCard
        report={report}
        config={config}
        currentUser={currentUser}
        submitting={busyAction === 'signoff'}
        onSignOff={handleSignOff}
      />

      <Text size="small" color="color.text.subtlest">
        Framework: {config.framework.replace(/_/g, ' ')} • Evaluated:{' '}
        {report.evaluatedAt.replace('T', ' ').slice(0, 19)} UTC
      </Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>,
);
