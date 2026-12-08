const SERVICES = [
  {id:'gateway', label:'API Gateway', deps:['api']},
  {id:'api', label:'ExtraPilot API', deps:['db','queue']},
  {id:'db', label:'PostgreSQL', deps:[]},
  {id:'queue', label:'Worker / Redis', deps:[]}
];
const SCENARIOS = {
  sql:{title:'Régression SQL', description:'Un déploiement est suivi d’une augmentation de la latence et des erreurs SQL.', primary:'db', deployment:'api', metric:'latency', logs:[
    {service:'api',level:'WARN',message:'release 9f2b12 deployed: mission listing updated',at:10},
    {service:'db',level:'ERROR',message:'statement timeout: SELECT missions WHERE organization_id = $1 ORDER BY created_at',at:12},
    {service:'api',level:'ERROR',message:'upstream database query exceeded deadline',at:14},
    {service:'gateway',level:'ERROR',message:'504 upstream timeout /missions',at:17}
  ], pattern:'db_timeout', actions:['Comparer le plan EXPLAIN ANALYZE sur une base de test.','Vérifier index et cardinalité sur organization_id et created_at.','Tester une correction et comparer la latence avant/après.']},
  queue:{title:'Saturation du worker',description:'La file de tâches s’accumule, puis les requêtes applicatives ralentissent.',primary:'queue',deployment:null,metric:'queue',logs:[
    {service:'queue',level:'WARN',message:'job backlog exceeds threshold; retries increasing',at:12},
    {service:'queue',level:'ERROR',message:'worker concurrency exhausted',at:13},
    {service:'api',level:'WARN',message:'async job acknowledgement delayed',at:15},
    {service:'gateway',level:'WARN',message:'upstream response delayed',at:18}
  ],pattern:'queue_saturation',actions:['Examiner la profondeur de file et le taux de consommation.','Identifier les tâches lentes et les retries répétés.','Tester une augmentation bornée de capacité en préproduction.']},
  cache:{title:'Tempête de cache',description:'Le taux d’échec du cache augmente et surcharge PostgreSQL.',primary:'queue',deployment:'queue',metric:'errors',logs:[
    {service:'queue',level:'WARN',message:'release 531c9b deployed: TTL configuration changed',at:10},
    {service:'queue',level:'ERROR',message:'cache miss storm; key expiration synchronized',at:12},
    {service:'db',level:'WARN',message:'connection pool nearing saturation',at:14},
    {service:'api',level:'ERROR',message:'database connection acquisition timeout',at:16},
    {service:'gateway',level:'ERROR',message:'503 upstream unavailable',at:19}
  ],pattern:'cache_miss',actions:['Vérifier la distribution des TTL et des cache misses.','Tester des TTL avec jitter et une protection anti-stampede.','Comparer la pression sur le pool de connexions en préproduction.']}
};
const METRICS = ['latency','errors','queue'];
const BASE = {
 gateway:{latency:75,errors:.3,queue:0},api:{latency:110,errors:.5,queue:0},
 db:{latency:36,errors:.15,queue:0},queue:{latency:22,errors:.2,queue:9}
};
const median = xs => {const a=[...xs].sort((a,b)=>a-b);return (a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2};
function makeIncident(id){
 const scenario=SCENARIOS[id]; if(!scenario) throw new Error('Unknown scenario');
 const series=Object.fromEntries(SERVICES.map(s=>[s.id,Object.fromEntries(METRICS.map(m=>[m,Array.from({length:24},(_,i)=>{
 const b=BASE[s.id][m], noise=Math.sin(i*2.7+s.id.length)*Math.max(b*.06,.035);
 let impact=0;
 const onset=s.id===scenario.primary?12:s.id==='db'&&id==='cache'?14:s.id==='api'?15:s.id==='gateway'?18:99;
 if(i>=onset){const ramp=Math.min(1,(i-onset+1)/4);
 if(m==='latency') impact=(s.id===scenario.primary?480:s.id==='db'?290:s.id==='api'?680:470)*ramp;
 if(m==='errors') impact=(s.id===scenario.primary?9:s.id==='db'?2.5:s.id==='api'?6:4)*ramp;
 if(m==='queue'&&s.id==='queue'&&id==='queue') impact=620*ramp;
 }
 return Math.round(Math.max(0,b+noise+impact)*100)/100;
 })]))]));
 return {id,series,logs:scenario.logs,deployment:scenario.deployment?{service:scenario.deployment,at:10}:null};
}
function detect(incident){
 const findings=[];
 for(const s of SERVICES) for(const metric of METRICS){
 const values=incident.series[s.id][metric], baseline=values.slice(0,10), center=median(baseline), mad=median(baseline.map(x=>Math.abs(x-center)));
 const scale=Math.max(1.4826*mad,metric==='errors'?.15:metric==='queue'?5:10);
 const scores=values.map(x=>Math.max(0,(x-center)/scale));
 const onset=scores.findIndex((x,i)=>i>=10&&x>5&&scores[i+1]>5);
 if(onset>=0) findings.push({service:s.id,metric,onset,score:Math.round(Math.max(...scores)*10)/10,baseline:center,current:values.at(-1)});
 }
 return findings.sort((a,b)=>a.onset-b.onset||b.score-a.score);
}
function analyze(incident){
 const findings=detect(incident), affected=[...new Set(findings.map(f=>f.service))];
 const first=Object.fromEntries(affected.map(s=>[s,Math.min(...findings.filter(f=>f.service===s).map(f=>f.onset))]));
 const ranks=affected.map(service=>{
 const downstream=SERVICES.filter(s=>s.deps.includes(service)&&affected.includes(s.id)&&first[s.id]>first[service]).length;
 const logs=incident.logs.filter(l=>l.service===service&&l.level==='ERROR'&&Math.abs(l.at-first[service])<=2);
 const score= (24-first[service])*3+downstream*12+logs.length*8;
 return {service,score,onset:first[service],downstream,evidence:logs.map(l=>l.message)};
 }).sort((a,b)=>b.score-a.score);
 const root=ranks[0];
 const primaryLog=root?.evidence.join(' ')||'';
 const playbook=primaryLog.includes('statement timeout')?'sql':primaryLog.includes('cache miss')?'cache':primaryLog.includes('concurrency exhausted')?'queue':null;
 const actions=playbook?SCENARIOS[playbook].actions:['Vérifier les métriques et les logs corrélés avant toute action.'];
 return {findings,ranks,root:root?.service||null,actions,summary:root?SERVICES.find(s=>s.id===root.service).label+' est le premier candidat causal : anomalie persistante détectée à T+'+root.onset+' min, '+root.downstream+' service(s) dépendant(s) dégradé(s) ensuite. Hypothèse à confirmer.':'Aucune anomalie persistante détectée.'};
}
if(typeof module!=='undefined') module.exports={SERVICES,SCENARIOS,METRICS,makeIncident,detect,analyze};
