// Node 24.4+. Synthetic V5 Worker calls only. No listener, browser, or external services.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker/index.js';

const tmp=mkdtempDisposableSync(join(tmpdir(),'v5-priority-'));
const path=join(tmp.path,'board.sqlite');
let db=new DatabaseSync(path);
for(const file of ['0000_empty_board','0001_task_family','0002_priority']){
 db.exec(readFileSync(new URL('../drizzle/'+file+'.sql',import.meta.url),'utf8'));
}
function adapter(db){return {
 prepare(sql){
  const stmt=db.prepare(sql);
  return {
   bind(...values){
    return {
     first(key){const row=stmt.get(...values);return key?row?.[key]:row},
     all(){return {results:stmt.all(...values)}},
     run(){return {success:true,meta:stmt.run(...values)}}
    };
   },
   all(){return this.bind().all()},
   first(key){return this.bind().first(key)}
  };
 },
 batch(steps){
  db.exec('BEGIN');
  try{const rows=steps.map(s=>s.run());db.exec('COMMIT');return rows}
  catch(e){db.exec('ROLLBACK');throw e}
 }
}}
let DB=adapter(db);
const origin='https://fixture.invalid';
async function request(path,body){
 assert.ok(['/', '/mcp','/api/v2/board'].includes(path));
 const headers={origin,'oai-authenticated-user-id':'fixture','content-type':'application/json'};
 const res=await worker.fetch(new Request(origin+path,{headers,...body&&{method:'POST',body:JSON.stringify(body)}}),{DB});
 assert.equal(res.status,200);
 return path==='/'?res.text():res.json();
}
const read=()=>request('/api/v2/board');
async function commit(base,task,extra={},fails=false){
 const args={operation_id:crypto.randomUUID(),base_revision:base.revision,base_updated_at:base.updated_at,
  create:!base.snapshot.tasks.some(t=>t.id===task.id),task,...extra};
 const {result}=await request('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'commit_development_task',arguments:args}});
 const receipt=JSON.parse(result.content[0].text);
 if(fails){assert.equal(result.isError,true);return receipt.error}
 assert.equal(receipt.persisted,true,JSON.stringify(receipt));
 const next=await read();
 assert.equal(next.revision,receipt.revision);
 return next;
}

// Use the inline functions returned by GET /, routing only priority calls to the fixture.
const v3Check=process.argv.includes('--unbound-check');
const html=await request('/');
assert.ok(!html.includes('<html data-priority'));
const script=html.split('<script>')[1].split('</script>')[0];
new Function(script);
const inline=script.slice(script.indexOf('function priorityQueue('),script.indexOf('function cardFor('));
const ui=new Function('fetch','read','enabled',`
 const isMaintenance=t=>t.project==='设备与维护',currentLane=t=>t.status,recentFirst=list=>list;
 let busy=false,focusBusy=false,category='dev',drag=null,keyboardDrag=null,submitting=new Set(),constraintsReady=true;
 const focusLabels={work:'工作',personal:'个人'},announce=()=>{},cardFor=()=>null;
 const document={documentElement:{hasAttribute:()=>enabled},querySelector:()=>null,elementFromPoint:()=>({closest:()=>({dataset:{id:drop}})})};
 function make(tag,cls){
  const node={append(){},setAttribute(){},setPointerCapture(){}};
  if(tag==='button')(buttons[cls]??=[]).push(node);
  return node;
 }
 let buttons,drop;
 let toast='';
 function showToast(s){toast=s}
 function renderBoard(){}
 async function refresh(){await loadPriority(await read())}
 ${inline}
 function controls(list){
  buttons={};
  const head={append(){}},cards={isConnected:true,before(){},
   children:list.map(()=>({querySelector:selector=>selector==='.task-open'?{before(){}}:null}))};
  priorityControls(head,cards,list);
  return buttons;
 }
 return {priorityQueue,refresh,ordered,controls,toast:()=>toast,dropOn:id=>drop=id,category:value=>category=value};
`)(async(url,options)=>{
 assert.equal(url,'/api/v2/priority');
 return call(options.body?JSON.parse(options.body):undefined);
},read,!v3Check);

let board=await read();
const marker=(stage,text)=>({stage,text,time:new Date().toISOString()});
for(const [id,fields] of [
 ['A',{history:[marker('依赖任务','["RUN"]')]}],['W',{scope:'work'}],
 ['B',{history:[marker('需要你确认','synthetic')]}],['X',{project:'hidden',blocker:'hold'}],
 ['C',{}],['RUN',{status:'working'}],['D',{status:'deployed'}],['R',{status:'review'}],
 ['T',{status:'testing'}],['OPS',{project:'设备与维护'}]
]){
 board=await commit(board,{id,name:id,scope:'personal',project:'sample',device:'fixture',status:'queued',
  model:'',commit:'',summary:'',test:'',next:'',blocker:'',...fields});
}
const task=id=>board.snapshot.tasks.find(t=>t.id===id);
const guard=id=>board.constraints.find(g=>g.task_id===id);
const old=board;
board=await commit(board,{...task('C'),summary:'edited'});
assert.match(await commit(old,task('C'),{},true),/base changed/);
const parent_change={task_id:'C',parent_id:'A',expected_version:guard('C').parent_version};
board=await commit(board,task('C'),{parent_change});
assert.equal(guard('C').parent_id,'A');
assert.match(await commit(board,task('C'),{parent_change:{...parent_change,parent_id:null}},true),/stale parent/);
assert.equal(guard('A').blocked,true);
if(v3Check){
 // Unbound integration check. No owner configuration or synthetic signature.
 const before=db.prepare('SELECT total_changes() n').get().n;
 for(const mode of [undefined,'read-v1','owner-v1']){
  const env={DB,PRIORITY_MODE:mode};
  const headers={'oai-authenticated-user-id':'fixture',origin,'content-type':'application/json'};
  for(const method of ['GET','POST']){
   const r=await worker.fetch(new Request(origin+'/api/v2/priority',{method,headers}),env);
   assert.equal(r.status,403);
  }
  const rpc=async method=>{
   const body=JSON.stringify({jsonrpc:'2.0',id:1,method,params:{name:'read_development_priority',arguments:{scope:'personal'}}});
   return (await (await worker.fetch(new Request(origin+'/mcp',{headers,method:'POST',body}),env)).json()).result;
  };
  assert.ok(!(await rpc('tools/list')).tools.some(t=>t.name==='read_development_priority'));
  assert.equal((await rpc('tools/call')).isError,true);
 }
 await ui.refresh();
 const lane=ui.ordered(board.snapshot.tasks.filter(t=>t.id!=='OPS'),'queued');
 assert.deepEqual(lane.map(t=>t.id),['A','W','B','X','C']);
 assert.deepEqual(ui.controls(lane),{});
 const at='2026-01-01T00:00:00Z';
 const scopes={personal:{revision:1,ids:['X','B','A','C']},work:{revision:0,ids:[]}};
 const queue=ui.priorityQueue(board,scopes);
 assert.deepEqual(queue.historicalRequested('personal'),[]);
 assert.deepEqual(queue.reorder('personal',['B','A','C'],'C','B'),['X','C','B','A']);
 assert.equal(queue.reorder('personal',['W','B'],'B','W'),null);
 const start_requests=['A','B','X','C','RUN','D','T','R','OPS'].map(task_id=>({task_id,requested_at:at}));
 const projected=ui.priorityQueue({...board,start_requests,receipt_revision:start_requests.length},scopes);
 assert.deepEqual(projected.historicalRequested('personal'),['C']);
 assert.equal(projected.skip('X'),'有阻塞');
 assert.equal(projected.skip('B'),'审批待核实');
 assert.equal(projected.skip('A'),'等待前置');
 assert.equal(guard('C').parent_id,'A');
 assert.equal(task('RUN').status,'working');
 assert.deepEqual(await read(),board);
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 for(const table of ['cap_priority','cap_start_requests'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
 db.close();tmp.remove();
 console.log('PASS V5 unbound UI/HTTP/MCP, task CAS, family, gates, scoped projection, no starts or priority writes');
 process.exit(0);
}
const tag=createHash('sha256').update(JSON.stringify(['ideas-owner-v1','fixture'])).digest('hex');
const owner={IDEAS_OWNER_SHA256:tag,PRIORITY_MODE:'owner-v1'};
const headers={origin,'oai-authenticated-user-id':'fixture','content-type':'application/json'};
function call(body,env={},head={}){
 const req=new Request(origin+'/api/v2/priority',{headers:{...headers,...head},
  ...body&&{method:'POST',body:JSON.stringify(body)}});
 return worker.fetch(req,{DB,...owner,...env});
}
async function state(){
 const res=await call();
 assert.equal(res.status,200);
 return res.json();
}
function move(base,visible,from,to,scope='personal'){
 return {scope,visible,from,to,generation:base.generation,base_revision:base.revision,base_updated_at:base.updated_at,
  receipt_revision:base.receipt_revision,order_revision:base.scopes[scope].revision,operation_id:crypto.randomUUID()};
}
const initial=await state(),first=move(initial,['A','B','C'],'C','A');
assert.equal((await (await call(undefined,{PRIORITY_MODE:'read-v1'})).json()).can_write,false);
assert.deepEqual(initial.scopes.personal,{revision:0,ids:['A','B','X','C']});
assert.equal((await call(first,{}, {'oai-authenticated-user-id':''})).status,401);
for(const env of [{PRIORITY_MODE:undefined},{PRIORITY_MODE:'read-v1'},{IDEAS_OWNER_SHA256:undefined},
 {IDEAS_OWNER_SETUP:'fingerprint-v1',IDEAS_OWNER_SHA256:undefined},{IDEAS_OWNER_ID:'fixture'},{IDEAS_OWNER_SHA256:'0'.repeat(64)}]){
 assert.equal((await call(first,env)).status,403);
}
for(const head of [{origin:''},{origin:'https://foreign.invalid'},{'sec-fetch-site':'cross-site'},
 {'oai-authenticated-user-id':'other'},{'oai-authenticated-user-id':'fixture,other'}]){
 assert.equal((await call(first,{},head)).status,403);
}
assert.equal((await call(first,{},{'content-type':'text/plain'})).status,415);
assert.equal((await call(undefined,{IDEAS_OWNER_SETUP:'fingerprint-v1'})).status,200);
assert.equal((await call(undefined,{}, {origin:'https://foreign.invalid'})).status,403);
for(const patch of [{scope:'work'},{visible:['A','W','C']},{visible:['B','A','C']},{visible:['C','C','A']},
 {visible:['A','RUN','C']},{visible:['A','OPS','C']},{generation:'old'},{receipt_revision:1},{base_revision:old.revision},
 {can_write:true},{actor:'fixture'},{operation_id:'invalid'}]){
 assert.equal((await call({...first,...patch})).status,409,JSON.stringify(patch));
}
assert.deepEqual(await state(),initial);
const other=new DatabaseSync(path),second={DB:adapter(other)};
const race=await Promise.all([call(first),call({...first,operation_id:crypto.randomUUID()},second)]);
assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
const receipt=await race.find(r=>r.ok).json();
const won={...first,operation_id:receipt.operation_id};
assert.deepEqual(await (await call(won,second)).json(),receipt);
assert.equal((await call({...won,to:'B'})).status,409);
assert.equal((await call(won,{PRIORITY_MODE:undefined})).status,403);
const saved=await state();
assert.deepEqual(saved.scopes.personal,{revision:1,ids:['C','A','X','B']});
assert.deepEqual(saved.scopes.work,initial.scopes.work);
assert.deepEqual(await read(),board);
other.close();db.close();
db=new DatabaseSync(path);DB=adapter(db);
assert.deepEqual(await state(),saved);
assert.deepEqual(await (await call(won)).json(),receipt);

// Exercise served UI events through the actual Worker endpoint. No start request is allowed.
const ids=rows=>rows.map(t=>t.id);
const queued=board.snapshot.tasks.filter(t=>t.status==='queued'&&t.id!=='OPS');
const visible=queued.filter(t=>t.id!=='X');
const show=()=>ui.ordered(visible,'queued');
const tools=cls=>ui.controls(show())['order-'+cls];
await ui.refresh();
assert.deepEqual(ids(show()),['C','W','A','B']);
tools('toggle')[0].onclick();
assert.equal(tools('up')[0].disabled,true);
assert.equal(tools('down')[1].disabled,true);
await tools('up')[3].onclick();
assert.match(ui.toast(),/已保存/);
assert.deepEqual(ids(show()),['C','W','B','A']);
await tools('handle')[2].onkeydown({key:'ArrowUp',altKey:true,preventDefault(){}});
assert.deepEqual(ids(ui.ordered(queued,'queued')),['B','W','C','X','A']);
assert.deepEqual(ids(ui.ordered(board.snapshot.tasks,'working')),['RUN']);
ui.category('maintenance');
assert.deepEqual(ui.controls([task('OPS')]),{});
ui.category('dev');
for(const dest of ['W','RUN','A']){
 const h=tools('handle')[0];
 h.onpointerdown({button:0,isPrimary:true,pointerId:1,stopPropagation(){}});
 ui.dropOn(dest);await h.onpointerup({pointerId:1});
 assert.deepEqual(ids(show()),dest==='A'?['C','W','A','B']:['B','W','C','A']);
}
for(const cancel of ['onpointercancel','onlostpointercapture','escape']){
 const h=tools('handle')[0];
 h.onpointerdown({button:0,isPrimary:true,pointerId:1,stopPropagation(){}});
 ui.dropOn('B');
 if(cancel==='escape')h.onkeydown({key:'Escape'});else h[cancel]();
 await h.onpointerup({pointerId:1});
}
assert.equal((await state()).scopes.personal.revision,4);
const external=move(await state(),['C','A','B'],'A','C');
assert.equal((await call(external)).status,200);
await tools('up')[3].onclick();
assert.match(ui.toast(),/冲突/);
assert.deepEqual(ids(show()),['A','W','C','B']);
tools('toggle')[0].onclick();
assert.deepEqual(ids(show()),['A','W','C','B']);
assert.equal((await state()).scopes.personal.revision,5);
assert.deepEqual(await read(),board);
assert.equal(db.prepare('SELECT count(*) n FROM cap_start_requests').get().n,0);
console.log('PASS owner gate, CAS, concurrency, replay, reopen, hidden slots, UI readback/conflict');

async function schedule(scope,env={}){
 const params={name:'read_development_priority',arguments:{scope}};
 const req=new Request(origin+'/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params})});
 const {result}=await (await worker.fetch(req,{DB,...owner,PRIORITY_MODE:'read-v1',...env})).json();
 return JSON.parse(result.content[0].text);
}
assert.ok((await schedule('personal',{IDEAS_OWNER_SHA256:undefined})).error);
assert.ok((await schedule('all')).error);
const before=db.prepare('SELECT total_changes() n').get().n;
const result=await schedule('personal');
assert.deepEqual(result.historical_requested_ids,[]);
assert.deepEqual(result.actionable_ids,[]);
assert.equal(result.execution_authority,'unverified');
assert.equal(result.preference_only,true);
assert.deepEqual(result.ordered_ids,(await state()).scopes.personal.ids);
assert.equal(result.order_revision,5);
assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
const snapshot=await state();
assert.equal(ui.priorityQueue(board,snapshot.scopes).historicalRequested('personal').length,0);
// Read-only projection of pre-existing synthetic receipts. No request insert or start API call.
const at=new Date().toISOString();
function projection(input,orders=snapshot.scopes,requested=['A','B','X','C','W','RUN','D','R','T','OPS']){
 const start_requests=requested.map(task_id=>({task_id,requested_at:at}));
 return ui.priorityQueue({...input,receipt_revision:requested.length,start_requests},orders);
}
const pending=board;
assert.deepEqual(projection(board).historicalRequested('personal'),['C']);
assert.deepEqual(projection(board).historicalRequested('work'),['W']);
for(const [stage,stateName] of [['授权已核实','verified'],['授权不再需要','not_required']]){
 if(stateName==='not_required'){
  board=await commit(board,task('B'),{change:{task_id:'B',expected_version:guard('B').version,approval:marker('需要你确认','again')}});
 }
 const g=guard('B');
 board=await commit(board,task('B'),{change:{task_id:'B',expected_version:g.version,
  request_id:g.approval.request_id,approval:marker(stage,'fixture '+stateName),evidence_id:stateName}});
 assert.equal(guard('B').approval.state,stateName);
 const q=projection(board);
 assert.deepEqual(q.historicalRequested('personal'),['C','B']);
 assert.deepEqual(projection(board,snapshot.scopes,['B']).historicalRequested('personal'),['B']);
 for(const patch of [{approval:{state:'unknown'}},{approval_review:true},{dependency_review:true},{cycle:true},{invalid:true}]){
  const copy=structuredClone(board);
  Object.assign(copy.constraints.find(g=>g.task_id==='C'),patch);
  assert.deepEqual(projection(copy).historicalRequested('personal'),['B']);
 }
}
assert.equal((await call(move(snapshot,['A','C','B'],'B','C'))).status,409);
assert.equal((await call(move(await state(),['A','C','B'],'B','C'))).status,200);
const latest=await state();
assert.deepEqual(projection(board,latest.scopes).historicalRequested('personal'),['B','C']);
assert.equal(projection({...board,total_tasks:99}),null);
assert.equal(projection({...board,constraints_persisted:false}),null);
assert.equal(guard('C').parent_id,'A');
assert.equal(task('RUN').status,'working');
assert.deepEqual(await read(),board);
// Fail the final batch step. Neither the order nor its operation receipt may survive.
board=await commit(board,{...task('W'),id:'W2',name:'W2'});
const workBase=await state(),workMove=move(workBase,['W','W2'],'W2','W','work');
const abort={...DB,batch:steps=>DB.batch([...steps,DB.prepare('INSERT INTO cap_check VALUES(0)').bind()])};
assert.equal((await call(workMove,{DB:abort})).status,409);
assert.deepEqual(await state(),workBase);
assert.equal(db.prepare('SELECT count(*) n FROM cap_ops_v2 WHERE op=?').get(workMove.operation_id).n,0);
const peer=new DatabaseSync(path);
const replies=await Promise.all([call(workMove),call(workMove,{DB:adapter(peer)})]);
assert.ok(replies.every(r=>r.ok));
assert.deepEqual(await replies[0].json(),await replies[1].json());
peer.close();
const final=await state();
assert.deepEqual(final.scopes.work,{revision:1,ids:['W2','W']});
assert.deepEqual(final.scopes.personal,latest.scopes.personal);
assert.deepEqual(await read(),board);
assert.equal(db.prepare('SELECT count(*) n FROM cap_start_requests').get().n,0);
// Seed historical receipt rows in the disposable fixture only, as would exist from
// earlier queue cycles. The code under test never creates a start request.
const stamp='2026-01-01T00:00:00Z';
for(const id of ['A','B','X','C','W','RUN','OPS'])db.prepare('INSERT INTO cap_start_requests_v2(task_id,requested_at) VALUES(?,?)').run(id,stamp);
const clock=db.prepare('SELECT rev FROM cap_receipt_clock').get().rev;
assert.equal(clock,7);
const beforeHistory=db.prepare('SELECT total_changes() n').get().n;
const historical=await schedule('personal');
assert.deepEqual(historical.historical_requested_ids,['B','C']);
assert.deepEqual(historical.actionable_ids,[]);
assert.equal(historical.execution_authority,'unverified');
assert.deepEqual((await schedule('work')).actionable_ids,[]);
assert.equal(db.prepare('SELECT total_changes() n').get().n,beforeHistory);
assert.equal((await call(move(final,['A','B','C'],'C','B'))).status,409);
const now=await state();
const currentMove=move(now,now.scopes.personal.ids,'C','B');
assert.equal((await call(currentMove)).status,200);
assert.equal(db.prepare('SELECT count(*) n FROM cap_start_requests').get().n,7);
assert.deepEqual((await schedule('personal')).actionable_ids,[]);
db.close();tmp.remove();
console.log('PASS historical persisted receipts are never actionable; no start endpoint calls or new receipts from priority');
console.log('PASS task CAS, family, approvals, request-only ranking, rollback, concurrent replay, independent scopes, zero starts');
