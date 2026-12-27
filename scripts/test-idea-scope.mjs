// Synthetic legacy-schema fixture and in-memory D1 shim, no network or private Git history.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import candidate from '../worker/index.js';
let worker=candidate;
const sql=new DatabaseSync(':memory:');
const migration=f=>sql.exec(readFileSync(new URL('../drizzle/'+f+'.sql',import.meta.url),'utf8'));
for(const f of ['0000_empty_board','0001_task_family'])migration(f);
const DB={prepare(q){const s=sql.prepare(q);return {bind(...a){return {first(k){const r=s.get(...a);return (k?r?.[k]:r)??null},all(){return {results:s.all(...a)}},run(){return {success:true,meta:s.run(...a)}}}},first(k){return this.bind().first(k)},all(){return this.bind().all()}}},batch(steps){sql.exec('BEGIN');try{const r=steps.map(s=>s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
const origin='https://combined-fixture.invalid',principal='combined-fixture-owner';
const env={DB,IDEAS_OWNER_SHA256:createHash('sha256').update(JSON.stringify(['ideas-owner-v1',principal])).digest('hex')};

const identity={'oai-authenticated-user-id':principal,origin,'content-type':'application/json'};
async function req(path,body,flags={},headers={}){return worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...identity,...headers},body:body===undefined?undefined:JSON.stringify(body)}),{...env,...flags})}
async function rpc(method,params,flags={},headers={}){return (await (await req('/mcp',{jsonrpc:'2.0',id:1,method,params},flags,headers)).json()).result}
const call=(name,args={},flags={},headers={})=>rpc('tools/call',{name,arguments:args},flags,headers);
const value=r=>JSON.parse(r.content[0].text);
const read=async()=> (await (await req('/api/v2/board')).json());
const list=async(flags,headers)=> (await rpc('tools/list',{},flags,headers)).tools.map(t=>t.name);
const marker=(stage,text)=>({stage,text,time:new Date().toISOString()});
let board=await read();
for(const [id,scope,project,history] of [['A','personal','fixture',['需要你确认']],['B','personal','fixture',[]],['C','work','workfixture',[]],['legacy-accepted-task','work','同名项目',[]]]){
 const task={id,name:id,scope,project,status:'queued',model:'',commit:'',summary:'fixture',test:'',blocker:'',next:'',device:'fixture',history:history.map(s=>marker(s,'fixture approval'))};
 const r=await call('commit_development_task',{operation_id:crypto.randomUUID(),base_revision:board.revision,base_updated_at:board.updated_at,create:true,task,events:[{time:new Date().toISOString(),text:'fixture journal',scope,project}]});
 assert.equal(value(r).persisted,true);board=await read();
}
// A V5-era receipt is intentionally bare legacy evidence, never actionable.
sql.prepare('INSERT INTO cap_start_requests_v2(task_id,requested_at) VALUES(?,?)').run('B','2026-01-01T00:00:00Z');
board=await read();
migration('0002_priority');migration('0003_coordinator_observation');
const url='/api/v2/ideas',op=()=>crypto.randomUUID();
const create=(title,scope)=>({action:'create',operation_id:op(),title,scope,project:'同名项目',agent:'fixture',priority:'P1',value:'价值',risk:'风险',status:'discussion'});
const post=async (a,status=200)=>{
 const r=await req(url,a),data=await r.json();
 assert.equal(r.status,status,JSON.stringify(data));return data.idea
};
const ideas=async()=> (await (await req(url)).json()).ideas;
const review=(r,status)=>({action:'review',operation_id:op(),reason:'已核对',status,id:r.id,revision:r.revision});
const accept=(r,scope)=>({action:'accept',operation_id:op(),reason:'仅排期',id:r.id,revision:r.revision,
 base_revision:board.revision,base_updated_at:board.updated_at,confirmed:true,
 task:{name:r.title,scope,project:r.project,summary:'fixture',test:'fixture',dependencies:[]}});
// Seed only invented records in the actual pre-scope schema. A legacy operation
// receipt has no scope field; the current Worker must replay exactly that result.
// We do not import a private historical Worker or assert that this seed was made by it.
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const legacyKey=(p,t)=>JSON.stringify([p,t].map(v=>v.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'')));
const oldWrite=create('旧讨论');
const legacyStamp='2026-01-02T00:00:00.000Z';
const legacySeed=(title,status,operation_id,reason='',task_id=null)=>{
 const row={id:'synthetic-legacy-'+status,title,project:'同名项目',agent:'fixture',value:'价值',risk:'风险',priority:'P1',status,reason,revision:1,task_id,updated_at:legacyStamp,last_operation_id:operation_id,evidence:''};
 sql.prepare('INSERT INTO cap_ideas_v2 (id,dedup,title,project,agent,value,risk,priority,status,reason,revision,task_id,updated_at,last_operation_id,evidence) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(row.id,legacyKey(row.project,row.title),row.title,row.project,row.agent,row.value,row.risk,row.priority,row.status,row.reason,row.revision,row.task_id,row.updated_at,row.last_operation_id,row.evidence);
 return row;
};
const old=legacySeed('旧讨论','discussion',oldWrite.operation_id);
const legacyDraft=legacySeed('旧草稿','draft',op());
legacySeed('旧回顾','declined',op(),'已核对');
legacySeed('旧采纳','accepted',op(),'仅排期','legacy-accepted-task');
board=await read();
const legacyDigest=createHash('sha256').update(canonical([principal,'idea',oldWrite])).digest('hex');
sql.prepare('INSERT INTO cap_ops_v2 (op,digest,rev,receipt) VALUES (?,?,?,?)').run(oldWrite.operation_id,legacyDigest,board.revision,canonical({idea:old}));
const tables=sql.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name);
const rows=t=>sql.prepare('SELECT * FROM "'+t+'" ORDER BY rowid').all();
const snapshot=()=>Object.fromEntries(tables.map(t=>[t,rows(t)]));
const before=snapshot();
migration('0004_idea_scope');worker=candidate;
const after=snapshot();
for(const item of after.cap_ideas_v2){assert.equal(item.scope,null);delete item.scope}
assert.deepEqual(after,before);
assert.deepEqual(await read(),board);
assert.deepEqual(await post(oldWrite),old);
const legacy=await ideas();
assert.equal(legacy.length,4);assert.ok(legacy.every(r=>r.scope===null));
assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
console.log('PASS V7 migration, all',tables.length,'tables, four legacy statuses unknown, old receipt replay');
const deny={'oai-authenticated-user-id':'fixture-other'};
for(const payload of [undefined,create('拒绝','work')])assert.equal((await req(url,payload,{},deny)).status,403);
for(const scope of [undefined,null,'unknown','all',' work ',['work']])await post(create('拒绝',scope),400);
await post({...create('拒绝','work'),project:''},400);
await post(create('旧回顾','work'),409);
const work=create('相同','work'),personal=create('相同','personal');
const [w,p]=await Promise.all([post(work),post(personal)]);
assert.notEqual(w.id,p.id);assert.equal(w.scope,'work');assert.equal(p.scope,'personal');
assert.deepEqual(await post(work),w);
await post({...work,scope:'personal'},409);
await post(create(' 相同 ','work'),409);
const race=await Promise.all([1,2].map(()=>req(url,create('并发','work'))));
assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
const draft=await post({...create('草稿','work'),status:'draft'});
const edit=scope=>({...create('修订',scope),action:'edit',id:draft.id,revision:draft.revision});
const edits=await Promise.all([req(url,edit('personal')),req(url,edit('work')),ideas()]);
assert.deepEqual(edits.slice(0,2).map(r=>r.status).sort(),[200,409]);
assert.equal(edits[2].filter(r=>r.id===draft.id).length,1);
assert.equal((await ideas()).find(r=>r.id===draft.id).revision,2);
await post({...edit(undefined),id:legacyDraft.id},400);
const record='record_development_idea',finding={id:'review-scope',title:'建议',project:'同名项目',scope:'personal',priority:'P1',source:'fixture',value:'value',evidence:'test'};
assert.equal((await call(record,finding,{},deny)).isError,true);
assert.equal((await call(record,{...finding,scope:undefined})).isError,true);
assert.deepEqual(value(await call(record,{...finding,title:'旧草稿'})),{error:'duplicate'});
assert.equal(value(await call(record,finding)).created,true);
assert.equal(value(await call(record,finding)).created,false);
assert.equal(value(await call(record,{...finding,scope:'work'})).error,'id_conflict');
const lookup=async id=>value(await call('list_development_ideas',{id})).ideas;
assert.equal((await lookup(finding.id))[0].scope,'personal');
assert.deepEqual(await lookup(legacyDraft.id),[]);
assert.equal((await lookup(old.id))[0].scope,null);
const evaluated=await post(review(w,'evaluation'));
assert.equal(evaluated.scope,'work');
await post(accept(w,'work'),409);
await post(accept(evaluated,'personal'),400);
const a=accept(evaluated,'work');
await post({...a,confirmed:false},400);
await post({...a,task:{...a.task,project:'别的项目'}},400);
assert.deepEqual(await read(),board);
const attempts=[a,{...a,operation_id:op()}];
const results=await Promise.all(attempts.map(payload=>req(url,payload)));
assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
const winner=results.findIndex(r=>r.status===200);
const accepted=(await results[winner].json()).idea;
assert.deepEqual(await post(attempts[winner]),accepted);
assert.equal(accepted.scope,'work');
const latest=await read();
assert.equal(latest.total_tasks,board.total_tasks+1);
assert.equal(latest.snapshot.tasks.find(t=>t.id===accepted.task_id).status,'queued');
assert.deepEqual(rows('cap_start_requests_v2'),before.cap_start_requests_v2);
assert.deepEqual((await ideas()).filter(i=>legacy.some(r=>r.id===i.id)),legacy);
assert.deepEqual((await read()).constraints.find(g=>g.task_id==='A').approval,board.constraints.find(g=>g.task_id==='A').approval);
assert.deepEqual(await post(work),w); // replay original receipt after acceptance
assert.equal((await ideas()).find(r=>r.id===w.id).status,'accepted');
console.log('PASS web + MCP, owner, explicit scope, same names, retries, concurrent insert/edit/read/accept, confirmed queued only');
// Execute the served dialog closure with a tiny DOM. Exercise the real fetch handler.
const html=await (await req('/')).text();
const script=html.split('<script>')[1].split('</script>')[0];
new Function(script);
const begin=script.indexOf(";(()=>{\n const dlg=el('ideasDialog')");
assert.ok(begin>=0);
class Node {
 children=[];handlers={};classList={toggle(){}};
 constructor(tag,cls,text){this.tag=tag;this.className=cls;this.textContent=text;this.value=''}
 addEventListener(type,fn){this.handlers[type]=fn}
 fire(type){this.handlers[type]({stopPropagation(){}})}
 insertBefore(b,q){this.children.splice(this.children.indexOf(q),0,b)}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
 add(o){this.append(o)}
 contains(b){return this===b||this.children.some(c=>c.contains?.(b))}
 get childElementCount(){return this.children.length}
 setAttribute(k,v){this[k]=v}
 focus(){}
 showModal(){this.open=true}
 close(){this.open=false;this.fire('close')}
}
class Option extends Node{constructor(text,value){super('option','',text);this.value=value}}
const dom={},el=k=>dom[k]??=new Node(k);
const tabs=el('ideasTabs'),body=el('ideasBody'),scope=el('ideasScope'),project=el('ideasProject'),search=el('ideasQuery');
tabs.append(el('ideasTools'));
el('ideasDialog').append(tabs,body);
const setFocus=new Function('el','make','Option','fetch','syncViewButtons',`
 let focus='all';const focusLabels={personal:'个人',work:'工作',all:'全部'};
 ${script.slice(begin)}
 return v=>{focus=v}
`)(el,(...args)=>new Node(...args),Option,path=>req(path),()=>{});
const open=async f=>{
 if(el('ideasDialog').open)el('ideasClose').fire('click');
 setFocus(f);el('ideasOpen').fire('click');for(let n=0;n<50&&tabs.inert;n++)await new Promise(resolve=>setTimeout(resolve,2));
 assert.equal(scope.value,f);assert.equal(project.value,'');assert.equal(search.value,'');
 assert.equal(tabs.hidden,false);
};
const change=(node,value)=>{node.value=value;node.fire('change')};
const cards=()=>body.children.filter(c=>c.className==='ip-card').map(c=>c.children[1].textContent);
await open('personal');assert.ok(cards().length&&cards().every(t=>t.startsWith('个人')));
await open('work');assert.ok(cards().length&&cards().every(t=>t.startsWith('工作')));
await open('all');assert.ok(cards().some(t=>t.startsWith('归属未知')));
assert.equal(project.children.filter(o=>o.textContent.endsWith(' · 同名项目')).length,3);
change(project,project.children.find(o=>o.textContent==='个人 · 同名项目').value);
search.value='相同';search.fire('input');assert.equal(cards().length,1);assert.match(cards()[0],/^个人/);
el('ideasNew').fire('click');
const fields=body.children.find(c=>c.className==='ip-grid').children;
assert.equal(fields[1].children[0].value,'personal');assert.equal(fields[2].children[0].value,'同名项目');
await open('work');change(scope,'unknown');assert.equal(project.value,'');
for(const [i,count] of [1,1,2].entries()){
 tabs.children[i].fire('click');assert.equal(cards().length,count);assert.ok(cards().every(t=>t.startsWith('归属未知')));
}
tabs.children[1].fire('click');body.children[0].fire('click');
assert.equal(body.children.find(c=>c.className==='ip-grid').children[1].children[0].value,'');
await open('all');el('ideasNew').fire('click');
assert.equal(body.children.find(c=>c.className==='ip-grid').children[1].children[0].value,'');
console.log('PASS served dialog DOM simulation, three inherited scopes, switching, project + search, all groups, legacy draft, explicit new selection');
// Independent V11 integration boundary: the migrated legacy suggestion never
// silently acquires the target task's newly selected scope.
board=await read();
const legacyBefore=await ideas(),legacyUnknown=legacyBefore.find(i=>i.id===old.id);
assert.equal(legacyUnknown.scope,null);
const invalidUnknown=accept(legacyUnknown,undefined);
const invalidUnknownResponse=await req(url,invalidUnknown);
assert.notEqual(invalidUnknownResponse.status,200);
assert.deepEqual(await read(),board);
const explicitUnknown=await post(accept(legacyUnknown,'work'));
assert.equal(explicitUnknown.scope,null);
const afterUnknown=await read();
const createdUnknownTask=afterUnknown.snapshot.tasks.find(t=>t.id===explicitUnknown.task_id);
assert.equal(createdUnknownTask.scope,'work');
assert.equal(createdUnknownTask.status,'queued');
assert.equal(afterUnknown.receipt_revision,board.receipt_revision);
assert.deepEqual(await post(oldWrite),old);
console.log('PASS legacy unknown acceptance requires explicit scope; original stays unknown, new task queued, original receipt preserved');
sql.close();
