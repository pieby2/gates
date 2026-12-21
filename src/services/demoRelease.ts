import {evaluateIssueFromData, calculateRiskLevel} from './traceabilityService';
import type {JiraIssueRaw} from './jiraService';
import type {ReleaseTraceabilityMatrix, TestEvidence, RiskAssessment, QaSignOff} from '../types';
import {getDefaultProjectConfig} from './storageService';

// These fixtures run through the production evaluator without writing Jira or KVS.
export function demoRelease(): ReleaseTraceabilityMatrix {
  const fixVersion = 'Sample v2.4';
  const config = getDefaultProjectConfig('DEMO');
  const at = (minute: number) => new Date(Date.UTC(2026,11,15,10,minute)).toISOString();
  const titles = ['Infusion rate limit','Occlusion alarm','Battery warning','Flow sensor calibration',
    'Bolus lockout','Startup self-check','Display contrast','Pump event log','Alarm volume','Low-flow detection'];
  const rows = titles.map((summary,i) => {
    const key = 'DEMO-' + (101+i);
    const make = (key:string,name:string):JiraIssueRaw => ({
      key, id:key, self:'', fields:{summary, issuetype:{name}, assignee:null,
        status:{name:'Done',statusCategory:{key:'done'}},fixVersions:[{id:'1',name:fixVersion}]},
    });
    const issue = make(key,'Change');
    const requirement = make('REQ-' + (i===4 || i===5 ? 101 : 101+i),'Story');
    const test = make('TEST-' + (101+i),'Test');
    issue.fields.issuelinks = [requirement,test].map(t=>({id:t.key,type:{name:'Relates'},outwardIssue:t}));
    const severity = ([5,4,3,2,1] as const)[i%5];
    const score = severity * severity;
    const riskAssessment:RiskAssessment|null = i===3 ? null : {
      issueKey:key, severity, probability:severity, score, level:calculateRiskLevel(score),
      mitigationSummary:'Simulated independent bounds check',assessedAt:at(1),
      assessedByName:'Demo engineer',assessedByAccountId:'sample-engineer',
    };
    const evidence = new Map<string,TestEvidence>([[test.key,{result:{
      id:test.key, outcome:i===1?'Fail':'Pass',tester:'Demo tester',testerId:'sample-tester',
      notes:'Synthetic boundary test',recordedAt:at(5),
    }}]]);
    const base = {issue, remoteLinks:[], config, riskAssessment, evidence,
      detailsMap:new Map([requirement,test].map(t=>[t.key,t] as const))};
    const before = evaluateIssueFromData({...base,qaSignOff:null});
    const qaSignOff:QaSignOff|null = i===0 || i>=4 ? {
      issueKey:key,signedAt:at(10),signedByAccountId:'sample-reviewer',signedByName:'Simulated reviewer',
      evidenceFingerprint:before.evidenceVersion!,selfSignOffOverride:false,rationale:'Sample only',
    } : null;
    if (i===0 && qaSignOff) {
      evidence.get(test.key)!.reopenedAt=at(15);
      evidence.get(test.key)!.completedAt=at(17);
      qaSignOff.invalidatedAt=at(18);
    }
    return evaluateIssueFromData({...base,qaSignOff});
  });
  const readyCount=rows.filter(r=>r.isAuditReady).length;
  return {projectKey:'DEMO',fixVersion,framework:config.framework,rows,totalIssues:rows.length,
    readyCount,blockedCount:rows.length-readyCount,averageScore:Math.round(rows.reduce((sum,r)=>sum+r.readinessScore,0)/rows.length)};
}
