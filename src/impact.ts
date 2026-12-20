import type {ReleaseTraceabilityMatrix, LinkedArtifact} from './types';

export const sourceId = (a:LinkedArtifact) => a.sourceKey ?? a.id;
export function sources(matrix:ReleaseTraceabilityMatrix) {
  return [...new Set(matrix.rows.flatMap(r=>r.gates.requirement.artifacts.map(sourceId)))].sort();
}

// Every test on a change verifies its full set of linked requirements.
// Losing a previously passing gate costs exactly 25 points, never twice.
export function simulate(matrix: ReleaseTraceabilityMatrix, requirement:string) {
  if (!sources(matrix).includes(requirement)) throw new Error('Choose a linked requirement in this release.');
  const paths = matrix.rows.map(row=>{
    const affected = row.gates.requirement.artifacts.some(a=>sourceId(a)===requirement);
    const tests = row.gates.verification.artifacts;
    const points = affected ? 25*(Number(row.gates.verification.passed)+Number(row.gates.qaSignOff.passed)) : 0;
    return {
      key:row.issueKey, url:row.issueUrl, affected, tests:tests.map(t=>t.id),
      retest:affected ? tests.filter(t=>t.decision==='Passed').map(t=>t.id) : [],
      approvalLost:affected && row.gates.qaSignOff.passed,
      current:row.readinessScore, projected:row.readinessScore-points,
    };
  });
  const affected=paths.filter(p=>p.affected);
  return {
    mode:'Read-only simulation of a material requirement edit. No changes saved.',
    assumption:'Every test covers all requirements on its linked change. Risk and requirement links stay in place.',
    requirement, version:matrix.fixVersion, current:matrix.averageScore,
    projected:Math.round(paths.reduce((sum,p)=>sum+p.projected,0)/paths.length),
    affected, untouched:paths.filter(p=>!p.affected).map(p=>p.key),
    retestCount:affected.reduce((n,p)=>n+p.retest.length,0),
    approvalsLost:affected.filter(p=>p.approvalLost).length,
    decision: paths.every(p=>p.projected===100)?'GO':'NO-GO',
  };
}
