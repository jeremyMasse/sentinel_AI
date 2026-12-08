const http=require('node:http'), fs=require('node:fs'),path=require('node:path');
const {makeIncident,analyze,SCENARIOS}=require('./src/engine.js');
const PORT=Number(process.env.PORT||3000);
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/sentinel-ai.html')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'});return res.end(fs.readFileSync(path.join(__dirname,'public/sentinel-ai.html')))}
 if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{status:'ok',llmConfigured:false});
 const match=url.pathname.match(/^\/api\/(analyze|llm)\/([a-z]+)$/);
 if(!match||!Object.hasOwn(SCENARIOS,match[2]))return send(res,404,{error:'Not found'});
 const [,kind,id]=match;
 if(kind==='llm')return send(res,410,{error:'Use the free optional local Ollama agent in the V2 lab.'});
 if(req.method!=='GET')return send(res,405,{error:'Method not allowed'});
 const incident=makeIncident(id);return send(res,200,{mode:'statistical-demo',incident,analysis:analyze(incident)});
});
server.listen(PORT,process.env.HOST||'127.0.0.1',()=>console.log('Sentinel AI on port '+PORT));
