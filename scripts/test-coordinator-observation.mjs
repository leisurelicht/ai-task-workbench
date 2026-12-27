import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {sampleOnce} from "./sample-coordinator.mjs";
import worker from "../worker/index.js";
// Synthetic only. No network or real owner identities.
const sql=new DatabaseSync(":memory:");
for(const f of ["0000_empty_board.sql","0001_task_family.sql","0002_priority.sql","0003_coordinator_observation.sql"])sql.exec(readFileSync(new URL("../drizzle/"+f,import.meta.url),"utf8"));
const DB={prepare(q){const s=sql.prepare(q);let a=[];return {bind(...v){a=v;return this},first(k){const r=s.get(...a);return (k?r?.[k]:r)??null},all(){return {results:s.all(...a)}},run(){return {success:true,meta:s.run(...a)}}}},batch(steps){sql.exec("BEGIN");try{const r=steps.map(x=>x.run());sql.exec("COMMIT");return r}catch(e){sql.exec("ROLLBACK");throw e}}};
const origin="https://synthetic.invalid",owner="synthetic-coordinator",digest=createHash("sha256").update(JSON.stringify(["ideas-owner-v1",owner])).digest("hex");
const env={DB,IDEAS_OWNER_SHA256:digest,COORDINATOR_OBSERVATION_EPOCH:"synthetic_epoch_0001"};
async function request(path,body,options={}){const r=await worker.fetch(new Request(origin+path,{method:body?"POST":"GET",headers:{"oai-authenticated-user-id":owner,"content-type":"application/json",...options.headers},body:body?JSON.stringify(body):undefined}),options.env??env);return {status:r.status,body:await r.json()}}
async function call(name,args={},options={}){const r=await request("/mcp",{jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}},options);return r.body.result}
const value=r=>JSON.parse(r.content[0].text);
const get=()=>request("/api/v2/coordinator-observation");
const read=async()=>value(await call("read_coordinator_sessions"));
const record=async x=>call("record_coordinator_sessions",x);
const old=async()=> (await request("/api/v2/board")).body;
const base=x=>({generation:x.generation,revision:x.revision,updated_at:x.updated_at,receipt_revision:x.receipt_revision,expected_epoch:x.epoch_id,expected_sequence:x.sequence});
const originPage=await old();
async function task(id,project="测试",scope="personal"){
 const b=await old();
 const r=await call("commit_development_task",{operation_id:"create_"+id,base_revision:b.revision,base_updated_at:b.updated_at,create:true,
 task:{id,name:"测试任务",project,scope,status:"queued",model:"",commit:"",summary:"",test:"",blocker:"",next:""}});
 assert.ok(value(r).persisted);
}
await task("A");await task("B");await task("C","另一项目","work");
const original=await old(),initial=await read();
assert.equal(initial.sequence,0);assert.deepEqual(initial.sessions,[]);
const sha=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
assert.equal(initial.epoch_id,sha(["coordinator-epoch-v1",env.COORDINATOR_OBSERVATION_EPOCH,sha(["coordinator-owner-v1",digest])]));
const now=Date.now();
const session=(id,status,task_ids=["A"],extra={})=>({host:"local",environment:"synthetic-env",thread_id:"thread-"+id,turn_id:"turn-"+id,task_ids,status,
 source_state:status==='running'?'reported_active':status==='terminal'?'reported_terminal':'unknown',
 wait_clear:status==='running',completed_at:status==='terminal'?Math.floor(now/1000):null,sampled_at:now,...extra});
const x={...base(initial),sessions:[session("01","running",["A","B"]),session("02","terminal"),session("03","unknown"),session("04","running",["A"],{turn_id:"turn-01"})]};
assert.equal((await get()).status,200);
for(const bad of [
 {...x,expected_epoch:undefined},{...x,expected_epoch:'0'.repeat(64)},
 {...x,revision:'stale'},{...x,updated_at:'stale'},{...x,receipt_revision:1},
 ...[{source_state:'fake'},{source_state:'reported_waiting'},{wait_clear:false},{completed_at:1},{source_state:undefined}]
  .map(extra=>({...x,sessions:[session('bad','running',['A'],extra)]})),
 ...[0,-1,null,1.2,now,Math.floor(now/1000)+1].map(completed_at=>({...x,sessions:[session('bad','terminal',['A'],{completed_at})]})),
 {...x,sessions:[session("01","running",["A","C"])]},
 {...x,sessions:[session("01","running",["missing"])]},
 {...x,sessions:[session("01","running",["A"],{sampled_at:now-60001})]},
 {...x,sessions:[session("01","running",["A"],{sampled_at:now+300000})]},
 {...x,sessions:[session("01","running"),session("01","terminal",["B"])]},
 {...x,sessions:[session("01","running"),session("01","terminal",["B"],{turn_id:"new"})]},
 {...x,sessions:[{...session("01","running"),content:"private"}]},
 {...x,generation:"wrong"},
])assert.equal((await record(bad)).isError,true);
for(const opt of [{headers:{"oai-authenticated-user-id":""}},{env:{...env,IDEAS_OWNER_SHA256:undefined}},{env:{...env,COORDINATOR_OBSERVATION_EPOCH:undefined}},{headers:{"oai-authenticated-user-id":"different"}},{headers:{origin:"https://other.invalid"}},{headers:{"sec-fetch-site":"cross-site"}}]){
 assert.equal((await request("/api/v2/coordinator-observation",undefined,opt)).status,404);
 assert.equal((await call("record_coordinator_sessions",x,opt)).isError,true);
 assert.equal((await call("read_coordinator_sessions",{},opt)).isError,true);
}
const disabledList=await request("/mcp",{jsonrpc:"2.0",id:1,method:"tools/list"},{env:{...env,COORDINATOR_OBSERVATION_EPOCH:undefined}});
const schemas=disabledList.body.result.tools.filter(t=>t.name.includes("coordinator"));
assert.equal(schemas.length,2);
const anonymous=await request('/mcp',{jsonrpc:'2.0',id:1,method:'tools/list'},{env:{},headers:{'oai-authenticated-user-id':''}});
assert.deepEqual(anonymous.body.result.tools.filter(t=>t.name.includes('coordinator')),schemas);
assert.equal((await request('/api/v2/coordinator-observation',x)).status,404);
assert.ok(schemas.every(t=>/Disabled by default/.test(t.description)));
assert.ok(schemas[1].inputSchema.required.includes('expected_epoch'));
const e2={env:{...env,COORDINATOR_OBSERVATION_EPOCH:"synthetic_epoch_0002"}};
const reowned={env:{...env,IDEAS_OWNER_SHA256:createHash('sha256').update(JSON.stringify(['ideas-owner-v1','other-owner'])).digest('hex')},headers:{'oai-authenticated-user-id':'other-owner'}};
for(const options of [e2,reowned]){
 const next=value(await call('read_coordinator_sessions',{},options));
 assert.notEqual(next.epoch_id,initial.epoch_id);
 assert.deepEqual({...base(next),expected_epoch:initial.epoch_id},base(initial));
 assert.equal((await call('record_coordinator_sessions',x,options)).isError,true);
}
console.log('PASS E1 -> OFF -> E2 and owner rotation reject stale proposal at same base and seq; schema visible while OFF');
assert.equal(sql.prepare("SELECT count(*) n FROM coordinator_session_snapshot").get().n,0);
// Bypass the sampler: the receiver itself must reject aliases with a valid base and epoch.
const same=session('same','running',['A'],{environment:'ij-one',thread_id:'same-thread',turn_id:'same-turn'});
async function rejectAliases(head){
 const before=sql.prepare('SELECT * FROM coordinator_session_snapshot').all();
 for(const alias of [{environment:'ij-alias'},{host:'durable'},{host:'durable',environment:'ij-alias'},{}]){
  for(const turn_id of ['same-turn','other-turn']){
   const duplicate={...same,...alias,turn_id};
   const rejected=await record({...base(head),sessions:[same,duplicate]});
   assert.equal(rejected.isError,true);
   assert.equal(value(rejected).error,'duplicate_or_conflicting_turn');
  }
 }
 const split=await record({...base(head),sessions:[session('independent','running'),same,{...same,task_ids:['B']}]});
 assert.equal(value(split).error,'duplicate_or_conflicting_turn');
 assert.deepEqual(sql.prepare('SELECT * FROM coordinator_session_snapshot').all(),before);
}
await rejectAliases(initial);
assert.equal((await record(x)).isError,undefined);
const fresh=await read();assert.equal(fresh.sequence,1);assert.equal(fresh.sessions.length,4);
await rejectAliases(fresh);
assert.equal(new Set(fresh.sessions.map(r=>r.session)).size,4);
console.log('PASS direct MCP rejects host/environment aliases, repeated or competing turns and split cards atomically; distinct threads sharing a turn ID remain distinct');
assert.equal(fresh.sessions.filter(r=>r.status==="running").length,2);assert.equal(fresh.sessions.find(r=>r.task_ids.length===2).status,"running");
assert(!JSON.stringify(fresh).includes("thread-"));assert(!sql.prepare("SELECT doc FROM coordinator_session_snapshot").get().doc.includes("synthetic-env"));
assert.equal((await record(x)).isError,true);
const second={...base(fresh),sessions:x.sessions.map(r=>({...r,status:"terminal",source_state:'reported_terminal',completed_at:Math.floor(now/1000),wait_clear:false}))};
const competing=await Promise.all([record(second),record(second)]);assert.equal(competing.filter(r=>!r.isError).length,1);
assert.equal((await read()).sessions.filter(r=>r.status==="terminal").length,4);
assert.deepEqual(await old(),original); // all normal board receipts and events unchanged
const rotated=await request("/api/v2/coordinator-observation",undefined,{env:{...env,COORDINATOR_OBSERVATION_EPOCH:"synthetic_epoch_0002"}});
assert.deepEqual(rotated.body.sessions,[]);
const time=Date.now;Date.now=()=>now+120000;
const stale=await read();
assert.deepEqual(stale.sessions,[]);assert.equal(stale.expires_at,null);
assert.deepEqual(stale.expired_times,['A','B'].map(task_id=>({task_id,attempt:now,verified:now})));
assert.deepEqual((await get()).body,stale);
for(const opt of [e2,reowned])assert.equal(value(await call('read_coordinator_sessions',{},opt)).expired_times,undefined);
Date.now=time;
await task("D");assert.deepEqual((await read()).sessions,[]);
Date.now=()=>now+120001;assert.equal((await read()).expired_times,undefined);Date.now=time;
assert.equal(originPage.total_tasks,0);
// One read per registered run, independent of how many cards display it.
const board=await old(),currentBase=await read();
const protectedTables=()=>sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name<>'coordinator_session_snapshot' ORDER BY name").all()
 .map(({name})=>[name,sql.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()]);
const preserved=protectedTables();
const pin={host:'durable',hostId:'native-pc-7',environment:'test-pc',thread_id:'fixed-thread',turn_id:'fixed-turn'};
const registry=['A','B','D','A'].map(id=>({...pin,generation:board.generation,project:'测试',scope:'personal',task_ids:[id]}));
const binding={host:pin.host,hostId:pin.hostId,environment:pin.environment,authorized:true,connected:true};
const active={type:'active',activeFlags:[]};
const thread={id:pin.thread_id,hostId:pin.hostId,status:active};
const turn={id:pin.turn_id,status:'inProgress',completedAt:null,get items(){throw Error('content accessed')}};
const native={thread,turns:[turn]};
const metadata={native,source:'read_thread',current:true,unambiguous:true,connected:true,
 waitingForApproval:false,waitingForUserInput:false};
let reads=0;
const once=(args={})=>sampleOnce({board,base:currentBase,registry,getBinding:async env=>env===pin.environment?binding:null,readMetadata:async(request,context)=>{
 reads++;
 assert.deepEqual(request,{hostId:'native-pc-7',threadId:'fixed-thread',includeTurns:true,turnLimit:1,itemLimit:1,includeOutputs:false,maxOutputCharsPerItem:0});
 assert.deepEqual(context,{environment:'test-pc'});
 return {...metadata,sampled_at:Date.now(),privateMessage:'do not forward'};
},...args});
const one=await once();
assert.equal(reads,1);
assert.deepEqual(one.summary,{registered:1,running:1,unknown:0,terminal:0});
assert.deepEqual(one.proposal.sessions[0].task_ids,['A','B','D']);
assert.ok(!JSON.stringify(one).includes('do not forward'));
const shared=await record(one.proposal);
assert.equal(shared.isError,undefined);
assert.equal(value(shared).registered_sessions,1);
const echoed=await read();
assert.equal(echoed.sessions.length,1);
assert.deepEqual(echoed.sessions[0].task_ids,['A','B','D']);
assert.equal(echoed.expires_at,one.expiresAt);
assert.equal(echoed.expires_at,one.proposal.sessions[0].sampled_at+120000);
assert.equal((await record(one.proposal)).isError,true);
assert.deepEqual(await old(),board);
const fixed=Date.now();
const withThread=patch=>({native:{...native,thread:{...thread,...patch}}});
const withTurn=patch=>({native:{thread,turns:[{id:turn.id,status:turn.status,completedAt:null,...patch}]}});
for(const patch of [{waitingForUserInput:true},{waitingForUserInput:undefined},{waitingForApproval:true},
 {waitingForApproval:undefined},{connected:false},{unambiguous:false},{current:false},{source:'history'},
 {activeFlags:['waitingForApproval']},{sampled_at:fixed-1},{sampled_at:fixed+1},
 {native:{thread,turns:[]}},{native:{thread,turns:[turn,turn]}},withThread({id:'other'}),
 withThread({hostId:'durable'}),withThread({hostId:undefined}),withThread({environmentId:'other'}),
 withThread({waitingForUserInput:true}),withThread({status:{type:'idle',activeFlags:[]}}),
 withThread({status:{type:'active'}}),withThread({status:{...active,waitingForApproval:true}}),
 ...['waitingForUserInput','waitingForApproval','other'].map(flag=>withThread({status:{...active,activeFlags:[flag]}})),
 withTurn({waitingForUserInput:true}),withTurn({id:'other'}),withTurn({completedAt:fixed}),
 ...['running','waiting','completed',undefined].map(status=>withTurn({status}))]){
 const result=await once({clock:()=>fixed,readMetadata:async()=>({...metadata,sampled_at:fixed,...patch})});
 assert.equal(result.proposal.sessions[0].status,'unknown');
 assert.equal(result.summary.running,null);
}
for(const patch of [{authorized:false},{connected:false},{hostId:'other'},{host:'local'},{environment:'other'}]){
 assert.equal((await once({getBinding:()=>({...binding,...patch})})).summary.unknown,1);
}
assert.equal((await once({getBinding:undefined})).summary.unknown,1);
let checks=0;
assert.equal((await once({getBinding:()=>++checks===1?binding:null,
 readMetadata:()=>({...metadata,sampled_at:Date.now()})})).summary.unknown,1);
assert.equal(checks,2);
assert.equal((await once({readMetadata:async()=>{throw Error('offline')}})).summary.unknown,1);
for(const status of ['completed','failed','interrupted']){
 const ended={thread:{...thread,status:{type:'idle'}},turns:[{id:turn.id,status,completedAt:Math.floor(fixed/1000)}]};
 const result=await once({readMetadata:async()=>({...metadata,sampled_at:Date.now(),native:ended})});
 assert.equal(result.summary.terminal,1);assert.equal(result.proposal.sessions[0].source_state,'reported_terminal');
 assert.equal(result.proposal.sessions[0].status,'terminal');
}
console.log('PASS exact host + environment, newest turn, explicit waits and flags, binding loss, no item reads');
for(const patch of [{hostId:'durable'},{hostId:'other'},{environment:'alias'},{host:'local',hostId:'local',environment:'second-host'},{turn_id:'competing'},{generation:'other'},{task_ids:['C']},{scope:'work'},{project:'设备与维护'},{thread_id:''}]){
 assert.equal(await once({registry:[...registry,{...registry[0],...patch}]}),null);
}
assert.equal(await once({base:{...currentBase,receipt_revision:100}}),null);
assert.equal(await once({registry:[]}),null);
assert.equal(await once({base:{...currentBase,epoch_id:undefined}}),null);
assert.equal(reads,1);
let tick=fixed;
assert.equal(await once({clock:()=>tick,readMetadata:async()=>{tick+=60001;return {...metadata,sampled_at:tick}}}),null);
console.log('PASS offline sample -> synthetic Worker, three cards one read/run, unknown, terminal, CAS, TTL, no task writes');
// Native-style projection: concrete local host with no separate negative wait assertions.
const local={...binding,host:'local',hostId:'local'};
const localRegistry=registry.map(r=>({...r,host:'local',hostId:'local'}));
const sampleAt=Date.now();
const probe=(status,latest,patch={})=>once({base:echoed,registry:localRegistry,clock:()=>sampleAt,getBinding:()=>local,
 readMetadata:async request=>{
  assert.equal(request.hostId,'local');
  return {source:'read_thread',current:true,unambiguous:true,connected:true,sampled_at:sampleAt,
   native:{thread:{...thread,hostId:'local',status},turns:[latest]},...patch}
 }});
const reported=await probe(active,turn);
assert.deepEqual(reported.summary,{registered:1,running:null,unknown:1,terminal:0});
const [unverified]=reported.proposal.sessions;
assert.equal(unverified.source_state,'reported_active');assert.equal(unverified.wait_clear,false);
assert.deepEqual(unverified.task_ids,['A','B','D']);
assert.equal((await record(reported.proposal)).isError,undefined);
const rawActive=await read();
assert.equal(rawActive.sessions[0].status,'unknown');
assert.equal(rawActive.sessions[0].source_state,'reported_active');
for(const flag of ['waitingForApproval','waitingForUserInput','waitingOnApproval','waitingOnUserInput']){
 const waiting=await probe({...active,activeFlags:[flag]},turn);
 assert.equal(waiting.proposal.sessions[0].source_state,'reported_waiting');
 assert.equal(waiting.summary.running,null);
}
const source=async (...params)=>(await probe(...params)).proposal.sessions[0].source_state;
assert.equal(await source(active,turn,{waitingForUserInput:true}),'reported_waiting');
assert.equal(await source({...active,activeFlags:['newFlag']},turn),'unknown');
assert.equal(await source({type:'active'},turn),'unknown');
assert.equal(await source(active,{...withTurn({}).native.turns[0],id:'wrong'}),'unknown');
assert.equal(await source(active,turn,{connected:false}),'unknown');
const seconds=Math.floor(sampleAt/1000);
assert.equal(await source(active,withTurn({startedAt:seconds+1}).native.turns[0]),'unknown');
for(const completedAt of [0,-1,seconds+1,sampleAt,'1',1.5,null,undefined]){
 assert.equal(await source({type:'idle'},{id:turn.id,status:'completed',completedAt}),'unknown');
}
for(const status of ['completed','failed','interrupted']){
 const latest={id:turn.id,status,completedAt:seconds,startedAt:seconds-10};
 assert.equal(await source({type:'idle'},latest),'reported_terminal');
 assert.equal(await source({type:'idle'},{...latest,startedAt:seconds+1}),'unknown');
}
const waitingRow={...unverified,source_state:'reported_waiting',thread_id:'wait',task_ids:['B']};
const endRow={...unverified,source_state:'reported_terminal',status:'terminal',completed_at:seconds-2,
 sampled_at:sampleAt-1000,thread_id:'end',task_ids:['A']};
assert.equal((await record({...base(rawActive),sessions:[unverified,waitingRow,endRow]})).isError,undefined);
const mix=await read();
Date.now=()=>sampleAt+119000;
const expiredResponse=(await get()).body;
assert.deepEqual(expiredResponse.sessions,[]);
assert.deepEqual(expiredResponse.expired_times,['A','B','D'].map(task_id=>({task_id,attempt:sampleAt,verified:task_id==='A'?sampleAt-1000:null})));
assert.equal((await read()).expired_times.length,3);
assert.deepEqual(await old(),board);
Date.now=time;
console.log('PASS active with empty flags remains unconfirmed; waits, terminal seconds, unknown and per-task attempt vs verification');
// Synthetic runtime bindings only. A successful control-plane remove cannot prove the live binding changed.
const off={env:{...env,COORDINATOR_OBSERVATION_EPOCH:'OFF'}};
const disabledProbe={generation:'probe',revision:'probe',updated_at:'probe',receipt_revision:0,
 expected_epoch:'0'.repeat(64),expected_sequence:Number.MAX_SAFE_INTEGER,sessions:[]};
const stored=()=>sql.prepare('SELECT * FROM coordinator_session_snapshot').get();
async function denied(name,args,options,code){
 const r=await call(name,args,options);
 assert.equal(r.isError,true);
 assert.deepEqual(value(r),{error:code});
}
async function verifyOff(head){
 const before=stored();
 await denied('read_coordinator_sessions',{},off,'observation_unavailable');
 await denied('record_coordinator_sessions',disabledProbe,off,'observation_unavailable');
 await denied('record_coordinator_sessions',{...base(head),sessions:[waitingRow]},off,'observation_unavailable');
 assert.deepEqual(await request('/api/v2/coordinator-observation',undefined,off),
  {status:404,body:{error:'observation_unavailable'}});
 assert.deepEqual(stored(),before);
}
// With the old epoch still live the non-mutating probe detects an open gate.
await denied('record_coordinator_sessions',disabledProbe,{env},'invalid_observation');
await verifyOff(mix);
const rotatedHead=value(await call('read_coordinator_sessions',{},e2));
assert.notEqual(rotatedHead.epoch_id,mix.epoch_id);
assert.equal(rotatedHead.sequence,mix.sequence);
assert.deepEqual(rotatedHead.sessions,[]);
assert.equal(rotatedHead.expired_times,undefined);
const nextWrite={...base(rotatedHead),sessions:[waitingRow,endRow]};
const staleEpoch=()=>({...nextWrite,expected_epoch:mix.epoch_id});
await denied('record_coordinator_sessions',staleEpoch(),e2,'observation_epoch_changed');
assert.equal((await call('record_coordinator_sessions',nextWrite,e2)).isError,undefined);
const newHead=value(await call('read_coordinator_sessions',{},e2));
assert.equal(newHead.sequence,mix.sequence+1);
assert.deepEqual(newHead.sessions.map(s=>s.source_state),['reported_waiting','reported_terminal']);
const beforeReject=stored();
await denied('record_coordinator_sessions',{...staleEpoch(),expected_sequence:newHead.sequence},e2,'observation_epoch_changed');
await denied('record_coordinator_sessions',nextWrite,e2,'observation_conflict_read_again');
assert.deepEqual(stored(),beforeReject);
await verifyOff(newHead);
console.log('PASS live E1 vs explicit OFF dual denial, E2 old epoch with current sequence rejected, valid CAS, final OFF');
assert.deepEqual(protectedTables(),preserved);
console.log('PASS unchanged',preserved.length,'non-observation tables across receiver writes');
sql.close();
console.log("PASS exact V5 owner opt-in, binding/scope/duplicate/expiry/CAS, no board writes, raw-source minimization; synthetic only");

// Verify the actual browser's display function extracted from the page without
// launching Chrome/WebKit. Browser layout and user interaction remain untested.
const html=await (await worker.fetch(new Request(origin+"/"),{})).text();
const start=html.indexOf("let coordinatorSnapshot=null,coordinatorRun=0,coordinatorExpiry=0;");
const end=html.indexOf("async function loadCoordinator",start);
assert.ok(start>=0&&end>start);
const evaluate=new Function("snapshot","task","now","current","const Date=class extends globalThis.Date{static now(){return now}};const {generation:boardGeneration,revision:ideasBoardRevision,receipt_revision:receiptRevision,ready:constraintsReady}=current;"+html.slice(start,end)+"coordinatorSnapshot=snapshot;return agentView(task);");
const boundEvaluate=(snapshot,task,now,current={...snapshot,ready:true})=>evaluate(snapshot,task,now,current);
const loadEnd=html.indexOf('// When automatic observation',end);
const reload=new Function('response','board','now','prior',`
 const Date=class extends globalThis.Date{static now(){return now}};
 const document={visibilityState:'visible'},fetch=async()=>({ok:true,json:async()=>response});
 ${html.slice(start,loadEnd)}
 if(prior)coordinatorReadWatermark={epoch:prior.epoch_id,sequence:prior.sequence,asOf:0,kind:'live',signature:'',expiresAt:0};return loadCoordinator(board);
`);
for(let attempt=0;attempt<2;attempt++){
 const restored=await reload(expiredResponse,board,expiredResponse.as_of);
 const a=boundEvaluate(restored,{id:'A'},expiredResponse.as_of),b=boundEvaluate(restored,{id:'B'},expiredResponse.as_of);
 assert.equal(a.label,'已过期');assert.deepEqual(a.rows,[]);assert.ok(!a.running);
 assert.ok(a.note.includes(new Date(sampleAt-1000).toISOString())&&a.note.includes(new Date(sampleAt).toISOString()));
 assert.match(b.note,/本次未核实/);assert.doesNotMatch(b.note,/上次核实/);
}
assert.equal(await reload(expiredResponse,{...board,receipt_revision:99},expiredResponse.as_of),null);
const loaded=await reload(mix,board,mix.as_of);
// Keep one served loader closure across real refresh attempts. Null display does
// not erase the independent epoch/sequence high-water.
const replayHarness=new Function('board','first','now',`
 let time=now,response=first;const Date=class extends globalThis.Date{static now(){return time}};
 const document={visibilityState:'visible'};const fetch=async()=>response.status?{ok:false,status:response.status}:{ok:true,json:async()=>response};
 ${html.slice(start,loadEnd)}
 return {async read(value,at=now){response=value;time=at;coordinatorSnapshot=await loadCoordinator(board);return coordinatorSnapshot;},hide(){coordinatorSnapshot=null;},visibility(value){document.visibilityState=value;coordinatorSnapshot=null;}};
`)(board,mix,mix.as_of);
const high={...mix,sequence:8},low={...mix,sequence:7};
assert.equal((await replayHarness.read(high)).sequence,8);
assert.equal(await replayHarness.read(low),null);assert.equal(await replayHarness.read(low),null);
assert.equal((await replayHarness.read(high)).sequence,8); // identical same-sequence refresh, no TTL extension
assert.equal(await replayHarness.read({...high,sessions:[...high.sessions].reverse()}),null); // conflict
assert.equal(await replayHarness.read(high),null); // poisoned sequence does not revive
replayHarness.hide();assert.equal(await replayHarness.read(low),null);
const newer={...high,sequence:9};assert.equal((await replayHarness.read(newer)).sequence,9);
replayHarness.visibility('hidden');assert.equal(await replayHarness.read(newer),null);
replayHarness.visibility('visible');assert.equal((await replayHarness.read(newer)).sequence,9);
assert.equal(await replayHarness.read({status:503}),null);assert.equal(await replayHarness.read(low),null);
assert.equal((await replayHarness.read({...high,sequence:10})).sequence,10);
assert.equal(await replayHarness.read({status:404}),null);assert.equal(await replayHarness.read({...high,sequence:10}),null);
const newEpoch={...high,epoch_id:'a'.repeat(64),sequence:1};assert.equal((await replayHarness.read(newEpoch)).sequence,1);
assert.equal(await replayHarness.read({...high,sequence:100}),null);
// Higher sequence does not legalize an older sample or regress an exact turn.
const terminalRow={...newEpoch.sessions[0],status:'terminal',source_state:'reported_terminal',wait_clear:false,completed_at:Math.floor(newEpoch.sessions[0].sampled_at/1000)};
const finished={...newEpoch,sequence:2,sessions:[terminalRow,...newEpoch.sessions.slice(1)]};
assert.equal(await replayHarness.read(finished),null); // conflicts with prior same sampled_at
const freshTerminal={...terminalRow,sampled_at:terminalRow.sampled_at+1};
const completed={...finished,sequence:3,as_of:Math.max(finished.as_of,freshTerminal.sampled_at),sessions:[freshTerminal,...finished.sessions.slice(1)]};
assert.equal((await replayHarness.read(completed,completed.as_of)).sequence,3);
const regressed={...newEpoch,sequence:4};assert.equal(await replayHarness.read(regressed),null);
const newerRegressed={...regressed,sequence:5,as_of:Math.max(regressed.as_of,freshTerminal.sampled_at+1),sessions:[{...regressed.sessions[0],sampled_at:freshTerminal.sampled_at+1},...regressed.sessions.slice(1)]};
assert.equal(await replayHarness.read(newerRegressed,newerRegressed.as_of),null);
const ttlEpoch={...high,epoch_id:'b'.repeat(64),sequence:1,as_of:Math.max(high.as_of,newerRegressed.as_of)};
assert.equal((await replayHarness.read(ttlEpoch,ttlEpoch.as_of)).sequence,1);
assert.equal(await replayHarness.read(ttlEpoch,ttlEpoch.expires_at),null);
assert.equal(await replayHarness.read(ttlEpoch),null); // rollback cannot revive expired data
// Transactionality: a valid terminal earlier in a rejected batch must not
// poison that unrelated session, while the genuinely conflicting row is fenced.
const batchTime=ttlEpoch.as_of+1000;
const batch={...high,epoch_id:'c'.repeat(64),sequence:1,as_of:batchTime,expires_at:batchTime+60000,
 sessions:high.sessions.slice(0,2).map(r=>({...r,status:'running',source_state:'reported_active',wait_clear:true,completed_at:null,sampled_at:batchTime-1000}))};
assert.equal((await replayHarness.read(batch,batchTime)).sequence,1);
const rejectedBatch={...batch,sequence:2,sessions:[{...batch.sessions[0],status:'terminal',source_state:'reported_terminal',wait_clear:false,completed_at:Math.floor((batchTime-900)/1000),sampled_at:batchTime-900},
 {...batch.sessions[1],status:'unknown',source_state:'reported_waiting',wait_clear:false}]};
assert.equal(await replayHarness.read(rejectedBatch,batchTime),null);
assert.equal(await replayHarness.read(rejectedBatch,batchTime),null);
assert.equal(await replayHarness.read(batch,batchTime),null);
const recoveredBatch={...batch,sequence:3,sessions:batch.sessions.map(r=>({...r,sampled_at:batchTime-800}))};
assert.equal((await replayHarness.read(recoveredBatch,batchTime)).sequence,3);
assert.ok(recoveredBatch.sessions.every(r=>r.status==='running'));
assert.equal(await replayHarness.read(rejectedBatch,batchTime),null);
assert.equal((await replayHarness.read(recoveredBatch,batchTime)).sequence,3);



assert.equal(await reload(mix,board,mix.as_of,{epoch_id:mix.epoch_id,sequence:mix.sequence+1}),null);
for(const patch of [{source_state:'fake'},{wait_clear:'false'},{status:'running',source_state:'reported_waiting',wait_clear:false},
 {status:'terminal',source_state:'reported_terminal',completed_at:null},{sampled_at:0}]){
 const invalid={...mix,sessions:[{...mix.sessions[0],...patch},...mix.sessions.slice(1)]};
 assert.equal(await reload(invalid,board,mix.as_of),null);
}

const view=boundEvaluate(loaded,{id:'B'},mix.as_of);
assert.equal(view.running,false);assert.equal(view.label,'状态混合');assert.equal(view.brief,'多');
assert.match(view.rows[0].state,/原生报告本轮进行中，等待状态未核实/);
assert.match(view.rows[1].state,/原生报告正在等待/);assert.match(view.note,/内部 Agent 数量未知/);
console.log('PASS actual loadCoordinator across reloads, expired timestamps only, reported states never green');
const displayTime=Date.now();
const snapshot={generation:board.generation,revision:board.revision,receipt_revision:board.receipt_revision,as_of:displayTime,expires:displayTime+1000,sessions:fresh.sessions};
const mixed=boundEvaluate(snapshot,{id:"A"},displayTime);
assert.equal(mixed.label,"2/4*");assert.match(mixed.full,/协调者采样/);assert.match(mixed.note,/非平台 Agent 总数/);
assert.equal(boundEvaluate(snapshot,{id:"B"},displayTime).label,"1/1");
for(const current of [{...snapshot,ready:false},{...snapshot,ready:true,generation:'other'},{...snapshot,ready:true,revision:'other'},{...snapshot,ready:true,receipt_revision:snapshot.receipt_revision+1}]) {
 const denied=boundEvaluate(snapshot,{id:'B'},displayTime,current);assert.equal(denied.label,'待核实');assert.ok(!denied.running);
}

assert.equal(boundEvaluate(snapshot,{id:"C"},displayTime).label,"未登记");
assert.equal(boundEvaluate(snapshot,{id:"A"},displayTime+1001).label,"已过期");
const ended={...snapshot,sessions:snapshot.sessions.map(r=>({...r,status:"terminal"}))};
assert.equal(boundEvaluate(ended,{id:"A"},displayTime).label,"本轮结束");
assert.match(boundEvaluate(ended,{id:"A"},displayTime).full,/0\/4.*本轮结束/);
assert.equal(boundEvaluate(ended,{id:"A"},displayTime).running,false);
const expired=boundEvaluate(ended,{id:'A'},displayTime+1000);
assert.equal(expired.label,'已过期');assert.ok(!expired.running);assert.deepEqual(expired.rows,[]);
assert.match(expired.note,/上次核实/);
assert.equal(mixed.running,true);
const pending={...snapshot,sessions:snapshot.sessions.map(r=>({...r,status:"unknown",source_state:"unknown",wait_clear:false,completed_at:null}))};
assert.equal(boundEvaluate(pending,{id:"A"},displayTime).label,"待核实");
for(const [source_state,label,brief] of [
 ['reported_active','报告进行中','进?'],['reported_waiting','报告等待','等'],['unknown','待核实','?']
]){
 const reported={...pending,sessions:pending.sessions.map(r=>({...r,source_state}))};
 const projection=boundEvaluate(reported,{id:'A'},displayTime);
 assert.equal(projection.label,label);assert.equal(projection.brief,brief);
 assert.equal(projection.running,false);assert.match(projection.full,/运行数待核实/);assert.doesNotMatch(projection.full,/已核实运行下限 0/);
 assert.match(projection.note,/内部 Agent 数量未知/);
 if(source_state==='reported_active')assert.match(projection.full,/等待未核实/);
 assert.equal(boundEvaluate(reported,{id:'A'},displayTime+1001).label,'已过期');
}
const partial={...pending,sessions:pending.sessions.map((r,i)=>({...r,source_state:i===0?'reported_active':'unknown'}))};
assert.equal(boundEvaluate(partial,{id:'A'},displayTime).label,'状态混合');
assert.equal(boundEvaluate(partial,{id:'A'},displayTime).running,false);
assert.equal(boundEvaluate(null,{id:'A'},displayTime).label,'待核实');
assert.match(html,/content:attr\(data-session-brief\)/);
assert.equal(boundEvaluate({...snapshot,sessions:[]},{id:"A"},displayTime).label,"未登记");
console.log("PASS actual inline browser projection 2/4*, 1/1 shared, 0/4 terminal, unknown/stale; no browser launch");

// Actual extracted inline functions; simulates an open reader and session modal
// without changing task/receipt versions, focus, or scrolled reader contents.
const section=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i);return html.slice(i,j)};
const runUI=new Function("assert","sample",`
 let time=sample.as_of,serial=0;
 const Date=class extends globalThis.Date{static now(){return time}};
 const timers=new Map(),setTimeout=(fn,delay)=>{timers.set(++serial,{fn,at:time+delay});return serial},
 clearTimeout=id=>timers.delete(id);
 const task={id:'B'},data={},current='B',revision=sample.revision,ideasBoardRevision=sample.revision,receipt=sample.receipt_revision,receiptRevision=sample.receipt_revision,boardGeneration=sample.generation,constraintsReady=true;
 const attrs=new Map(),num={textContent:''},body={scrollTop:137},focus={value:'the same chip'},
 chip={dataset:{},isConnected:true,title:'',classList:{toggle(){}},querySelector:()=>num,setAttribute:(key,value)=>attrs.set(key,value)};
 const tags={querySelector:()=>chip},taskById=id=>id===task.id?task:null,isMaintenance=()=>false;
 let shows=0,finished=0,renders=0,refreshes=0,clicked=null,closed=0,activeReader;
 const dialog={open:false,close(){this.open=false;closed++}};
 const el=id=>id==='agentDetail'?dialog:null;
 const inspectAgents=(t,v)=>{clicked=v.label;dialog.open=true};
 const show=()=>{shows++},finish=()=>{finished++},render=()=>{renders++},refresh=()=>{refreshes++};
 const document={visibilityState:'visible',activeElement:null};
 ${section("let coordinatorSnapshot=null,coordinatorRun=0,coordinatorExpiry=0;","async function loadCoordinator")}
 ${section("let coordinatorFocus=null;","function inspectAgents")}
 ${section("function updateAgentChip","// Keep the detail button")}
 ${section("activeReader={syncObservation()","dialog.oncancel")}
 ${section("function restoreCoordinatorView()","document.addEventListener('visibilitychange',restoreCoordinatorView)")}
 const first={...sample,sequence:1,expires:time+1000};
 applyCoordinatorSnapshot(first);
 assert.equal(num.textContent,'1/1');
 const oldAction=chip.onclick,oldCallbacks=[...timers.values()].map(t=>t.fn);
 chip.onclick({stopPropagation(){}});assert.equal(clicked,'1/1');assert.equal(dialog.open,true);
 const second={...sample,sequence:2,expires:time+2000,sessions:sample.sessions.map(r=>({...r,status:'terminal'}))};
 applyCoordinatorSnapshot(second);activeReader.sync();
 assert.equal(num.textContent,'本轮结束');assert.equal(dialog.open,false);
 assert.equal(body.scrollTop,137);assert.equal(shows,0);assert.equal(finished,0);assert.equal(focus.value,'the same chip');
 assert.ok(attrs.get('aria-label').includes('0/1'));oldAction({stopPropagation(){}});assert.equal(clicked,'本轮结束');
 for(const cb of oldCallbacks)cb();assert.equal(num.textContent,'本轮结束');
 applyCoordinatorSnapshot(null);assert.equal(num.textContent,'待核实');assert.equal(dialog.open,false);
 oldAction({stopPropagation(){}});assert.equal(clicked,'待核实');
 applyCoordinatorSnapshot({...first,sequence:3});chip.onclick({stopPropagation(){}});
 document.visibilityState='hidden';restoreCoordinatorView();
 assert.equal(num.textContent,'待核实');assert.equal(dialog.open,false);assert.equal(refreshes,0);
 document.visibilityState='visible';restoreCoordinatorView();
 assert.equal(refreshes,1);assert.equal(renders,2);
 applyCoordinatorSnapshot({...first,sequence:4});chip.onclick({stopPropagation(){}});
 time=first.expires+1;
 for(const t of [...timers.values()])if(t.at<=time)t.fn();
 assert.equal(num.textContent,'已过期');assert.equal(dialog.open,false);
 oldAction({stopPropagation(){}});assert.equal(clicked,'已过期');
 assert.equal(shows,0);assert.equal(finished,0);assert.equal(body.scrollTop,137);
 `);
runUI(assert,snapshot);
console.log("PASS actual inline reader/detail sequence update, revocation, stale callback, visibility restore and expiry; unchanged board, no full reader render");

// Card rerender detaches the modal opener. Restore only the equivalent visible
// control in the same task/scope/project/card context and never steal new focus.
const runFocus=new Function("assert",`
 let category='dev',tasks=[{id:'A',scope:'personal',project:'测试'}],controls=[],cards=[],micro=[],focused=[];
 const body={},document={body,activeElement:body,visibilityState:'visible',
  querySelectorAll:s=>s.startsWith('button')?controls:cards};
 const taskById=id=>tasks.find(t=>t.id===id),queueMicrotask=fn=>micro.push(fn);
 const node=(id,scope='personal',project='测试',context='board')=>({
  dataset:{observationTask:id,observationScope:scope,observationProject:project},
  isConnected:true,hidden:false,disabled:false,getClientRects(){return this.isConnected&&!this.hidden?[1]:[]},
  closest(s){return context==='reader'&&s==='#taskReader'||context==='archive'&&s==='.archived-card'?this:null},
  classList:{contains:s=>context==='flow'&&s==='agent-open'},
  focus(opts){focused.push([this,opts]);document.activeElement=this}
 });
 const search=node('search'),el=()=>search;
 const dialog=(opener,ctx='board')=>{const inside={};return {inside,open:true,
  coordinatorOrigin:{opener,id:'A',scope:'personal',project:'测试',category,context:ctx},
  contains:x=>x===inside,close(){this.open=false;if(document.activeElement===inside)document.activeElement=opener}
 }};
 const flush=()=>{for(const fn of micro.splice(0))fn()};
 ${section("let coordinatorFocus=null;","// Observation versions advance separately")}
 const original=node('A'),replacement=node('A'),wrongScope=node('A','work'),wrongProject=node('A','personal','other'),wrongContext=node('A','personal','测试','archive');
 let modal=dialog(original);
 document.activeElement=modal.inside;closeCoordinatorDetail(modal);
 original.isConnected=false;document.activeElement=body;
 controls=[wrongScope,wrongProject,wrongContext,replacement];
 flush();assert.equal(document.activeElement,replacement);assert.deepEqual(focused.at(-1)[1],{preventScroll:true});
 // Expiry without redraw must keep original control.
 modal=dialog(replacement);document.activeElement=modal.inside;closeCoordinatorDetail(modal);flush();
 assert.equal(document.activeElement,replacement);
 // Focus that moved to another control after the close must not be stolen.
 const unrelated=node('filter');modal=dialog(replacement);document.activeElement=modal.inside;
 closeCoordinatorDetail(modal);document.activeElement=unrelated;const count=focused.length;flush();
 assert.equal(document.activeElement,unrelated);assert.equal(focused.length,count);
 // Focus already unrelated before the close schedules no restoration.
 modal=dialog(replacement);document.activeElement=unrelated;closeCoordinatorDetail(modal);flush();
 assert.equal(document.activeElement,unrelated);assert.equal(focused.length,count);
 // Task moved out of this scope, don't choose a same-ID replacement.
 modal=dialog(replacement);document.activeElement=modal.inside;closeCoordinatorDetail(modal);
 replacement.isConnected=false;document.activeElement=body;tasks=[{id:'A',scope:'work',project:'测试'}];controls=[wrongScope];flush();
 assert.equal(document.activeElement,search);assert.deepEqual(focused.at(-1)[1],{preventScroll:true});
 `);
runFocus(assert);
console.log("PASS actual inline card focus restoration, same context, original expiry, changed scope fallback, unrelated focus untouched");

// Dependency-flow renders a task locally in its own group and as projected
// remote references in other groups. Preserve the exact clicked projection.
const runCausalFocus=new Function("assert",`
 let category='overview',controls=[],cards=[],micro=[],focused=[];
 const body={},document={body,activeElement:body,visibilityState:'visible',
  querySelectorAll:s=>s.startsWith('button')?controls:s.includes('.causal-card[data-causal-id]')?cards:[]};
 const taskById=id=>id==='T'?{id,scope:'personal',project:'Own'}:null,queueMicrotask=fn=>micro.push(fn);
 const node=(projection,hidden=false,card=false)=>({
  dataset:card?{causalId:'T',observationProjection:projection}:{observationTask:'T',observationScope:'personal',observationProject:'Own',observationProjection:projection},
  isConnected:true,hidden,disabled:false,getClientRects(){return this.isConnected&&!this.hidden?[1]:[]},
  closest:()=>null,classList:{contains:s=>s==='agent-open'&&!card},
  matches:s=>card&&s==='.flow-task,.causal-card',
  focus(opts){focused.push([this,opts]);document.activeElement=this}
 });
 const search=node('search'),el=()=>search;
 ${section("let coordinatorFocus=null;","// Observation versions advance separately")}
 const root=coordinatorProjection('dependency','Own','personal'),remote=coordinatorProjection('dependency','Other','personal',true,false);
 const remoteOther=coordinatorProjection('dependency','Third','personal',true,false);
 const wrongScope=coordinatorProjection('dependency','Other','work',true,false);
 const wrongMode=coordinatorProjection('status','Other','personal');
 const outside=coordinatorProjection('dependency','Other','personal',true,true);
 const makeDialog=opener=>{const inside={};return {inside,open:true,coordinatorOrigin:{opener,id:'T',scope:'personal',project:'Own',
  category,context:'flow',projection:opener.dataset.observationProjection},contains:x=>x===inside,
  close(){this.open=false;document.activeElement=opener}}};
 const flush=()=>{for(const fn of micro.splice(0))fn()};
 const original=node(remote),local=node(root),correct=node(remote),other=node(remoteOther),scope=node(wrongScope),mode=node(wrongMode),outsideNode=node(outside);
 let dialog=makeDialog(original);document.activeElement=dialog.inside;closeCoordinatorDetail(dialog);
 original.isConnected=false;document.activeElement=body;controls=[local,other,scope,mode,outsideNode,correct];flush();
 assert.equal(document.activeElement,correct);assert.deepEqual(focused.at(-1)[1],{preventScroll:true});
 // Overlay hidden before layout: exact same projected causal card via data-causal-id.
 dialog=makeDialog(correct);document.activeElement=dialog.inside;closeCoordinatorDetail(dialog);
 correct.isConnected=false;document.activeElement=body;
 const hidden=node(remote,true),localCard=node(root,false,true),remoteCard=node(remote,false,true),otherCard=node(remoteOther,false,true);
 controls=[local,other,scope,mode,outsideNode,hidden];cards=[localCard,otherCard,remoteCard];flush();
 assert.equal(document.activeElement,remoteCard);assert.deepEqual(focused.at(-1)[1],{preventScroll:true});
 // No exact visible projection: don't focus another representation.
 dialog=makeDialog(hidden);document.activeElement=dialog.inside;closeCoordinatorDetail(dialog);
 hidden.isConnected=false;document.activeElement=body;cards=[localCard,otherCard];flush();assert.equal(document.activeElement,search);
 `);
runCausalFocus(assert);
assert.match(html,/card\.dataset\.observationProjection=coordinatorProjection\('dependency',group\.project,group\.scope,remote,outside\)/);
assert.match(html,/action\.dataset\.observationProjection=card\.dataset\.observationProjection/);
console.log("PASS actual causal focus uses mode/group/remote/outside projection, exact data-causal-id fallback, no cross-group misfocus");
