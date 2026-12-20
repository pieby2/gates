import React from 'react';
import {Heading, Inline, Link, Lozenge, ProgressBar, SectionMessage, Stack, Text} from '@forge/react';
import {releaseInsights} from '../../releaseInsights';
import type {ReleaseTraceabilityMatrix} from '../../types';
import {EvidenceTimeline} from './EvidenceTimeline';

export function ReleaseOverview({matrix,demo}:{matrix:ReleaseTraceabilityMatrix;demo:boolean}) {
  const {decision,gates,risks,unassessed,blockers,invalidated}=releaseInsights(matrix);
  const total=matrix.rows.length;
  const example=matrix.rows.find(r=>r.sealInvalidated);
  if (!total) return <SectionMessage title="No release decision" appearance="information">
    <Text>No visible changes in this version. Check the Fix Version and project permissions.</Text>
  </SectionMessage>;
  return <Stack space="space.150">
    <SectionMessage appearance={decision==='GO'?'success':'warning'}
      title={(demo?'Simulation · ':'') + decision + ' · ' + matrix.fixVersion}>
      <Text>{matrix.readyCount} of {total} visible changes ready · {invalidated.length} invalidated {invalidated.length === 1 ? "approval" : "approvals"} · {matrix.rows.filter(r=>r.verificationUnavailable).length} unavailable checks</Text>
      <Text>GO covers the four evidence checks only. Release authorization stays with your team.</Text>
    </SectionMessage>
    <Heading as="h3" size="small">Gate completion</Heading>
    {gates.map(g=><Stack key={g.key} space="space.025">
      <Inline spread="space-between">
        <Text>{g.label}</Text><Text weight="semibold">{g.passed}/{total} · {Math.round(100*g.passed/total)}%</Text>
      </Inline>
      <ProgressBar ariaLabel={g.label} value={g.passed/total} appearance={g.passed===total?'success':'default'}/>
    </Stack>)}
    <Inline space="space.100" shouldWrap>
      <Text weight="semibold">Risk</Text>
      {risks.map(r=><Lozenge key={r.level} appearance={r.level==='Critical'?'removed':r.level==='High'?'moved':r.level==='Medium'?'inprogress':'success'}>{r.level} · {r.count}</Lozenge>)}
      <Lozenge>Unassessed · {unassessed}</Lozenge>
    </Inline>
    {blockers.length>0 && <Heading as="h3" size="small">Next actions · top {Math.min(blockers.length,5)} of {blockers.length} blockers</Heading>}
    {blockers.slice(0,5).map(b=><Inline key={b.issueKey} space="space.100" shouldWrap>
      {!demo && b.url ? <Link href={b.url} openNewTab>{b.issueKey}</Link> : <Text weight="bold">{b.issueKey}</Text>}
      {b.invalidated && <Lozenge appearance="removed">Invalidated</Lozenge>}
      <Text>{b.steps.join(' → ')}</Text>
    </Inline>)}
    {demo && example && <EvidenceTimeline row={example}/>}
  </Stack>;
}
