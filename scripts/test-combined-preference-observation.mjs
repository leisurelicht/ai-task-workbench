// Isolated V5 migration preservation and cross-feature integration checks, no network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
const sql=new DatabaseSync(':memory:');
const migration=f=>sql.exec(readFileSync(new URL('../drizzle/'+f+'.sql',import.meta.url),'utf8'));
for(const f of ['0000_empty_board','0001_task_family'])migration(f);
const DB={prepare(q){const s=sql.prepare(q);return {bind(...a){return {first(k){const r=s.get(...a);return (k?r?.[k]:r)??null},all(){return {results:s.all(...a)}},run(){return {success:true,meta:s.run(...a)}}}},first(k){return this.bind().first(k)},all(){return this.bind().all()}}},batch(steps){sql.exec('BEGIN');try{const r=steps.map(s=>s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
const origin='https://combined-fixture.invalid',principal='combined-fixture-owner';
const env={DB,IDEAS_OWNER_SHA256:createHash('sha256').update(JSON.stringify(['ideas-owner-v1',principal])).digest('hex')};
const p={PRIORITY_MODE:'owner-v1'},o={COORDINATOR_OBSERVATION_EPOCH:'synthetic_combined_01'},both={...p,...o};
const identity={'oai-authenticated-user-id':principal,origin,'content-type':'application/json'};
async function req(path,body,flags={},headers={}){return worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...identity,...headers},body:body===undefined?undefined:JSON.stringify(body)}),{...env,...flags})}
async function rpc(method,params,flags={},headers={}){return (await (await req('/mcp',{jsonrpc:'2.0',id:1,method,params},flags,headers)).json()).result}
const call=(name,args={},flags={},headers={})=>rpc('tools/call',{name,arguments:args},flags,headers);
const value=r=>JSON.parse(r.content[0].text);
const read=async()=> (await (await req('/api/v2/board')).json());
const list=async(flags,headers)=> (await rpc('tools/list',{},flags,headers)).tools.map(t=>t.name);
const marker=(stage,text)=>({stage,text,time:new Date().toISOString()});
let board=await read();
for(const [id,scope,project,history] of [['A','personal','fixture',['需要你确认']],['B','personal','fixture',[]],['C','work','workfixture',[]]]){
 const task={id,name:id,scope,project,status:'queued',model:'',commit:'',summary:'fixture',test:'',blocker:'',next:'',device:'fixture',history:history.map(s=>marker(s,'fixture approval'))};
 const r=await call('commit_development_task',{operation_id:crypto.randomUUID(),base_revision:board.revision,base_updated_at:board.updated_at,create:true,task,events:[{time:new Date().toISOString(),text:'fixture journal',scope,project}]});
 assert.equal(value(r).persisted,true);board=await read();
}
// A V5-era receipt is intentionally bare legacy evidence, never actionable.
sql.prepare('INSERT INTO cap_start_requests_v2(task_id,requested_at) VALUES(?,?)').run('B','2026-01-01T00:00:00Z');
board=await read();
const tables=sql.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name);
const readTable=t=>sql.prepare('SELECT * FROM "'+t+'" ORDER BY rowid').all();
const snapshot=()=>Object.fromEntries(tables.map(t=>[t,readTable(t)]));
const before=snapshot();
assert.ok(before.cap_tasks.length>=3&&before.cap_log.length>0&&before.cap_start_requests_v2.length===1);
assert.equal(board.constraints.find(g=>g.task_id==='A').approval.state,'pending');
migration('0002_priority');assert.deepEqual(snapshot(),before);
migration('0003_coordinator_observation');assert.deepEqual(snapshot(),before);
assert.deepEqual(await read(),board);
assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
const known=['read_development_priority','read_coordinator_sessions','record_coordinator_sessions'];
for(const [flags,wanted] of [[{},[]],[p,[known[0]]],[o,known.slice(1)],[both,known],[{PRIORITY_MODE:'nonsense',COORDINATOR_OBSERVATION_EPOCH:'short'},[]]]){
 const names=await list(flags);
 assert.deepEqual(names.filter(n=>known.includes(n)),wanted.includes(known[0])?known:known.slice(1));
 const html=await (await req('/',undefined,flags)).text();
 assert.equal(html.includes('<html data-priority'),wanted.includes(known[0]));
 assert.equal((await req('/api/v2/priority',undefined,flags)).status,wanted.includes(known[0])?200:403);
 assert.equal((await req('/api/v2/coordinator-observation',undefined,flags)).status,wanted.includes(known[1])?200:404);
 assert.equal(!!(await call(known[0],{scope:'personal'},flags)).isError,!wanted.includes(known[0]));
 assert.equal(!!(await call(known[1],{},flags)).isError,!wanted.includes(known[1]));
}
for(const headers of [{'oai-authenticated-user-id':'other-fixture'},{origin:'https://different.invalid'},{'sec-fetch-site':'cross-site'}]){
 assert.deepEqual((await list(both,headers)).filter(n=>known.includes(n)),known.slice(1));
 assert.equal((await req('/api/v2/priority',undefined,both,headers)).status,403);
 assert.equal((await req('/api/v2/coordinator-observation',undefined,both,headers)).status,404);
 assert.equal((await call(known[0],{scope:'personal'},both,headers)).isError,true);
 assert.equal((await call(known[2],{},both,headers)).isError,true);
}
assert.equal(sql.prepare('SELECT count(*) n FROM cap_priority').get().n,0);
assert.equal(sql.prepare('SELECT count(*) n FROM coordinator_session_snapshot').get().n,0);
const rank=async(flags=both)=> (await (await req('/api/v2/priority',undefined,flags)).json());
const obs=async(flags=both)=>value(await call(known[1],{},flags));
let r=await rank(),s=await obs();
const move=(x,from,to)=>({generation:x.generation,base_revision:x.revision,base_updated_at:x.updated_at,receipt_revision:x.receipt_revision,scope:'personal',order_revision:x.scopes.personal.revision,operation_id:crypto.randomUUID(),visible:x.scopes.personal.ids,from,to});
const sample=(x,status='running')=>({generation:x.generation,revision:x.revision,updated_at:x.updated_at,receipt_revision:x.receipt_revision,expected_epoch:x.epoch_id,expected_sequence:x.sequence,sessions:[{host:'local',environment:'fixture-pc',thread_id:'fixture-thread',turn_id:'fixture-turn',task_ids:['B'],status,source_state:status==='terminal'?'reported_terminal':'reported_active',wait_clear:status==='running',completed_at:status==='terminal'?Math.floor(Date.now()/1000):null,sampled_at:Date.now()}]});
assert.equal((await req('/api/v2/priority',move(r,'B','A'),o)).status,403);
assert.equal((await call(known[2],sample(s),p)).isError,true);
assert.deepEqual(snapshot(),before);
const oldRank=await rank(),oldObs=await obs();
const [m,n]=await Promise.all([req('/api/v2/priority',move(oldRank,'B','A'),both),call(known[2],sample(oldObs),both)]);
assert.equal(m.status,200);assert.equal(n.isError,undefined);
r=await rank();s=await obs();assert.deepEqual(r.scopes.personal,{revision:1,ids:['B','A']});assert.equal(s.sequence,1);assert.equal(s.sessions[0].status,'running');
const s1=structuredClone(s),r1=structuredClone(r);
assert.equal((await call(known[2],sample(s,'terminal'),both)).isError,undefined);
assert.deepEqual(await rank(),r1);
assert.equal((await req('/api/v2/priority',move(r,'A','B'),both)).status,200);
s=await obs();assert.equal(s.sequence,2);assert.equal(s.sessions[0].status,'terminal');assert.equal(s.expires_at>=s1.as_of,true);
const projection=value(await call(known[0],{scope:'personal'},both));
assert.deepEqual(projection.ordered_ids,['A','B']);assert.deepEqual(projection.historical_requested_ids,['B']);assert.deepEqual(projection.actionable_ids,[]);assert.equal(projection.execution_authority,'unverified');
const after=snapshot();for(const t of tables.filter(t=>!['cap_ops_v2','cap_check'].includes(t)))assert.deepEqual(after[t],before[t],t);
assert.equal(after.cap_ops_v2.length,before.cap_ops_v2.length+2);assert.deepEqual(after.cap_ops_v2.filter(row=>before.cap_ops_v2.some(b=>b.op===row.op)),before.cap_ops_v2);
assert.deepEqual(await read(),board);assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
// The locator is stable across preference/observation writes and an entry-only repair.
// Only the latter advances the board base. Older session samples must then disappear.
const tools=(await rpc('tools/list',{},both)).tools;
assert.equal(new Set(tools.map(t=>t.name)).size,tools.length);
assert.match(tools.find(t=>t.name==='read_development_page').description,/locator only/);
const pending=board.constraints.find(g=>g.task_id==='A');
assert.match(pending.approval_code,/^APR-[0-9A-F]{24}$/);
assert.equal(pending.approval.entry,null);
const entry={stage:'授权入口',time:pending.approval.request.time,
 text:'https://chatgpt.com/dots?id='+'a'.repeat(64)+'%7E'+'b'.repeat(32)+'&message_id=Sentinel_'+'c'.repeat(32)};
const repair={operation_id:crypto.randomUUID(),base_revision:board.revision,base_updated_at:board.updated_at,
 create:false,task:board.snapshot.tasks.find(t=>t.id==='A'),change:{task_id:'A',expected_version:pending.version,
 request_id:pending.approval.request_id,entry}};
const orderBefore=await rank(),sampleBefore=await obs();
const storedObservation=readTable('coordinator_session_snapshot');
// Public package intentionally excludes nonpublic historical Worker objects.
const repaired=value(await call('commit_development_task',repair,both));
assert.equal(repaired.persisted,true);
assert.deepEqual(value(await call('commit_development_task',repair,both)),repaired);
const next=value(await call('read_development_page',{},both));
assert.notEqual(next.revision,board.revision);
assert.deepEqual(next.snapshot.tasks,board.snapshot.tasks);
assert.equal(next.receipt_revision,board.receipt_revision);
assert.deepEqual(next.start_requests,board.start_requests);
const current=next.constraints.find(g=>g.task_id==='A');
assert.equal(current.approval_code,pending.approval_code);
assert.notEqual(current.version,pending.version);
assert.deepEqual(current.approval,{...pending.approval,entry});
assert.equal(current.blocked,true);
for(const key of ['parent_id','parent_version','dependencies','dependency_review','approval_review'])
 assert.deepEqual(current[key],pending[key]);
assert.deepEqual(readTable('cap_proof'),before.cap_proof);
assert.deepEqual((await rank()).scopes,orderBefore.scopes);
assert.equal((await req('/api/v2/priority',move(orderBefore,'A','B'),both)).status,409);
assert.equal((await call(known[2],sample(sampleBefore),both)).isError,true);
const stale=await obs();
assert.equal(stale.sequence,sampleBefore.sequence);
assert.equal(stale.expires_at,null);
assert.deepEqual(stale.sessions,[]);
assert.deepEqual(readTable('coordinator_session_snapshot'),storedObservation);
const pref=value(await call(known[0],{scope:'personal'},both));
assert.equal(pref.preference_only,true);
assert.deepEqual(pref.actionable_ids,[]);
assert.equal(pref.execution_authority,'unverified');
assert.deepEqual(pref.historical_requested_ids,['B']);
assert.equal((await call('record_coordinator_sessions',{...sample(stale),approval_code:current.approval_code},both)).isError,true);
assert.deepEqual((await read()).constraints,next.constraints);

// Exercise the merged page's fallback logic without opening a browser or leaving the fixture.
const page=(await (await req('/',undefined,both)).text()).split('<script>')[1].split('</script>')[0];
new Function(page);
const approval=page.slice(page.indexOf('function validLink('),page.indexOf('function directDependencies('));
const navigation=page.slice(page.indexOf('async function openApproval('),page.indexOf('function renderApprovalZone('));
const copies=[],opens=[];
const handlers=new Function('navigator','window','location','syncCopyApproval','done','announce',
 approval+navigation+';return {pendingApproval,openApproval}')(
 {clipboard:{writeText:async text=>copies.push(text)}},{open:(...params)=>{opens.push(params);return null}},
 {assign:()=>{throw Error('unavailable')}},()=>false,()=>false,()=>{});
for(const url of [entry.text,'codex://threads/12345678-1111-4000-8000-111111111111?hostId=local']){
 const guard=structuredClone(current);
 guard.approval.entry.text=url;
 const data=handlers.pendingApproval({...repair.task,_guard:guard});
 assert.equal(data.code,pending.approval_code);assert.equal(data.link,url);
 const link={getAttribute:()=>url,dataset:{},target:url===entry.text?'_blank':'',isConnected:true,removeAttribute(){}};
 const help={hidden:true};
 let prevented=false;
 await handlers.openApproval({preventDefault(){prevented=true}},data,link,{},help);
 assert.ok(prevented);assert.equal(help.hidden,false);
 assert.equal(link.dataset.continueWithoutCopy,'1');
 assert.equal(copies.at(-1),pending.approval.request.text);
}
assert.deepEqual(opens,[[entry.text,'_blank','noopener,noreferrer']]);
console.log('PASS merged page script, simulated blocked ChatGPT tab and unavailable Codex handler');
console.log('PASS combined APR repair keeps pending, rules, order and receipts; old samples expire and stale writes fail');
sql.close();console.log('PASS combined migrations retain all preexisting tasks/logs/receipts/approval/operations; separate enable gates and writes; no execution authority');
