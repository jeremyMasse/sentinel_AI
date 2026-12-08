'use strict';
const roles=['gateway','api','db','cache','worker'];
const median=values=>{if(!values.length)return null;const xs=[...values].sort((a,b)=>a-b);return (xs[Math.floor((xs.length-1)/2)]+xs[Math.ceil((xs.length-1)/2)])/2;};
const p95=values=>values.length?[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]:null;
const round=n=>n===null?null:Math.round(n*100)/100;
function summarize(records){
 return Object.fromEntries(roles.map(service=>[service,Object.fromEntries(['baseline','incident'].map(phase=>{
  const rows=records.filter(r=>r.service===service&&r.phase===phase),a=rows.map(r=>r.attributes);
  return [phase,{requests:rows.length,errors:rows.filter(r=>r.status>=400).length,p50:round(median(rows.map(r=>r.durationMs))),p95:round(p95(rows.map(r=>r.durationMs))),queryMs:round(median(a.filter(x=>x.purpose==='list').map(x=>x.queryMs))),plans:[...new Set(a.map(x=>x.queryPlan).filter(Boolean))],missRate:a.length&&service==='cache'?round(a.filter(x=>x.cacheHit===false).length/a.length):null,queueWaitMs:round(median(a.map(x=>x.queueWaitMs).filter(Number.isFinite))),workMs:round(median(a.map(x=>x.workMs).filter(Number.isFinite)))}];
 }))]));
}
function analyze(records){
 const metrics=summarize(records), findings=[];
 const add=(service,score,fact,check)=>findings.push({service,score,fact,check});
 const db=metrics.db,cache=metrics.cache,worker=metrics.worker;
 if(db.incident.plans.some(p=>/SCAN missions/i.test(p))&&!db.baseline.plans.some(p=>/SCAN missions/i.test(p))&&db.incident.queryMs>Math.max(.15,db.baseline.queryMs*2))
  add('db',100,`Le plan passe de ${db.baseline.plans.join(' / ')} à ${db.incident.plans.join(' / ')} ; médiane SQL ${db.baseline.queryMs} → ${db.incident.queryMs} ms.`,`Comparer EXPLAIN QUERY PLAN ; rétablir un prédicat indexable dans le lab.`);
 if(cache.incident.missRate!==null&&cache.baseline.missRate!==null&&cache.incident.missRate-cache.baseline.missRate>.5&&db.incident.requests>db.baseline.requests*1.3)
  add('cache',100,`Cache misses ${Math.round(cache.baseline.missRate*100)} → ${Math.round(cache.incident.missRate*100)} % ; appels SQL ${db.baseline.requests} → ${db.incident.requests}.`,`Vérifier la réutilisation des clés et restaurer le cache dans le lab.`);
 if(worker.incident.workMs>Math.max(20,worker.baseline.workMs*3)&&worker.incident.queueWaitMs>Math.max(10,worker.baseline.queueWaitMs*2))
  add('worker',100,`Temps de travail ${worker.baseline.workMs} → ${worker.incident.workMs} ms ; attente en file ${worker.baseline.queueWaitMs} → ${worker.incident.queueWaitMs} ms.`,`Mesurer la capacité de consommation, puis réduire le temps de traitement dans le lab.`);
 for(const service of roles){const {baseline:b,incident:i}=metrics[service];if(i.p95!==null&&b.p95!==null&&i.p95>Math.max(b.p95*2,b.p95+10)&&!findings.some(x=>x.service===service))add(service,30,`Latence p95 ${b.p95} → ${i.p95} ms. Symptôme, pas preuve de cause.`,`Examiner les spans enfants.`);}
 findings.sort((a,b)=>b.score-a.score);const primary=findings.filter(f=>f.score===100);
 return {metrics,findings,root:primary.length===1?primary[0].service:null,summary:primary.length===1?`Hypothèse principale : ${primary[0].service}. ${primary[0].fact}`:'Pas de cause unique suffisamment étayée.',scoreMeaning:'100 = signature spécifique corroborée ; 30 = symptôme. Pas une probabilité.'};
}
module.exports={analyze,summarize,roles};
