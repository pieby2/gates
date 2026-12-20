import React from 'react';
import {Heading, Inline, Lozenge, Stack, Text} from '@forge/react';
import {timeline} from '../../releaseInsights';
import type {IssueTraceabilityReport} from '../../types';

export function EvidenceTimeline({row}:{row:IssueTraceabilityReport}) {
  const events = timeline(row);
  if (!events.length) return null;
  return <Stack space="space.100">
    <Heading as="h4" size="small">Recent evidence · UTC</Heading>
    {events.map(({at,label,kind},i)=><Inline key={i} space="space.100" shouldWrap>
      <Text size="small" color="color.text.subtlest">{new Date(at).toISOString().slice(0,19).replace('T',' ')}</Text>
      <Lozenge appearance={kind}>{label}</Lozenge>
    </Inline>)}
  </Stack>;
}
