import React,{useState} from 'react';
import {Box, Button, Heading, Inline, Link, Lozenge, SectionMessage, Select, Stack, Text, xcss} from '@forge/react';
import type {ReleaseTraceabilityMatrix} from '../../types';
import {simulate,sources,sourceId} from '../../impact';

const card=xcss({padding:'space.150',backgroundColor:'color.background.neutral.subtle',borderRadius:'radius.small'});
export function ImpactExplorer({matrix,demo}:{matrix:ReleaseTraceabilityMatrix;demo:boolean}) {
  const options=sources(matrix).map(value=>({value,label:value}));
  const [selected,setSelected]=useState('');
  const [preview,setPreview]=useState(false);
  const [all,setAll]=useState(false);
  const choice=options.find(o=>o.value===selected) ?? options[0];
  if(!choice) return <Text>Link a requirement to explore its impact.</Text>;
  const impact=simulate(matrix,choice.value);
  return <Box xcss={card}><Stack space="space.150">
    <Heading as="h3" size="medium">Requirement impact</Heading>
    <Text>What if the acceptance criteria change? Each test covers all requirements linked to its change.</Text>
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Select options={options} value={choice} onChange={option=>{
        setSelected((option as {value:string}|null)?.value ?? '');setPreview(false);
      }}/>
      <Button appearance="primary" onClick={()=>setPreview(!preview)}>{preview?'Clear simulation':'Simulate revision'}</Button>
      <Button appearance="subtle" onClick={()=>setAll(!all)}>{all?'Show dependencies only':'Show all changes'}</Button>
    </Inline>
    {preview && <SectionMessage appearance="warning" title={'Projection · '+impact.decision+' · '+impact.current+'% → '+impact.projected+'%'}>
      <Text>{impact.affected.length} affected · {impact.retestCount} test results to renew · {impact.approvalsLost} approvals to renew · {impact.untouched.length} unaffected</Text>
      <Text>Read-only preview. The live release has not changed.</Text>
    </SectionMessage>}
    {matrix.rows.filter(row=>all || row.gates.requirement.artifacts.some(a=>sourceId(a)===choice.value)).map(row=>{
      const path=impact.affected.find(p=>p.key===row.issueKey);
      return <Stack key={row.issueKey} space="space.050">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {row.gates.requirement.artifacts.map(a=><Lozenge key={a.id} appearance={sourceId(a)===choice.value?'inprogress':'default'}>{sourceId(a)}{a.revision?' · '+a.revision.slice(0,7):''}</Lozenge>)}
          <Text>→</Text>
          {!demo && row.issueUrl ? <Link href={row.issueUrl} openNewTab>{row.issueKey}</Link> : <Text weight="bold">{row.issueKey}</Text>}
          <Text>→</Text>
          <Text>{row.gates.verification.artifacts.map(t=>t.id).join(', ')||'Missing test'}</Text>
          <Text>→</Text>
          <Lozenge appearance={preview && path?.approvalLost?'removed':row.gates.qaSignOff.passed?'success':'moved'}>
            {preview && path?.approvalLost?'Would invalidate QA':row.gates.qaSignOff.passed?'Signed':'QA pending'}
          </Lozenge>
          <Text weight="bold">{row.readinessScore}%{preview && path?' → '+path.projected+'%':''}</Text>
        </Inline>
        <Text size="small">{row.summary}{preview && !path?' · unaffected':''}</Text>
      </Stack>;
    })}
  </Stack></Box>;
}
