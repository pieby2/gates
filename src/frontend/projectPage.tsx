import {ImpactExplorer} from './components/ImpactExplorer';
import {ReleaseOverview} from './components/ReleaseOverview';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@forge/bridge';
import ForgeReconciler, {
  Box,
  Button,
  Code,
  CodeBlock,
  DynamicTable,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  useProductContext,
  xcss,
} from '@forge/react';
import {
  IssueTraceabilityReport,
  ProjectComplianceConfig,
  ProjectVersionInfo,
  ReleaseTraceabilityMatrix,
  ResolverResponse,
  SnapshotRecord,
} from '../types';

type FilterMode = 'all' | 'blocked' | 'ready' | 'retest';

interface SelectOption {
  label: string;
  value: string;
}

const kpiCardStyles = xcss({
  padding: 'space.150',
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.small',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  minWidth: '150px',
});

const FILTER_OPTIONS: SelectOption[] = [
  { label: 'All Changes', value: 'all' },
  { label: 'Retest required', value: 'retest' },
  { label: 'Blocked Only', value: 'blocked' },
  { label: 'Audit-Ready Only', value: 'ready' },
];

const ProjectPageApp: React.FC = () => {
  const context = useProductContext();
  const projectKey = (context?.extension as { project?: { key?: string } } | undefined)?.project
    ?.key;

  const [versions, setVersions] = useState<ProjectVersionInfo[]>([]);
  const [config, setConfig] = useState<ProjectComplianceConfig | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<string>('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [liveMatrix, setMatrix] = useState<ReleaseTraceabilityMatrix | null>(null);
  const [publishedSnapshot, setPublishedSnapshot] = useState<SnapshotRecord | null>(null);
  const [loadingInit, setLoadingInit] = useState<boolean>(true);
  const [loadingMatrix, setLoadingMatrix] = useState<boolean>(false);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState<ReleaseTraceabilityMatrix | null>(null);
  const matrix = preview ?? liveMatrix;
  const toggleDemo = async () => {
    setFilterMode('all');
    if (preview) { setPreview(null); return; }
    setLoadingMatrix(true);
    setError(null);
    try {
      const res = await invoke<ResolverResponse<ReleaseTraceabilityMatrix>>('previewDemo');
      if (!res.ok || !res.data) throw new Error('Could not load sample release');
      setPreview(res.data);
    } catch(err) { setError(String(err)); }
    finally { setLoadingMatrix(false); }
  };

  const loadMatrix = useCallback(
    async (versionName: string) => {
      if (!projectKey || !versionName) return;
      setLoadingMatrix(true);
      setMatrix(null);
      setError(null);
      try {
        const res = await invoke<ResolverResponse<ReleaseTraceabilityMatrix>>(
          'getReleaseMatrix',
          { projectKey, fixVersion: versionName },
        );
        if (!res.ok || !res.data) {
          setError(res.error ?? 'Failed to evaluate release traceability matrix.');
        } else {
          setMatrix(res.data);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingMatrix(false);
      }
    },
    [projectKey],
  );

  useEffect(() => {
    if (!projectKey) return;
    let active = true;

    const init = async () => {
      setLoadingInit(true);
      setError(null);
      try {
        const res = await invoke<
          ResolverResponse<{
            projectKey: string;
            versions: ProjectVersionInfo[];
            config: ProjectComplianceConfig;
          }>
        >('getProjectVersions', { projectKey });

        if (!active) return;

        if (!res.ok || !res.data) {
          setError(res.error ?? 'Failed to load project versions.');
        } else {
          setVersions(res.data.versions);
          setConfig(res.data.config);
          const defaultVer =
            res.data.versions.find((v) => !v.released)?.name ??
            res.data.versions[0]?.name ??
            '';
          setSelectedVersion(defaultVer);
          if (defaultVer) {
            await loadMatrix(defaultVer);
          }
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (active) {
          setLoadingInit(false);
        }
      }
    };

    void init();
    return () => {
      active = false;
    };
  }, [projectKey, loadMatrix]);

  const handleVersionChange = (option: unknown) => {
    const selected = option as SelectOption | null;
    if (selected?.value) {
      setSelectedVersion(selected.value);
      setPublishedSnapshot(null);
      void loadMatrix(selected.value);
    }
  };

  const handleFilterChange = (option: unknown) => {
    const selected = option as SelectOption | null;
    if (selected?.value) {
      setFilterMode(selected.value as FilterMode);
    }
  };

  const handlePublishSnapshot = async () => {
    if (preview || !projectKey || !selectedVersion) return;
    setPublishing(true);
    setError(null);
    setPublishedSnapshot(null);
    try {
      const res = await invoke<ResolverResponse<SnapshotRecord>>('publishAuditSnapshot', {
        projectKey,
        fixVersion: selectedVersion,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to publish Confluence Audit Snapshot.');
      } else {
        setPublishedSnapshot(res.data);
        await loadMatrix(selectedVersion);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishing(false);
    }
  };

  const filteredRows = useMemo(() => {
    if (!matrix) return [];
    if (filterMode === 'blocked') {
      return matrix.rows.filter((r) => !r.isAuditReady);
    }
    if (filterMode === 'retest') {
      return matrix.rows.filter(row => row.gates.verification.artifacts.some(t =>
        t.evidence?.revisionChange || t.evidence?.reopenedAt || t.evidence?.result?.outcome === 'Fail'));
    }
    if (filterMode === 'ready') {
      return matrix.rows.filter((r) => r.isAuditReady);
    }
    return matrix.rows;
  }, [matrix, filterMode]);

  if (!context || loadingInit) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Loading ProofDrift Release Matrix..." size="medium" />
        <Text>Loading release traceability matrix...</Text>
      </Inline>
    );
  }

  const versionOptions: SelectOption[] = versions.map((v) => ({
    label: v.released ? `${v.name} (Released)` : v.name,
    value: v.name,
  }));

  const selectedVersionOption = versionOptions.find((o) => o.value === selectedVersion);
  const selectedFilterOption =
    FILTER_OPTIONS.find((o) => o.value === filterMode) ?? FILTER_OPTIONS[0];

  const tableHead = {
    cells: [
      { key: 'issue', content: 'Change Request', isSortable: true },
      { key: 'req', content: 'Req' },
      { key: 'risk', content: 'Risk' },
      { key: 'test', content: 'Test' },
      { key: 'qa', content: 'QA' },
      { key: 'score', content: 'Readiness', isSortable: true },
      { key: 'seal', content: 'SHA-256 Seal' },
    ],
  };

  const tableRows = filteredRows.map((row: IssueTraceabilityReport) => ({
    key: row.issueKey,
    cells: [
      {
        key: 'issue',
        content: (
          <Stack space="space.025">
            {preview ? <Text weight="bold">{row.issueKey}</Text> : <Link href={row.issueUrl ?? ("/browse/" + row.issueKey)} openNewTab>{row.issueKey}</Link>}
            <Text size="small">{row.summary}</Text>
            <Text size="small" color="color.text.subtlest">
              {row.assigneeName} • {row.status}
            </Text>
          </Stack>
        ),
      },
      {
        key: 'req',
        content: (
          <Lozenge appearance={row.gates.requirement.passed ? 'success' : 'removed'}>
            {row.gates.requirement.passed ? 'PASS' : 'MISS'}
          </Lozenge>
        ),
      },
      {
        key: 'risk',
        content: row.riskAssessment ? (
          <Lozenge
            appearance={
              row.gates.risk.passed
                ? row.riskAssessment.level === 'High' || row.riskAssessment.level === 'Critical'
                  ? 'inprogress'
                  : 'success'
                : 'removed'
            }
          >
            {row.riskAssessment.level} ({row.riskAssessment.score})
          </Lozenge>
        ) : (
          <Lozenge appearance="removed">MISS</Lozenge>
        ),
      },
      {
        key: 'test',
        content: (
          <Stack space="space.050"><Lozenge
            appearance={
              row.gates.verification.passed
                ? 'success'
                : row.gates.verification.artifacts.length > 0
                  ? 'inprogress'
                  : 'removed'
            }
          >
            {row.verificationUnavailable ? 'RETRY' : row.gates.verification.passed
              ? 'PASS'
              : row.gates.verification.artifacts.length > 0
                ? 'OPEN'
                : 'MISS'}
          </Lozenge>
            {!row.gates.verification.passed && <Text size="small">{row.gates.verification.detail}</Text>}
          </Stack>
        ),
      },
      {
        key: 'qa',
        content: row.sealInvalidated ? (
          <Lozenge appearance="removed">INVALID</Lozenge>
        ) : row.gates.qaSignOff.passed ? (
          <Lozenge appearance="success">SIGNED</Lozenge>
        ) : (
          <Lozenge appearance="default">WAIT</Lozenge>
        ),
      },
      {
        key: 'score',
        content: (
          <Lozenge appearance={row.isAuditReady ? 'success' : 'moved'}>
            {row.readinessScore}%
          </Lozenge>
        ),
      },
      {
        key: 'seal',
        content: row.qaSignOff ? (
          <Code>{row.qaSignOff.evidenceFingerprint.slice(0, 12)}...</Code>
        ) : (
          <Text size="small" color="color.text.subtlest">
            —
          </Text>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.250">
      <Stack space="space.075">
        <Heading as="h2" size="large">
          ProofDrift Release Traceability Matrix
        </Heading>
        <Text color="color.text.subtlest">
          Project {projectKey} • Framework:{' '}
          {config ? config.framework.replace(/_/g, ' ') : 'ISO 13485'}
        </Text>
      </Stack>

      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Button appearance={preview ? 'default' : 'primary'} isDisabled={publishing || loadingMatrix} onClick={() => void toggleDemo()}>
          {preview ? 'Return to Jira releases' : 'Explore sample release'}
        </Button>
        <Text>{preview ? 'Simulation · 10 fictional changes · no Jira writes or publishing' : 'Try the dashboard without creating tickets.'}</Text>
      </Inline>
      {error && !versions.length && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {!preview && versions.length === 0 ? (
        <SectionMessage appearance="information" title="No Fix Versions Found">
          <Text>
            Create at least one Fix Version in Jira Project Releases and assign Change Requests
            to it to view the Release Traceability Matrix.
          </Text>
        </SectionMessage>
      ) : (
        <>
          {/* Top Controls */}
          <Inline space="space.200" alignBlock="end" shouldWrap>
            <Stack space="space.050">
              <Text size="small" weight="semibold">
                Fix Version
              </Text>
              <Select
                options={versionOptions}
                value={preview ? {label:preview.fixVersion,value:'demo'} : selectedVersionOption}
                onChange={handleVersionChange}
                isDisabled={!!preview || loadingMatrix || publishing}
              />
            </Stack>

            <Stack space="space.050">
              <Text size="small" weight="semibold">
                Filter
              </Text>
              <Select
                options={FILTER_OPTIONS}
                value={selectedFilterOption}
                onChange={handleFilterChange}
              />
            </Stack>

            <Button
              appearance="default"
              isDisabled={!!preview || !selectedVersion || loadingMatrix || publishing}
              onClick={() => void loadMatrix(selectedVersion)}
            >
              Refresh Matrix
            </Button>

            <Button
              appearance="primary"
              isDisabled={!!preview || !selectedVersion || publishing || loadingMatrix}
              onClick={() => void handlePublishSnapshot()}
            >
              {publishing ? 'Publishing Snapshot...' : 'Publish Audit Snapshot to Confluence'}
            </Button>
          </Inline>

          {!preview && !config?.confluenceSpaceKey ? (
            <SectionMessage appearance="warning" title="Confluence Space Not Configured">
              <Text>
                Set your target Confluence Space Key in Project Settings → ProofDrift Compliance
                Settings before publishing audit snapshots.
              </Text>
            </SectionMessage>
          ) : null}

          {error ? (
            <SectionMessage appearance="error" title="Error">
              <Text>{error}</Text>
            </SectionMessage>
          ) : null}

          {!preview && publishedSnapshot ? (
            publishedSnapshot.fallbackExport ? (
              <Stack space="space.150">
                <SectionMessage
                  appearance="warning"
                  title="Confluence Unavailable — Audit Snapshot Generated in Jira"
                >
                  <Text>
                    {publishedSnapshot.fallbackReason ??
                      'Generated a copyable Markdown Audit Snapshot directly inside Jira.'}
                  </Text>
                </SectionMessage>
                {publishedSnapshot.markdownReport ? (
                  <CodeBlock
                    language="markdown"
                    text={publishedSnapshot.markdownReport}
                    shouldWrapLongLines
                  />
                ) : null}
              </Stack>
            ) : (
              <SectionMessage appearance="success" title="Audit Snapshot Published to Confluence">
                <Stack space="space.075">
                  <Text>
                    Created timestamped snapshot by {publishedSnapshot.publishedBy} at{' '}
                    {publishedSnapshot.publishedAt}.
                  </Text>
                  <Link href={publishedSnapshot.url} openNewTab>
                    Open {publishedSnapshot.title}
                  </Link>
                </Stack>
              </SectionMessage>
            )
          ) : matrix?.lastSnapshot ? (
            <SectionMessage appearance="information" title="Latest Confluence Audit Snapshot">
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Link href={matrix.lastSnapshot.url} openNewTab>
                  {matrix.lastSnapshot.title}
                </Link>
                <Text size="small" color="color.text.subtlest">
                  ({matrix.lastSnapshot.publishedAt})
                </Text>
              </Inline>
            </SectionMessage>
          ) : null}

          {loadingMatrix ? (
            <Inline space="space.100" alignBlock="center">
              <Spinner label="Evaluating release..." size="small" />
              <Text>Auditing Change Requests in {selectedVersion}...</Text>
            </Inline>
          ) : matrix ? (
            <Stack space="space.200">
              <ImpactExplorer key={matrix.projectKey+matrix.fixVersion} matrix={matrix} demo={!!preview}/>
              <ReleaseOverview matrix={matrix} demo={!!preview} />
              <Inline space="space.150" shouldWrap>
                <Box xcss={kpiCardStyles}>
                  <Stack space="space.050">
                    <Text size="small" color="color.text.subtlest">
                      Total Changes
                    </Text>
                    <Heading as="h3" size="large">
                      {matrix.totalIssues}
                    </Heading>
                  </Stack>
                </Box>

                <Box xcss={kpiCardStyles}>
                  <Stack space="space.050">
                    <Text size="small" color="color.text.subtlest">
                      Audit-Ready
                    </Text>
                    <Heading as="h3" size="large">
                      {matrix.readyCount}
                    </Heading>
                  </Stack>
                </Box>

                <Box xcss={kpiCardStyles}>
                  <Stack space="space.050">
                    <Text size="small" color="color.text.subtlest">
                      Blocked
                    </Text>
                    <Heading as="h3" size="large">
                      {matrix.blockedCount}
                    </Heading>
                  </Stack>
                </Box>

                <Box xcss={kpiCardStyles}>
                  <Stack space="space.050">
                    <Text size="small" color="color.text.subtlest">
                      Average Compliance
                    </Text>
                    <Heading as="h3" size="large">
                      {matrix.averageScore}%
                    </Heading>
                  </Stack>
                </Box>
              </Inline>

              {/* Matrix Table */}
              <DynamicTable
                head={tableHead}
                rows={tableRows}
                emptyView={
                  <Text>
                    No Change Requests match the selected Fix Version and filter criteria.
                  </Text>
                }
              />
            </Stack>
          ) : null}
        </>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectPageApp />
  </React.StrictMode>,
);
