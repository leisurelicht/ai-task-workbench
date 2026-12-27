// No network or owner credentials. Exercise the isolated server projection and
// actual inline reader against invented native-read records, never a live route.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../worker/index.js';
const source=readFileSync(new URL('../worker/index.js',import.meta.url),'utf8');
const section=(text,a,b)=>{
 const i=text.indexOf(a),j=text.indexOf(b,i);
 assert.ok(i>=0&&j>i);return text.slice(i,j);
};
const project=new Function(
 section(source,'function canonical(value)','function clockValue')+
 section(source,'async function fingerprint(value)','// Detect accidental removal')+
 section(source,'const sourceId=','const coordinatorTools=')+
 section(source,'const readNativeRoleEvidence=', 'async function roleObservation')+
 'if(readNativeRoleEvidence!==null)throw Error("real source enabled");return projectRoleEvidence')();
const now=1800000000000;
const base={generation:'fixture',revision:'d'.repeat(64),updated_at:'fixture',receipt_revision:1,sequence:3};
const snapshot={...base,epoch_id:"f".repeat(64),expires_at:now+1000};
const task={id:'TEST',project:'示例',scope:'personal',status:'working'};
const binding={task_id:task.id,project:task.project,scope:task.scope};
const sample={...binding,source:'coordinator-native-read',verified:true,checked_at:now-50,expires_at:now+5000};
function round(n,results,returned_by){
 const candidate={round:n,commit:(n<3?'a':'c').repeat(40),tree:(n<3?'b':'d').repeat(40)};
 const proofs=results.map((result,i)=>({...sample,...candidate,role:['development','review','acceptance'][i],
  host:i?'durable':'local',environment:'private-host',thread_id:'thread'+i,turn_id:'turn'+n,
  proof_id:'proof'+n+i,result}));
 return {...candidate,returned_by,proofs};
}
const rounds=[round(1,['submit','reject'],null),round(2,['submit','clean','fail'],'proof11'),
 round(3,['submit','clean','pass'],'proof22')];
const current={...sample,round:3,commit:rounds[2].commit,tree:rounds[2].tree};
const input={...base,items:[{...binding,current,rounds}]};
const check=x=>project(x,snapshot,[task],now);
const rows=await check(input);
assert.equal(rows[0].rounds.length,3);
assert.doesNotMatch(JSON.stringify(rows),/private-host|thread_id|turn_id|proof_id|returned_by/);
for(const change of [
 (a,p,x)=>x.sequence++, (a,p,x)=>x.receipt_revision++, (a,p,x)=>x.items.push(a),
 a=>a.scope='work',a=>a.current=null,a=>a.current.round--,a=>a.current.tree='a'.repeat(40),
 a=>a.current.verified=false,a=>a.rounds[1].returned_by='proof22',a=>a.rounds[0].proofs[1].result='clean',
 a=>a.rounds[2].proofs.splice(1,1),a=>a.rounds[0].round++,
 (a,p)=>p.verified=false,(a,p)=>p.source='history',(a,p)=>p.checked_at=now+1,
 (a,p)=>p.expires_at=now,(a,p)=>p.commit='a'.repeat(40),(a,p)=>p.round=2,
 (a,p)=>p.tree='b'.repeat(40),(a,p)=>p.turn_id='turn2',(a,p)=>p.proof_id='proof11',
 (a,p)=>Object.assign(p,{host:'local',thread_id:'thread0',turn_id:'different'}),
 (a,p)=>Object.assign(p,{host:'durable',environment:'another-alias',thread_id:'thread0',turn_id:'different'}),
 (a,p)=>p.thread_id='',(a,p)=>p.result='pass',a=>a.rounds[2].proofs=[],
]){
 const x=structuredClone(input),a=x.items[0];change(a,a.rounds[2].proofs[1],x);
 await assert.rejects(check(x),/unavailable/);
}
await assert.rejects(project(input,snapshot,[{...task,project:'设备与维护'}],now));
const url='https://synthetic.invalid';
const html=await (await worker.fetch(new Request(url),{})).text();
const render=new Function('coordinatorSnapshot','ideasBoardRevision','receiptRevision','make','Date',
 section(html,'function renderRoleEvidence','async function loadCoordinator')+'return renderRoleEvidence');
let focused=null;
function make(tag,cls,text=''){
 return {tag,cls,text,dataset:{},children:[],append(...list){this.children.push(...list)},
  focus(){focused=this},
  contains(node){return node===this||this.children.some(c=>c.contains(node))},
  get textContent(){return this.text},set textContent(value){this.text=value},
  replaceChildren(...list){if(focused&&this.contains(focused))focused=null;this.children=list}};
}
const host=make('div'),clock=class extends Date{static now(){return now}};
const view={...base,epoch_id:snapshot.epoch_id,expires:now+1000,roleEvidence:rows};
const show=render(view,base.revision,base.receipt_revision,make,clock);
show(host,task);
assert.equal(host.children[2].tag,'details');
assert.equal(host.children[2].open,undefined);
assert.match(JSON.stringify(host.children),/返工至第 2 轮开发/);
assert.match(JSON.stringify(host.children),/返工至第 3 轮开发/);
assert.match(JSON.stringify(host.children),/验收 · 通过/);
// The real inline renderer must leave the focused summary attached when
// only the check time of an archived step changes.
function expand(){
 const history=host.children[2];
 history.open=true;
 history.children[0].focus();
 return history;
}
const history=expand(),summary=focused;
const refreshed=structuredClone(rows);
refreshed[0].rounds[0].steps[0].checked_at=now;
view.roleEvidence=refreshed;
show(host,task);
assert.ok(host.children[2]===history,'timestamp refresh replaced history');
assert.equal(history.open,true);
assert.equal(focused,summary);
assert.ok(host.contains(summary));
const stepTime=box=>box.children[3].children[0].children[2].textContent;
assert.equal(stepTime(history.children[2]),new Date(now).toISOString());
assert.equal(stepTime(history.children[1]),new Date(now-50).toISOString());
assert.equal(stepTime(host.children[0]),new Date(now-50).toISOString());

const other=structuredClone(refreshed);
other[0].rounds[0].steps[0].session='0123456789ab';
view.roleEvidence=other;
show(host,task);
assert.equal(focused,null);
assert.ok(!host.contains(history)&&!host.children[2].open);
assert.match(JSON.stringify(host.children),/0123456789ab/);
for(const mode of ['revoked','scope','task','expired']){
 const prior=expand();
 view.roleEvidence=mode==='revoked'?null:rows;
 clock.now=()=>mode==='expired'?view.expires:now;
 show(host,mode==='scope'?{...task,scope:'work'}:mode==='task'?{...task,id:'OTHER'}:task);
 assert.equal(focused,null);
 assert.ok(!host.contains(prior));
 assert.match(host.children[0].text,/待核实/);
 assert.doesNotMatch(JSON.stringify(host),/CLEAN|通过/);
 clock.now=()=>now;
 view.roleEvidence=rows;
 show(host,task);
 assert.ok(!host.children[2].open);
 assert.equal(focused,null);
}
// An epoch rotation is a new source even if every rendered proof is identical.
const priorEpoch=expand();
view.epoch_id="0".repeat(64);
show(host,task);
assert.ok(!host.contains(priorEpoch)&&!host.children[2].open);
assert.equal(focused,null);
// An already-expired prior view must not carry focus across a missed timer.
const stale=expand();
clock.now=()=>now+1001;
view.expires=now+2000;
show(host,task);
assert.ok(!host.contains(stale)&&!host.children[2].open);
assert.equal(focused,null);
const unrelated=make('button');
unrelated.focus();
view.roleEvidence=refreshed;
show(host,task);
assert.equal(focused,unrelated);
assert.ok(!host.children[2].open);
console.log('PASS archived timestamp updated in place, summary focus retained, source change, withdrawal, scope, task and expiry reset');
const denied=await worker.fetch(new Request(url+'/api/v2/coordinator-observation'),{});
assert.ok([401,404].includes(denied.status));
console.log('PASS disabled source, exact native bindings, independent roles, feedback, repeated hash, freshness, redaction, folded reader and expiry');

// Simulate only internal read dependencies. The Worker export remains closed.
const head={gen:base.generation,rev:base.revision,stamp:base.updated_at,receipts:base.receipt_revision};
let tail=snapshot;
const observe=new Function('active','census','coordinatorRead','projectRoleEvidence','coordinatorEpoch','fingerprint','Date',
 section(source,'const coordinatorBase=','async function coordinatorRead')+
 section(source,'async function roleObservation','async function coordinatorWeb')+'return roleObservation')(
 ()=>head,()=>({tasks:[task]}),()=>tail,project,()=> 'test-epoch',()=> 'test-binding',{now:()=>now});
const fixture=context=>({...context,...input});
assert.deepEqual(await observe({},snapshot,fixture),rows);
assert.equal(await observe({},snapshot,null),null);
assert.equal(await observe({},snapshot,c=>({...fixture(c),owner:'other'})),null);
assert.equal(await observe({},snapshot,c=>({...fixture(c),epoch:'prior'})),null);
tail={...snapshot,sequence:4};
assert.equal(await observe({},snapshot,fixture),null);
tail={...snapshot,epoch_id:"0".repeat(64)};
assert.equal(await observe({},snapshot,fixture),null);
tail={...snapshot,receipt_revision:2};
assert.equal(await observe({},snapshot,fixture),null);
const load=new Function('fetch','document','Date','coordinatorRun',
 section(html,'async function loadCoordinator','// When automatic observation')+'return loadCoordinator')(
 async()=>({ok:true,json:async()=>({...snapshot,as_of:now,sessions:[],role_evidence:rows})}),
 {visibilityState:'visible'},{now:()=>now},0);
const fromPage=await load({...base,snapshot:{updated_at:base.updated_at,tasks:[task]}});
assert.deepEqual(fromPage.roleEvidence,rows);
assert.deepEqual(fromPage.sessions,[]);
console.log('PASS scoped bridge, invalidation on observation or receipt change, same-origin loader with separate role data');
