'use strict';
const fs=require('node:fs');const path=require('node:path');const http=require('node:http');const crypto=require('node:crypto');
const {run,startLocal,scenarios}=require('./runner.cjs');const {investigate}=require('./agent.cjs');
const host=process.env.LAB_HOST||'127.0.0.1',port=Number(process.env.LAB_PORT||3001),token=process.env.SENTINEL_ADMIN_TOKEN;
let report=null,busy=false,lastAI=0,stop;
function send(res,status,value){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
function auth(req){if(!token)return false;const a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+token);return a.length===b.length&&crypto.timingSafeEqual(a,b);}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const requestHost=req.headers.host||'';
 if(!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(requestHost))return send(res,403,{error:'Local access only'});
 if(req.method==='GET'&&['/','/sentinel-ai.html'].includes(url.pathname)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});return res.end(fs.readFileSync(path.join(__dirname,'../public',url.pathname==='/'?'sentinel-ai-lab.html':'sentinel-ai.html')));}
 if(req.method==='GET'&&url.pathname==='/api/lab/status')return send(res,200,{live:true,llmConfigured:!!process.env.OLLAMA_MODEL,tokenRequired:!!token,provider:process.env.OLLAMA_MODEL?'ollama':null});
 const origin=req.headers.origin;if(origin&&origin!==`http://${req.headers.host}`&&origin!==`https://${req.headers.host}`)return send(res,403,{error:'Origin refused'});
 if(req.method!=='POST')return send(res,404,{error:'Not found'});
 if(busy)return send(res,409,{error:'A run is already in progress'});
 const scenario=url.searchParams.get('scenario');
 if(url.pathname==='/api/lab/run'&&Object.hasOwn(scenarios,scenario)){busy=true;try{report=await run(scenario);return send(res,200,report);}catch(e){console.error(e.message);return send(res,502,{error:'Lab run failed'});}finally{busy=false;}}
 if(url.pathname==='/api/lab/investigate'){
  if(!process.env.OLLAMA_MODEL)return send(res,503,{error:'LLM not configured'});
  if(token&&!auth(req))return send(res,401,{error:'Unauthorized'});
  if(!report||report.scenario!==scenario||report.capturedAt!==url.searchParams.get('capture'))return send(res,409,{error:'Run this scenario again first'});
  if(Date.now()-lastAI<15000)return send(res,429,{error:'Retry later'});
  busy=true;lastAI=Date.now();try{return send(res,200,await investigate(report));}catch(e){console.error(e.message);return send(res,502,{error:'Investigation failed'});}finally{busy=false;}
 }
 return send(res,404,{error:'Not found'});
});
(async()=>{if(!process.env.GATEWAY_URL)stop=await startLocal();server.listen(port,host,()=>console.log(`Sentinel lab: http://${host}:${port}`));})().catch(e=>{console.error(e.message);process.exitCode=1;});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stop?.();server.close(()=>process.exit(0));});
