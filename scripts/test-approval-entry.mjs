import {launchBrowser,viewportOptions} from './launch-browser.mjs';
// Synthetic Worker + in-memory SQLite. Optional local browser via PLAYWRIGHT_CORE.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import worker from '../worker/index.js';
import {resolveApproval} from './resolve-approval.mjs';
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
async function call(args,fail=false,page={},app=worker){
 const name=args?'commit_development_task':'read_development_page';
 const body=JSON.stringify({id:1,method:'tools/call',params:{name,arguments:args||page}});
 const result=(await (await app.fetch(new Request(origin+'/mcp',{method:'POST',headers,body}),{DB})).json()).result;
 const data=JSON.parse(result.content[0].text);
 assert.equal(!!result.isError,fail,JSON.stringify(data).slice(0,180));return data
}
const dot='a'.repeat(64)+'%7E'+'b'.repeat(32),msg='Sentinel_'+'c'.repeat(32);
const url='https://chatgpt.com/dots?id='+dot+'&message_id='+msg;
const codex='codex://threads/12345678-1111-4000-8000-111111111111?hostId=local';
const bad=['http://chatgpt.com','https://x.chatgpt.com','https://chatgpt.com.evil.invalid','https://a@chatgpt.com','https://chatgpt.com:443','https://chatgpt.com:8123','https://chatgpt.com/redirect/..','https://chatgpt.com@evil.invalid'].map(host=>url.replace('https://chatgpt.com',host))
 .concat(['#','#a','&next=https://evil.invalid','&id='+dot,'&message_id='+msg,'&extra=1','%20','\n'].map(s=>url+s),
 [url.replace(dot,dot.toUpperCase()),url.replace(dot,dot.slice(1)),url.replace(msg,msg.toLowerCase()),url.replace(msg,msg+'a'),url.replace('%7E','%257E'),url.replace(dot,'12345678-1111-4000-8000-111111111111'),url.replace('/dots?','/dots/?'),url.replace(dot,''),url.replace(msg,''),url.replace(msg,'placeholder'),url.replace('id=','%69d='),url.split('&')[0],'javascript:void(0)',codex+'&redirect=1',codex.replace('local','remote')]);
const time='2026-01-01T00:00:00Z',request={stage:'需要你确认',time,text:'请确认是否允许执行合成演示。'},entry={stage:'授权入口',time,text:url};
const task={id:'A1',name:'示例任务',status:'blocked',scope:'personal',project:'本地合成',model:'',commit:'',test:'',next:'',blocker:'',summary:''};
const base=x=>({operation_id:crypto.randomUUID(),base_revision:x.revision,base_updated_at:x.updated_at});
await call({...base(await call()),create:true,task:{...task,history:[request]}});
const first=await call(),guard=first.constraints[0],a=guard.approval;
const change={task_id:task.id,request_id:a.request_id,expected_version:guard.version,entry};
const edit={...base(first),create:false,task,change};
for(const text of bad)await call({...edit,change:{...change,entry:{...entry,text}}},true);
for(const patch of [{expected_version:'old'},{request_id:'old'},{entry:{...entry,time:'2026-01-01T00:00:01Z'}},{dependency:{stage:'依赖任务',time,text:'[]'}},{evidence_id:'fake'},{approval:request}])
 await call({...edit,change:{...change,...patch}},true);
for(const patch of [{base_revision:'0'.repeat(64)},{base_updated_at:time},{events:[]},{metadata:{}},{task:{...task,scope:'work'}},{task:{...task,project:'other'}},{task:{...task,history:[request]}}])
 await call({...edit,...patch},true);
assert.equal((await call()).revision,first.revision);
sql.exec("savepoint ambiguous; insert into cap_log select gen,id,seq+1,doc,search_key from cap_log");
await call(edit,true);
sql.exec("rollback to ambiguous; release ambiguous");
const receipt=await call(edit);assert.deepEqual(await call(edit),receipt);
const after=await call(),updated=after.constraints[0];
assert.match(guard.approval_code,/^APR-[0-9A-F]{24}$/);
assert.equal(updated.approval_code,guard.approval_code);
assert.deepEqual(updated.approval,{...a,entry});assert.ok(updated.blocked);assert.notEqual(updated.version,guard.version);
assert.deepEqual(first.snapshot.tasks,after.snapshot.tasks);
await call({...edit,...base(after),change:{...change,expected_version:updated.version}},true);
assert.equal(sql.prepare('select count(*) n from cap_proof').get().n,0);
assert.equal(sql.prepare('select count(*) n from cap_log').get().n,2);
const second={...task,id:'A2',name:'未记录入口的申请',history:[request]};
await call({...base(after),create:true,task:second});
const third={...task,id:'A3',name:'本地会话示例',history:[request,{...entry,text:codex}]};
await call({...base(await call()),create:true,task:third});
const board=await call();assert.equal(board.constraints[2].approval.entry.text,codex);
const secondGuard=board.constraints[1];
await call({...base(board),create:false,task:board.snapshot.tasks[1],change:{task_id:'A2',expected_version:secondGuard.version,request_id:secondGuard.approval.request_id,approval:{stage:'授权已核实',text:'合成',time}}},true);
assert.equal((await call()).revision,board.revision);
console.log('SQLite Worker: pending preserved, CAS, idempotency, evidence and',bad.length,'invalid URLs passed');

async function check(browser,width){
 const mobile=width<600,errors=[];
 const page=await browser.newPage({viewport:{width,height:mobile?844:900},...viewportOptions(mobile),serviceWorkers:'block'});
 page.setDefaultTimeout(3500);
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()==='GET'&&u.origin===origin&&u.pathname==='/api/v2/coordinator-observation')return route.fulfill({status:503,body:''});
  if(req.method()==='GET'&&u.origin===origin&&['/','/api/v2/board'].includes(u.pathname)){
   const response=await get(u.pathname+u.search);
   return route.fulfill({contentType:response.headers.get('content-type'),body:await response.text(),status:response.status});
  }
  errors.push(req.url());return route.abort()
 });
 await page.addInitScript(()=>{
  window.copies=[];window.links=[];window.openAttempts=[];
  window.open=(...args)=>{openAttempts.push(args);return null};
  document.execCommand=cmd=>{
   if(cmd!=='copy'||window.deny)return false;
   copies.push([document.activeElement.value,navigator.userActivation.isActive]);return true
  };
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{if(!window.asyncOK)throw Error('denied');copies.push([text,false])}}});
  // Capture the native navigation after the Worker click handler without opening any external URL.
  document.addEventListener('click',e=>{
   const link=e.target.closest('a');
   if(!link)return;
   if(!e.defaultPrevented)links.push([link.href,copies.length,e.isTrusted]);
   e.preventDefault()
  });
 });
 const click=async locator=>mobile?locator.tap():locator.click();
 await page.goto(origin+'/?view=dev');
 await click(page.locator('#approvalToggle'));
 const card=id=>page.locator('[data-approval-id="'+id+'"]');
 const link=card('A1').locator('a');
 await link.waitFor();
 assert.equal(await link.getAttribute('target'),'_blank');
 assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
 assert.equal(await card('A2').locator('a').count(),0);
 assert.match(await card('A2').innerText(),/回到原会话确认/);
 assert.equal(await card('A2').locator('code').textContent(),'确认 '+secondGuard.approval_code);
 assert.equal(await card('A3').locator('a').getAttribute('href'),codex);
 assert.ok(await page.evaluate(({task,request,entry,bad,codex})=>{
  const legacy=(...entries)=>pendingApproval({...task,history:[request,...entries]});
  return legacy({...entry,text:entry.text.replace('%7E','~')}).link&&legacy(entry).link===entry.text&&legacy({...entry,text:codex.replace('local','durable')}).link?.endsWith('durable')&&
   !legacy(entry,entry).link&&!legacy({...entry,time:'wrong'}).link&&bad.every(text=>!legacy({...entry,text}).link)&&
   !pendingApproval({_guard:{approval_review:true,approval:{state:'pending',request,entry}}}).link
 },{task,request,entry,bad,codex}));
 const shot=async suffix=>{
  assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.approval-card')].every(n=>n.scrollWidth<=n.clientWidth)));
  if(process.env.SCREENSHOTS){
   if(mobile)await page.waitForTimeout(350);
   mkdirSync(process.env.SCREENSHOTS,{recursive:true});
   await page.locator('#approvalZone').screenshot({path:process.env.SCREENSHOTS+'/'+width+suffix+'.png'})
  }
 };
 await shot('');
 // The native navigation is deliberately suppressed, even on copy success.
 await click(link);await click(card('A3').locator('a'));
 for(const [id,label] of [['A1','ChatGPT 原审批'],['A2','回到原审批聊天'],['A3','Codex 原会话']]){
  assert.equal(await card(id).locator('.approval-destination').innerText(),label);
  assert.ok(await card(id).locator('code').evaluate(n=>getComputedStyle(n).userSelect==='all'));
  assert.ok(await card(id).locator('.approval-command').isVisible());
  assert.doesNotMatch(await card(id).innerText(),/已接收|已授权|已打开|已发送|已审核/);
  if(id!=='A2')assert.match(await card(id).locator('.approval-help').innerText(),/已复制.*若未跳转/);
 }
 await shot('-navigation-blocked');
 assert.deepEqual(await page.evaluate(()=>copies),[[request.text,true],[request.text,true]]);
 assert.deepEqual(await page.evaluate(()=>links),[[url,1,true],[codex,2,true]]);
 await click(card('A2').locator('button.approval-copy'));
 assert.equal(await page.evaluate(()=>links.length),2);
 await click(card('A2').locator('.approval-command'));
 assert.deepEqual(await page.evaluate(()=>copies.at(-1)),['确认 '+secondGuard.approval_code,true]);
 assert.equal(await page.evaluate(()=>links.length),2);
 await click(card('A1').locator('.approval-command'));
 assert.deepEqual(await page.evaluate(()=>copies.at(-1)),['确认 '+guard.approval_code,true]);
 await page.evaluate(()=>window.deny=true);
 await click(link);
 await card('A1').getByText('继续前往',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>links.length),2);
 assert.ok(await card('A1').locator('.approval-copy').isVisible());
 await click(card('A1').locator('.approval-command'));
 assert.equal(await card('A1').locator('code').innerText(),'确认 '+guard.approval_code);
 assert.equal(await card('A1').locator('.approval-command').innerText(),'请手动复制指令');
 assert.equal(await card('A1').locator('.approval-destination').innerText(),'ChatGPT 原审批');
 await shot('-denied');
 await click(link);assert.deepEqual(await page.evaluate(()=>links.at(-1)),[url,5,true]);
 await page.reload();
 await page.evaluate(()=>{window.deny=true;window.asyncOK=true});
 await click(page.locator('#approvalToggle'));await click(link);
 await card('A1').getByText('继续前往',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>openAttempts),[[url,'_blank','noopener,noreferrer']]);
 assert.deepEqual(await page.evaluate(()=>copies),[[request.text,false]]);
 assert.equal(await card('A1').locator('code').innerText(),'确认 '+guard.approval_code);
 await click(link);assert.deepEqual(await page.evaluate(()=>links),[[url,1,true]]);
 await page.evaluate(board=>{
  const tasks=board.snapshot.tasks.map((t,i)=>({...t,_guard:{...board.constraints[i],approval_code:board.constraints[0].approval_code}}));
  renderApprovalZone({tasks})
 },board);
 assert.equal(await page.locator('.approval-command').count(),0);
 assert.deepEqual(errors,[]);await page.close();console.log(width,'browser passed')
}
if(process.env.PLAYWRIGHT_CORE||process.env.BROWSER){
 const browser=await launchBrowser();
 try{for(const w of [1366,390,320])await check(browser,w)}finally{await browser.close()}
 assert.equal((await call()).revision,board.revision)
}
// Use real unfiltered cursors across two pages; the target is on page two.
for(let i=4;i<=27;i++)await call({...base(await call()),create:true,task:{...second,id:'A'+i}});
const read=opts=>call(null,false,opts);
const p1=await read({}),p2=await read({cursor:p1.next_cursor});
assert.ok(p1.next_cursor);assert.equal(p2.next_cursor,null);
const g=p2.constraints.at(-1),code=g.approval_code;
assert.equal((await read({search:code})).constraints[0].task_id,'A27');
assert.equal(p1.constraints[0].approval_code,guard.approval_code);
assert.equal(new Set([...p1.constraints,...p2.constraints].map(x=>x.approval_code)).size,27);
const currentRoom=decodeURIComponent(dot);
const dotOrigin={kind:'dot',room:currentRoom,messageId:msg,time};
const nativeOrigin={kind:'codex',thread:codex,nativeRequestId:'fixture-native-request',time};
const destination=codex.replace('local','durable');
function binding(rule,origin,execution){
 const scope={generation:p1.generation,taskId:rule.task_id,requestId:rule.approval.request_id,project:task.project,scope:task.scope};
 return {...scope,owner:'owner',receiverRoom:currentRoom,time,text:request.text,origin,target:execution===null?null:{...scope,thread:execution},
  expectedVersion:rule.version,nonce:crypto.randomUUID().replaceAll('-',''),boundAt:Date.now(),expiresAt:Date.now()+60000}
}
function receiver(rule,source){
 const registry=structuredClone(source);
 return {text:'确认 '+rule.approval_code,sender:'owner',owner:'owner',messageId:'synthetic-message',sentAt:Date.now(),
  currentRoom,source,read,readBinding:async key=>{
   assert.equal(key.requestId,registry.requestId);
   assert.equal(key.taskId,registry.taskId);
   return {bindings:[registry],version:'registry-1',messageUnused:true,nonceUnused:true}
  }}
}
const source=binding(g,dotOrigin,null),input=receiver(g,source);
const self=await resolveApproval(input);
assert.equal(self.expected_version,g.version);assert.equal(self.target,null);assert.deepEqual(self.origin,dotOrigin);
assert.ok(self.requiresCAS&&self.requiresExternalReview);assert.equal(self.nonce,source.nonce);
assert.equal(self.bindingVersion,'registry-1');
const dotRule=p1.constraints[0],nativeRule=p1.constraints[2];
for(const [rule,origin] of [[dotRule,dotOrigin],[nativeRule,nativeOrigin]]){
 const bound=binding(rule,origin,destination),args=receiver(rule,bound);
 const resolved=await resolveApproval(args);
 assert.equal(await resolveApproval({...args,currentRoom:currentRoom.replace('a','c')}),null);
 assert.deepEqual(resolved.origin,origin);assert.equal(resolved.target.thread,destination);
 assert.equal(await resolveApproval({...args,source:{...bound,target:{...bound.target,thread:codex}}}),null);
 for(const patch of [{scope:'work'},{taskId:'different'},{requestId:'other'},{project:'different'},{thread:url}]){
  assert.equal(await resolveApproval(receiver(rule,{...bound,target:{...bound.target,...patch}})),null)
 }
}
for(const [rule,origin,target] of [
 [dotRule,nativeOrigin,destination],[nativeRule,dotOrigin,destination],[nativeRule,nativeOrigin,null],
 [nativeRule,{...nativeOrigin,nativeRequestId:''},destination],[nativeRule,{...nativeOrigin,thread:destination},codex],
 [dotRule,{...dotOrigin,messageId:'Sentinel_'+'d'.repeat(32)},destination],
 [dotRule,{...dotOrigin,room:currentRoom.replace('a','c')},destination],
 [dotRule,{...dotOrigin,time:'2026-01-02T00:00:00Z'},destination]
])assert.equal(await resolveApproval(receiver(rule,binding(rule,origin,target))),null);
for(const state of [{nonceUnused:false},{messageUnused:false},{bindings:[]},{bindings:[source,source]},{version:''}]){
 const readBinding=async key=>({...await input.readBinding(key),...state});
 assert.equal(await resolveApproval({...input,readBinding}),null)
}
assert.equal(await resolveApproval({...input,readBinding:undefined}),null);
assert.equal(await resolveApproval({...input,currentRoom:currentRoom.replace('a','c')}),null);
assert.equal(await resolveApproval({...input,source:{...source,nonce:'f'.repeat(32)}}),null);
assert.equal(await resolveApproval({...input,source:{...source,boundAt:input.sentAt+1}}),null);
assert.equal(await resolveApproval({...input,messageId:msg}),null);
for(const patch of [{sender:'other'},{text:code},{text:'确认 '+code+' 其他'},{sentAt:0},{messageId:''}])
 assert.equal(await resolveApproval({...input,...patch}),null);
for(const patch of [{expiresAt:0},{requestId:'old'},{scope:'work'},{project:'other'},{taskId:'A1'},{text:'different'},{origin:null},{target:undefined},{expectedVersion:'old'}])
 assert.equal(await resolveApproval({...input,source:{...source,...patch}}),null);
for(const mutate of [
 (x,y)=>x.constraints[0].approval_code=code,(x,y)=>y.revision='0'.repeat(64),
 (x,y)=>y.receipt_revision++,(x,y)=>x.next_cursor=null,(x,y)=>y.snapshot.tasks.at(-1).status='complete',
 (x,y)=>y.constraints.at(-1).approval_review=true,(x,y)=>y.constraints.at(-1).approval.state='verified'
]){
 const [x,y]=structuredClone([p1,p2]);mutate(x,y);
 assert.equal(await resolveApproval({...input,read:async q=>q.cursor?y:x}),null)
}
const current=p2.snapshot.tasks.at(-1);
// Force duplicate display values in a test-only copy. The DB, evidence and
// remainder of the Worker run unchanged, including the real MCP dispatch.
const script=readFileSync(new URL('../worker/index.js',import.meta.url),'utf8')
 .replace('const code="APR-"+digest.slice(0,24).toUpperCase();','const code="APR-"+"A".repeat(24);');
const collision=(await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'))).default;
const collisionPage=await call(null,false,{search:'A27'},collision);
assert.equal(collisionPage.constraints[0].approval_code,null);
const denial=await call({...base(p1),create:false,task:current,change:{task_id:g.task_id,expected_version:g.version,request_id:g.approval.request_id,
 approval:{stage:'授权已核实',time:new Date().toISOString(),text:'合成决策'},evidence_id:'fixture-proof'}},true,{},collision);
assert.match(denial.error,/Ambiguous approval locator/);
await call({...base(p1),create:false,task:current,change:{task_id:g.task_id,expected_version:g.version,request_id:g.approval.request_id,
 approval:{stage:'授权已核实',time:new Date().toISOString(),text:input.text},evidence_id:'synthetic-source'}},true);
await call({...base(p1),create:false,task:current,change:{task_id:g.task_id,expected_version:g.version,
 approval:{...request,time:new Date().toISOString()}}});
assert.equal(await resolveApproval(input),null);
// Search also matches random locator text; select the canonical task, not the first fuzzy hit.
const renewed=(await read({search:'A27'})).constraints.find(g=>g.task_id==='A27');
assert.notEqual(renewed.approval_code,code);assert.ok(renewed.approval_code);
const last=await read({});
await call({...base(last),create:false,task:{...current,status:'complete'}});
assert.equal((await read({search:'A27'})).constraints.find(g=>g.task_id==='A27').approval_code,null);
console.log('27 requests: pagination, uniqueness, stale reissue, receiver preflight and denial cases passed');
sql.close();
