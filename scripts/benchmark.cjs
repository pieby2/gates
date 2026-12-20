const { demoRelease } = require('../.tmp-test/src/services/demoRelease.js');
const { simulate } = require('../.tmp-test/src/impact.js');
const { performance } = require('node:perf_hooks');
const assert = require('node:assert/strict');
const sample = demoRelease();
for (const size of [10, 100, 1000]) {
  const rows = Array.from({length:size}, (_,i) => ({...sample.rows[i % 10],issueKey:'DEMO-'+i}));
  const matrix = {...sample,rows};
  const times = [];
  for (let i=-30;i<200;i++) {
    const start = performance.now();
    const result = simulate(matrix,'REQ-101');
    const elapsed = performance.now()-start;
    assert.equal(result.affected.length, size*0.3);
    assert.equal(result.projected,73);
    if(i>=0) times.push(elapsed);
  }
  times.sort((a,b)=>a-b);
  console.log({size, medianMs:(times[99]+times[100])/2, p95Ms:times[189]});
}
