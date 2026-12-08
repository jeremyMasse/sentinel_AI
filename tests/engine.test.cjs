const test=require('node:test'), assert=require('node:assert/strict');
const {SCENARIOS,makeIncident,analyze,detect}=require('../src/engine.js');
for(const [id,s] of Object.entries(SCENARIOS)){
 test('detect and rank '+id,()=>{const d=makeIncident(id),r=analyze(d);assert.equal(r.root,s.primary);assert.ok(r.findings.length>=3);assert.ok(r.ranks[0].evidence.length);assert.equal(r.actions.length,3);});
}
test('healthy baseline produces no anomalies',()=>{const d=makeIncident('sql');for(const svc of Object.values(d.series))for(const m of Object.keys(svc))svc[m]=Array.from({length:24},(_,i)=>svc[m][i%10]);d.logs=[];assert.equal(detect(d).length,0);assert.equal(analyze(d).root,null)});
test('single spike ignored',()=>{const d=makeIncident('sql');for(const svc of Object.values(d.series))for(const m of Object.keys(svc))svc[m]=Array.from({length:24},(_,i)=>svc[m][i%10]);d.series.api.latency[15]=9999;assert.equal(detect(d).length,0)});
test('unknown scenario rejected',()=>assert.throws(()=>makeIncident('bad')));
