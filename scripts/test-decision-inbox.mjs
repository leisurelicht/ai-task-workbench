import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker/index.js';
const sql=new DatabaseSync(':memory:');
for(const file of ['0000_empty_board','0001_task_family'])sql.exec(readFileSync(new URL('../drizzle/'+file+'.sql',import.meta.url),'utf8'));
const DB={
 prepare(query){
  const stmt=sql.prepare(query);
  const bind=(...args)=>({bind,first:key=>key?stmt.get(...args)?.[key]:stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({success:true,meta:stmt.run(...args)})});
  return bind()
 },
 batch(steps){
  sql.exec('begin');
  try{const result=steps.map(s=>s.run());sql.exec('commit');return result}
  catch(e){sql.exec('rollback');throw e}
 }
};
const origin='https://fixture.invalid',headers={'oai-authenticated-user-id':'synthetic-user','content-type':'application/json'};
const get=path=>worker.fetch(new Request(origin+path,{headers}),{DB});
async function call(args){
 const name=args?'commit_development_task':'read_development_page';
 const body=JSON.stringify({id:1,method:'tools/call',params:{name,arguments:args||{}}});
 const result=(await (await worker.fetch(new Request(origin+'/mcp',{method:'POST',headers,body}),{DB})).json()).result;
 const data=JSON.parse(result.content[0].text);
 assert.equal(!!result.isError,false,JSON.stringify(data).slice(0,180));return data
}
const task={name:'合成任务',status:'blocked',scope:'personal',project:'设备与维护',model:'',commit:'',test:'',next:'',blocker:'',summary:''};
const request={stage:'需要你确认',time:'2026-01-01T00:00:00Z',text:'是否允许测试？'};
async function add(id,fields){
 const x=await call();
 await call({operation_id:crypto.randomUUID(),base_revision:x.revision,base_updated_at:x.updated_at,create:true,task:{...task,id,...fields}});
}
await add('LOCAL',{blocker:'需要你在本机登录',next:'请你手动登录'});
await add('WAIT',{blocker:'等待前置完成',summary:'需要你确认'});
await add('LATER',{status:'queued',next:'请你确认方案'});
await add('PERMIT',{blocker:'需要你授权',history:[request]});
await add('OLD',{blocker:'需要你确认，已撤回'});
await add('TIME',{next:'请你确认。有效至 2020-01-01T00:00:00Z'});
for(let i=0;i<19;i++)await add('DEPEND'+i,{blocker:'等待前置完成',next:'请你确认方案'});
await add('PICK',{scope:'work',project:'合成开发',next:'等待用户选择 A 或 B'});
const before=await call();assert.ok(before.next_cursor);
const html=await(await get('/?view=overview')).text();
const script=html.split('<script>')[1].split('</script>')[0];
new Function(script);
const part=(start,end)=>{
 const i=script.indexOf(start),j=script.indexOf(end,i);
 assert.ok(i>=0&&j>i,start);return script.slice(i,j);
};
// Run the served page's actual read path and inbox renderer with a minimal DOM.
const nodes=new Map(),document={activeElement:null};
function make(tag,cls,textContent){
 return {tag,cls,textContent,dataset:{},children:[],setAttribute(k,v){this[k]=v},
  get isConnected(){return !!this.parent?.isConnected||this===el('approvalCards')},
  listeners:{},addEventListener(k,fn){this.listeners[k]=fn},querySelector(){return el('strong')},
  querySelectorAll(){return this.children.flatMap(walk).filter(n=>n.dataset.approvalControl)},
  closest(){return this.dataset.approvalId?this:this.parent?.closest()||null},
  contains(node){return this===node||this.children.some(n=>n?.contains?.(node))},
  getClientRects(){return this.hidden||this.parent?.getClientRects().length===0?[]:[1]},
  focus(){document.activeElement=this},
  append(...xs){for(const x of xs)if(x&&typeof x==='object')x.parent=this;this.children.push(...xs)},
  replaceChildren(){if(this.contains(document.activeElement))document.activeElement=null;for(const n of this.children)if(n&&typeof n==='object')n.parent=null;this.children=[]}};
}
function el(id){if(!nodes.has(id))nodes.set(id,make(id));return nodes.get(id)}
const walk=n=>typeof n==='object'&&n?[n,...n.children.flatMap(walk)]:[];
let rejectCopy;const navigator={clipboard:{writeText:()=>new Promise((_,reject)=>{rejectCopy=reject})}};
const run=new Function('fetch','el','make','document','navigator',[
 'let constraintsReady=true,category="overview";const done=t=>["merged","deployed","complete"].includes(t.status),projectOf=t=>t.project,scopeOf=t=>t.scope,taskKey=t=>make("button","task-key",t.id),typeBadge=()=>null;const copied=[],notices=[];let syncOK=true;const syncCopyApproval=text=>syncOK&&(copied.push(text),true),announce=text=>notices.push(text);',
 part('function projectArchiveProjection','let archiveUiRun'),
 part('async function fetchPage','async function findJournal'),
 part('function validLink','function directDependencies'),
 part('async function openApproval','// Read-only projection.'),
 part('function deliveryHistory','function deliveryTime'),
 part('function bindReader','function openTaskReader'),
 part('function decisionItem','const flowStages'),
 'return async()=>{const x=await collectPages();',
 part('const guards=new Map((x.constraints',' const obsRun='),
 'renderApprovalZone(x.snapshot);return {tasks:x.snapshot.tasks,decisionItems,decisionItem,copied,notices,refresh(tasks=x.snapshot.tasks){renderApprovalZone({...x.snapshot,tasks})},asyncMode(){syncOK=false},openApproval,clear(){constraintsReady=false;renderApprovalZone(x.snapshot)}}}'
].join('\n'));
const ui=await run(get,el,make,document,navigator)();
const {decisionItems:items,decisionItem:check,tasks}=ui;
assert.equal(tasks.length,26);
assert.deepEqual([...items.values()].map(i=>i.kind),['人工操作','授权','确认 / 决定']);
assert.equal(el('approvalCount').textContent,3);
assert.equal(el('approvalCards').hidden,false);
const cards=el('approvalCards').children;
assert.deepEqual(cards.map(c=>c.dataset.approvalId),['LOCAL','PERMIT','PICK']);
assert.equal(cards[0].children[3].children.length,1);
assert.equal(cards[0].children[3].children[0].dataset.readerId,'LOCAL');
assert.match(items.get('PERMIT').code,/^APR-[A-F0-9]{24}$/);
const local=tasks[0],permit=tasks.find(t=>t.id==='PERMIT');
const proof=permit._guard.approval;
const amended={...permit,blocker:'已确认数据一致，等待批准部署',next:'之前的请求已授权。截止时间 2020-01-01T00:00:00Z',
 _guard:{...permit._guard,approval:{...proof,request:{...proof.request,text:'已确认账目，请批准部署。'}}}};
assert.equal(check(amended,Date.now()).kind,'授权');
assert.equal(check(amended,Date.now()).code,permit._guard.approval_code);
assert.equal(check({...amended,_guard:{...amended._guard,approval:{...amended._guard.approval,state:'verified'}}},Date.now()),null);
assert.equal(check({...local,blocker:'需要你确认已确认的数据是否继续使用',next:'已确认其他任务'},Date.now()).kind,'确认 / 决定');
assert.equal(check({...local,next:'本次申请已撤回'},Date.now()),null);
const timedPermit={...permit,_guard:{...permit._guard,approval:{...proof,request:{...proof.request,text:'请批准，截止时间 2030-01-01T00:00:00Z'}}}};
assert.equal(check(timedPermit,Date.parse('2029-12-31T23:59:59Z')).expires,Date.parse('2030-01-01T00:00:00Z'));
assert.equal(check(timedPermit,Date.parse('2030-01-01T00:00:00Z')),null);
for(const status of ['deployed','merged','complete'])assert.equal(check({...permit,status},Date.now()),null);
for(const state of ['verified','not_required']){
 const guard={...permit._guard,approval:{...permit._guard.approval,state}};
 assert.equal(check({...permit,_guard:guard},Date.now()),null);
}
for(const patch of [{approval_review:true},{corrupt:true},{task_id:'OTHER'},{project:'OTHER'},{blocked:false}])
 assert.equal(check({...permit,_guard:{...permit._guard,...patch}},Date.now()),null);
for(const next of ['已过期','已确认','授权不再需要','已核实完成','已撤销'])
 assert.equal(check({...local,next},Date.now()),null);
assert.equal(check({...local,_guard:{...local._guard,dependencies:[{satisfied:false}]}},Date.now()),null);
for(const blocker of ['等待用户操作系统更新','等待用户反馈统计','排队等待审批','无需用户确认','如果需要你确认','等待依赖完成','等待自动重试','等待用户登录状态同步','等待用户授权结果回传','等待用户批准状态同步','等待用户同意结果返回','等待本人确认的结果同步','等待用户确认的回调返回','等待您审批的状态返回'])
 assert.equal(check({...local,blocker},Date.now()),null);
for(const blocker of ['等待用户批准部署','等待用户同意方案','等待本人确认数据','请你批准状态同步'])assert.ok(check({...local,blocker},Date.now()),blocker);
assert.equal(check({...amended,blocker:'等待用户批准状态同步'},Date.now()).kind,'授权');
assert.equal(check({...local,history:[{stage:'已完成'}]},Date.now()),null);
const timed={...local,next:'截止时间 2030-01-01T00:00:00Z'},end=Date.parse('2030-01-01T00:00:00Z');
assert.equal(check(timed,end-1).expires,end);
assert.equal(check(timed,end),null);
const command=walk(cards[1]).find(n=>n.cls==='btn approval-command');
assert.ok(command);
await command.onclick();
assert.deepEqual(ui.copied,['确认 '+permit._guard.approval_code]);
const findControl=(id,key)=>walk(el('approvalCards')).find(n=>n.dataset.approvalControl===key&&n.closest()?.dataset.approvalId===id);
for(const key of ['task-key','detail','copy','command']){
 const old=findControl('PERMIT',key);assert.ok(old);old.focus();ui.refresh();
 assert.notEqual(document.activeElement,old);assert.equal(document.activeElement,findControl('PERMIT',key));
}
const href='https://chatgpt.com/dots?id='+'a'.repeat(64)+'%7E'+'b'.repeat(32)+'&message_id=Sentinel_'+'c'.repeat(32);
const linked={...permit,_guard:{...permit._guard,approval:{...proof,entry:{stage:'授权入口',time:proof.request.time,text:href}}}};
// Same attested request, only the dependency evidence changes.
for(const flag of ['invalid','dependency_review','cycle']){
 const unsafe={...linked,_guard:{...linked._guard,[flag]:true}};
 const projected=check(unsafe,Date.now());
 assert.ok(projected,flag+' must not hide pending approval');
 assert.equal(projected.readOnly,true);
 assert.equal(projected.code,undefined);assert.equal(projected.link,undefined);
 assert.equal(check({...timedPermit,_guard:{...timedPermit._guard,[flag]:true}},Date.parse('2030-01-01T00:00:00Z')),null);
 ui.refresh([unsafe,unsafe]);
 assert.equal(el('approvalCount').textContent,1);
 assert.equal(el('approvalCards').children.length,1);
 assert.match(el('approvalZone')['aria-label'],/待处理/);
 assert.match(el('approvalCards').children[0]['aria-label'],/前置关系异常，不可提交/);
 assert.deepEqual(walk(el('approvalCards')).filter(n=>n.tag==='button'||n.tag==='a').map(n=>n.dataset.approvalControl),['detail']);
 assert.equal(findControl('PERMIT','detail').dataset.readerId,'PERMIT');
}
ui.refresh([linked]);
assert.ok(findControl('PERMIT','link'));assert.ok(findControl('PERMIT','command'));
const linkedTasks=tasks.map(t=>t.id==='PERMIT'?linked:t);
ui.refresh(linkedTasks);findControl('PERMIT','link').focus();ui.refresh(linkedTasks);
assert.equal(document.activeElement,findControl('PERMIT','link'));
ui.refresh();assert.equal(document.activeElement,findControl('PERMIT','detail'));
const outside=el('refresh');outside.focus();ui.refresh();assert.equal(document.activeElement,outside);
findControl('PERMIT','command').focus();ui.refresh(tasks.filter(t=>t.id!=='PERMIT'));assert.equal(document.activeElement,el('approvalToggle'));
ui.refresh();findControl('PERMIT','command').focus();ui.refresh([]);assert.equal(document.activeElement,el('catOverview'));
ui.refresh();findControl('PERMIT','command').focus();el('catOverview').hidden=true;
ui.refresh([]);assert.equal(document.activeElement,el('navToggle'));el('catOverview').hidden=false;
ui.refresh();
ui.asyncMode();
for(const key of ['copy','command']){
 const button=findControl('PERMIT',key),label=button.textContent;
 const pending=key==='copy'?button.listeners.click():button.onclick();
 ui.refresh();const count=ui.notices.length;rejectCopy(Error('denied'));await pending;
 assert.equal(button.textContent,label);assert.equal(ui.notices.length,count);
}
const link={isConnected:true,dataset:{},getAttribute:()=>href},copy={hidden:true},help={hidden:true};
let current=true;
const open=ui.openApproval({preventDefault(){}},{link:href,message:'test'},link,copy,help,()=>current);
current=false;rejectCopy(Error('denied'));await open;
assert.equal(copy.hidden,true);assert.equal(help.hidden,true);assert.deepEqual(link.dataset,{});
ui.clear();
await command.onclick();

assert.deepEqual(ui.copied,['确认 '+permit._guard.approval_code]);
assert.match(ui.notices.at(-1),/已失效/);
assert.equal(el('approvalZone').hidden,true);
assert.equal(el('approvalCards').children.length,0);
assert.deepEqual(await call(),before);
console.log('PASS overview HTML + board GET + synthetic SQLite, decision cards, expiry, stale guards, read-only refresh');
