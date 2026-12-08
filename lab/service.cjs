'use strict';
// Five isolated HTTP roles. No external traffic or production credentials.
const http = require('node:http');
const {randomBytes} = require('node:crypto');
const {performance} = require('node:perf_hooks');
const role = process.env.ROLE;
const roles = ['gateway','api','db','cache','worker'];
if (!roles.includes(role)) throw Error('Invalid ROLE');
const port = Number(process.env.PORT || 4100 + roles.indexOf(role));
const endpoint = name => process.env[name.toUpperCase()+'_URL'] || `http://127.0.0.1:${4100+roles.indexOf(name)}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
const hex = n => randomBytes(n).toString('hex');
let fault = false, phase = 'baseline', records = [], cache = new Map(), queueDepth=0, tail=Promise.resolve();
let total=0, failed=0, duration=0;
let db, fast, slow, fastPlan, slowPlan;
if(role==='db') {
  const {DatabaseSync}=require('node:sqlite');
  db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE missions(id INTEGER PRIMARY KEY, org INTEGER NOT NULL, created INTEGER NOT NULL, title TEXT NOT NULL);
  WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<160000)
  INSERT INTO missions SELECT i,i%1000,i,'Mission '||i FROM n;
  CREATE INDEX idx_missions_org_created ON missions(org, created DESC);`);
  const indexed='SELECT id,title FROM missions WHERE org=? ORDER BY created DESC LIMIT 20';
  const regression='SELECT id,title FROM missions WHERE org+0=? ORDER BY created DESC LIMIT 20';
  fast=db.prepare(indexed); slow=db.prepare(regression);
  fastPlan=db.prepare('EXPLAIN QUERY PLAN '+indexed).all(1).map(x=>x.detail).join('; ');
  slowPlan=db.prepare('EXPLAIN QUERY PLAN '+regression).all(1).map(x=>x.detail).join('; ');
}
function reply(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function request(name,route,span){
  const res=await fetch(endpoint(name)+route,{headers:{traceparent:`00-${span.traceId}-${span.spanId}-01`},signal:AbortSignal.timeout(6000)});
  if(!res.ok) throw Error(`${name} HTTP ${res.status}`);
  return res.json();
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&url.pathname==='/health') return reply(res,200,{role});
  if(req.method==='GET'&&url.pathname==='/telemetry') return reply(res,200,{role,records});
  if(req.method==='GET'&&url.pathname==='/metrics') {
    res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4'});
    return res.end(`# TYPE sentinel_requests_total counter\nsentinel_requests_total{service="${role}"} ${total}\n# TYPE sentinel_errors_total counter\nsentinel_errors_total{service="${role}"} ${failed}\n# TYPE sentinel_request_duration_seconds_sum counter\nsentinel_request_duration_seconds_sum{service="${role}"} ${duration/1000}\n# TYPE sentinel_queue_depth gauge\nsentinel_queue_depth{service="${role}"} ${queueDepth}\n`);
  }
  if(req.method==='POST'&&url.pathname==='/control'){
    const mode=url.searchParams.get('phase');
    if(!['baseline','incident'].includes(mode))return reply(res,400,{error:'unknown phase'});
    phase=mode;fault=mode==='incident'&&url.searchParams.get('fault')==='1';
    if(mode==='baseline'){records=[];if(url.searchParams.get('keep')!=='1')cache.clear();}
    return reply(res,200,{ok:true});
  }
  if(req.method!=='GET'||url.pathname!=='/work')return reply(res,404,{error:'not found'});
  const org=Number(url.searchParams.get('org')||'1');
  if(!Number.isInteger(org)||org<0||org>=1000)return reply(res,400,{error:'invalid org'});
  const parent=/^00-([a-f0-9]{32})-([a-f0-9]{16})-01$/.exec(req.headers.traceparent||'');
  const span={service:role,phase,traceId:parent?.[1]||hex(16),spanId:hex(8),parentSpanId:parent?.[2]||'',startUnixNano:(BigInt(Date.now())*1000000n).toString(),attributes:{}};
  const t=performance.now();let status=200, data;
  try{
    if(role==='gateway') data=await request('api',`/work?org=${org}`,span);
    if(role==='api'){
      const missions=await request('db',`/work?org=${org}&purpose=list`,span);
      const summary=await request('cache',`/work?org=${org}`,span);
      await request('worker',`/work?org=${org}`,span);
      data={count:missions.count,summary:summary.count};
    }
    if(role==='db'){
      const begin=performance.now();
      const rows=(fault?slow:fast).all(org);
      span.attributes.queryMs=performance.now()-begin;
      span.attributes.queryPlan=fault?slowPlan:fastPlan;
      span.attributes.purpose=url.searchParams.get('purpose')==='summary'?'summary':'list';
      data={count:rows.length};
    }
    if(role==='cache'){
      const hit=!fault&&cache.has(org); span.attributes.cacheHit=hit;
      if(hit)data=cache.get(org);else {data=await request('db',`/work?org=${org}&purpose=summary`,span);cache.set(org,data);}
    }
    if(role==='worker'){
      const queued=performance.now();span.attributes.queueDepth=++queueDepth;
      const job=tail.then(async()=>{span.attributes.queueWaitMs=performance.now()-queued;const begin=performance.now();await sleep(fault?75:4);span.attributes.workMs=performance.now()-begin;});
      tail=job.catch(()=>{});try{await job;}finally{queueDepth--;}
      data={ack:true};
    }
  }catch(e){status=502;data={error:'dependency unavailable'};span.attributes.error=String(e.message).slice(0,200);}
  span.events=[];if(role==='db')span.events.push({level:'INFO',message:'SQL plan: '+span.attributes.queryPlan});if(role==='cache')span.events.push({level:'INFO',message:span.attributes.cacheHit?'Cache hit':'Cache miss: request to database'});if(role==='worker')span.events.push({level:'INFO',message:`Job completed, queue wait ${Math.round(span.attributes.queueWaitMs||0)} ms`});if(status>=400)span.events.push({level:'ERROR',message:span.attributes.error});
  span.durationMs=performance.now()-t;span.status=status;span.endUnixNano=(BigInt(span.startUnixNano)+BigInt(Math.round(span.durationMs*1e6))).toString();
  total++;duration+=span.durationMs;if(status>=400)failed++;
  records.push(span);if(records.length>1000)records.shift();
  reply(res,status,data);
});
server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`${role} ready on ${port}`));
