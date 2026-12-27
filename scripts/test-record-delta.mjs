// BROWSER=chrome|firefox|webkit PLAYWRIGHT_CORE=/path/to/index.mjs node scripts/test-record-delta.mjs
// Real served UI, synthetic GETs only. No live board, credentials or product test hooks.
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import {launchBrowser} from './launch-browser.mjs';
import {fillSearch} from './fixture-search.mjs';

const origin='https://fixture.invalid',url=origin+'/?view=overview';
const html=await (await worker.fetch(new Request(url),{})).text();
const stamp='2026-01-01T00:00:00Z',project='同名项目';
const A='PRIVATE-A',B='private-a';
const task=(id,scope,device,count)=>({id,scope,device,count,project,status:'working',name:'合成标题'+id});
const a=task(A,'personal','设备甲',5),b=task(B,'work','设备乙',2);
let rows=[a,b],sequence=1,generation='demo',events=[],device_status=null,receipts=[];
let fault='',gate=null;
function snapshot(){
 const tasks=rows.map(({id,name,status,project,scope,device})=>({id,name,status,project,scope,device,summary:'合成正文',next:'合成下一步'}));
 const constraints=rows.map(t=>({task_id:t.id,scope:t.scope,project:t.project,parent_id:null,parent_version:1,
  approval_review:false,blocked:false,display_markers:[],history_count:t.count,
  project_archived:!!t.archived,corrupt:fault==='corrupt'&&t.id===A}));
 return {format:2,persisted:true,constraints_persisted:true,generation,revision:sequence.toString(16).padStart(64,'0'),
  receipt_revision:receipts.length,start_requests:receipts,focus:'all',device_status,updated_at:fault==='stamp'?'mismatch':stamp,
  total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,
  snapshot:{updated_at:stamp,project,tasks,events:[]},constraints,items:[],next_cursor:null}
}
const requests=[],errors=[],issues=[];
const browser=await launchBrowser();
try{
 const page=await browser.newPage({viewport:{width:1366,height:900},serviceWorkers:'block',hasTouch:true,reducedMotion:'reduce'});
 page.setDefaultTimeout(4500);
 const q=s=>page.locator(s),search=q('#flowSearch'),flow=q('#projectFlowList');
 page.on('pageerror',e=>requireUI(false,'uncaught page error: '+e.message,e.stack));
 await page.addInitScript(()=>{
  window.storageAudit=[];
  for(const method of ['setItem','removeItem','clear']){
   const fn=Storage.prototype[method];
   Storage.prototype[method]=function(...args){
    window.storageAudit.push([this===localStorage?'local':'session',method,...args]);
    return fn.apply(this,args)
   }
  }
 });
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),params=u.searchParams;
  if(u.origin!==origin||req.method()!=='GET'){
   errors.push([req.method(),u.href]);return route.abort()
  }
  if(u.pathname==='/'&&u.href===url)return route.fulfill({contentType:'text/html',body:html});
  const section=params.get('section')||'board';
  const kind=u.pathname==='/api/v2/coordinator-observation'?'observation':u.pathname==='/api/v2/board'?section:'unexpected';
  const cursor=params.get('cursor');
  const second=kind==='board'&&fault==='split'&&cursor==='next';
  if(kind==='unexpected'||params.get('search')||cursor&&!second)errors.push(u.href);
  requests.push(kind);
  const x=snapshot();
  if(gate?.kind===(second?'second':kind)){gate.signal();await gate.wait}
  if(kind==='observation')return route.fulfill({status:503,body:''});
  if(kind==='events'){
   if(fault==='event-race')x.revision='f'.repeat(64);
   return route.fulfill({json:{...x,items:events}})
  }
  if(kind==='history'){
   const id=params.get('task_id');
   if(id!==A)errors.push('unexpected history '+id);
   const items=Array.from({length:a.count},(_,i)=>({time:stamp,stage:'开发中',text:'合成历史正文'+i}));
   return route.fulfill({json:{...x,section,total:items.length,items}})
  }
  if(fault==='denied'||fault==='failure')return route.fulfill({status:fault==='denied'?403:503,body:''});
  // NaN cannot be encoded as a JSON number. Exercise invalid JSON separately from a valid null field.
  if(fault==='NaN')return route.fulfill({contentType:'application/json',body:JSON.stringify(x).replace(/"history_count":\d+/,'"history_count":NaN')});
  if(fault==='partial')x.total_tasks++;
  if(fault==='nonfinite')return route.fulfill({contentType:'application/json',body:JSON.stringify(x).replace(/"history_count":\d+/,'"history_count":1e400')});
  if(fault==='split'){
   const i=second?1:0;
   x.snapshot.tasks=[x.snapshot.tasks[i]];x.constraints=[x.constraints[i]];
   x.start_requests=x.start_requests.filter(r=>r.task_id===x.snapshot.tasks[0].id);
   x.next_cursor=second?null:'next'
  }
  return route.fulfill({json:x})
 });
 const full=['board','events','observation'];
 function reads(expected=[],tag='unexpected read'){
  assert.deepEqual(requests.splice(0),expected,tag);
  assert.deepEqual(errors,[])
 }
 const audit=()=>page.evaluate(()=>[location.href,history.length,history.state,JSON.stringify(localStorage),JSON.stringify(sessionStorage),window.storageAudit]);
 const settled=()=>page.waitForFunction(()=>document.querySelector('#refresh')?.getAttribute('aria-busy')!=='true');
 async function start(){
  await page.goto(url);
  await q('#connection').filter({hasText:'已同步'}).waitFor({state:'attached'});
  await settled();reads(full,'initial reads');
  assert.ok((await flow.innerText()).includes(a.name))
 }
 function requireUI(ok,tag,actual){
  if(!ok){issues.push(tag);console.error('FAIL',tag,JSON.stringify(actual))}
 }
 // Inspect visible copy, not a private state variable or a product-specific test selector.
 async function expectDelta(n,tag,geometry=false){
  const result=await page.evaluate(({geometry})=>{
   const text='本次查看期间',compact=s=>s.replace(/\s/g,'');
   const body=compact(document.body.innerText);
   const count=body.split(text).length-1;
   const candidates=[...document.querySelectorAll('#overviewSection *')].filter(el=>
    el.getClientRects().length&&el.textContent.includes(text)&&![...el.children].some(c=>c.textContent.includes(text)));
   const el=candidates[0];
   const info={count,warning:body.includes('记录变化不代表正在运行'),overflow:document.documentElement.scrollWidth-innerWidth};
   if(!el)return info;
   const box=el.getBoundingClientRect(),style=getComputedStyle(el);
   const marker=document.querySelector('#projectFlowList'),heading=document.querySelector('.flow-heading');
   const nearby=heading?.contains(el)||!!(heading?.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING&&
    el.compareDocumentPosition(marker)&Node.DOCUMENT_POSITION_FOLLOWING);
   const attrs=[el,...el.querySelectorAll('*')].flatMap(e=>['title','aria-label','data-id','data-task-id'].map(k=>e.getAttribute(k)||''));
   const leak=compact(el.textContent)!==compact(el.innerText)||attrs.some(v=>/PRIVATE-A|合成|设备甲|设备乙|2026-|同名项目/i.test(v));
   Object.assign(info,{copy:compact(el.innerText),nearby,leak,quiet:!el.querySelector('button,a,img,svg,time')&&
    style.animationName==='none'&&style.visibility==='visible'&&Number(style.opacity)>0});
   if(geometry){
    el.scrollIntoView({block:'center',behavior:'instant'});
    const r=el.getBoundingClientRect(),node=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    info.fits=box.width>0&&box.height>0&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&
     el.scrollWidth<=el.clientWidth+1&&!!node&&el.contains(node)
   }
   return info
  },{geometry});
  const expected='本次查看期间，'+n+'项可见任务的历史记录数增加。记录变化不代表正在运行。';
  requireUI(n===0?result.count===0&&!result.warning:
   result.count===1&&result.copy===expected&&result.nearby&&!result.leak&&result.quiet,tag+' expected '+n,result);
  if(geometry)requireUI(result.overflow<=1&&result.fits,tag+' visible without overflow',result);
  console.log(tag,'expected',n,'visible',result.copy||'-')
 }
 async function eventsUI(empty){
  const header=await q('#overviewEvents').evaluate(n=>{
   const text=[];
   for(let el=n.previousElementSibling;el&&el.id!=='projectFlowList';el=el.previousElementSibling){
    text.unshift(el.innerText);
    if(el.matches('h2')||el.querySelector('h2'))break
   }
   return text.join(' ')
  });
  const list=await q('#overviewEvents').innerText();
  const copy=header+' '+list;
  requireUI(await q('#overviewSection').getByRole('heading',{name:'项目事件',exact:true}).isVisible()&&!header.includes('近期动态'),'project events heading',header);
  requireUI(/单独登记/.test(copy)&&/详情/.test(copy)&&/回合轨迹/.test(copy),'event guidance',copy);
  if(empty)requireUI(/暂无.*事件|尚无.*事件|没有.*事件/.test(list),'empty project events',list);
  else assert.match(list,/合成项目事件/);
  assert.doesNotMatch(list,/合成历史正文|合成标题/)
 }
 async function poll(n,tag,{advance=true,expected=full,connection='已同步'}={}){
  reads();const before=await audit();
  if(advance)sequence++;
  await page.evaluate(()=>refresh());
  reads(expected,tag);
  assert.deepEqual(await audit(),before,tag+' URL, history or storage changed');
  assert.equal(await q('#connection').textContent(),connection,tag);
  await expectDelta(n,tag)
 }
 const same=(n,tag)=>poll(n,tag,{advance:false});
 async function held(kind,n,tag,action){
  reads();sequence++;
  const reached=Promise.withResolvers(),resume=Promise.withResolvers();
  gate={kind,signal:reached.resolve,wait:resume.promise};
  const pending=page.evaluate(()=>refresh());
  try{
   await Promise.race([reached.promise,pending.then(()=>{throw Error(tag+' did not pause at '+kind)})]);
   await action()
  }finally{gate=null;resume.resolve();await pending}
  reads(kind==='second'?['board',...full]:full,tag);
  assert.equal(await q('#connection').textContent(),'已同步');
  await expectDelta(n,tag)
 }
 const change=(selector,value)=>q(selector).selectOption(value);
 const mode=name=>q('[data-flow-view='+name+']').click();
 const category=name=>q('[data-category='+name+']').click();
 const key=scope=>JSON.stringify([scope,project]);
 const lookup=text=>fillSearch(page,search,text);
 const show=async visible=>{
  await page.evaluate(visible=>{
   Object.defineProperties(document,{
    visibilityState:{configurable:true,value:visible?'visible':'hidden'},
    hidden:{configurable:true,value:!visible}
   });
   document.dispatchEvent(new Event('visibilitychange'))
  },visible);
  if(visible){await settled();reads(full,'visible refresh')}
 };
 await start();await expectDelta(0,'initial');await eventsUI(true);
 const firstAudit=await audit();
 assert.deepEqual(firstAudit.at(-1),[]);
 events=[{scope:'personal',project,time:stamp,text:'合成项目事件'}];
 await poll(0,'event only');await eventsUI(false);
 device_status={checked_at:new Date().toISOString(),devices:{设备甲:'online'},access:{设备甲:'ineligible'}};
 await same(0,'device only');
 receipts=[{task_id:B,requested_at:stamp}];await same(0,'receipt only');
 await same(0,'identical poll');
 await q('#refresh').click();await settled();reads(full,'manual refresh');
 await expectDelta(0,'manual refresh without changes');
 await search.focus();
 a.count=7;await poll(1,'A 5 to 7');
 assert.ok(await search.evaluate(n=>n===document.activeElement));
 await expectDelta(1,'desktop',true);
 a.count=9;await poll(1,'A 7 to 9');
 await same(1,'unchanged revision');
 await page.evaluate(()=>{renderOverview(data);renderOverview(data)});
 await expectDelta(1,'ordinary repaint');reads();
 b.count++;fault='split';
 await held('second',2,'case-sensitive B, identical project in work',()=>expectDelta(1,'partial page cannot contribute'));
 fault='';
 await held('observation',2,'same generation after provisional hiding',()=>expectDelta(0,'authority withdrawn'));
 a.count++;await held('observation',2,'A still counts once',()=>expectDelta(0,'new record not yet final'));
 await page.setViewportSize({width:320,height:568});
 await page.evaluate(async()=>{document.documentElement.style.zoom='2';await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
 await expectDelta(2,'320 at 200%',true);
 const overflow=await page.evaluate(()=>[...document.querySelectorAll('body button')].filter(n=>n.getBoundingClientRect().right>innerWidth+1&&n.offsetWidth)
  .map(n=>[n.dataset.flowView||n.className,n.getBoundingClientRect().right]));
 if(overflow.length)console.log('narrow overflow diagnostic',overflow);

 await page.evaluate(()=>document.documentElement.style.zoom='');
 await page.setViewportSize({width:1366,height:900});
 assert.deepEqual(await audit(),firstAudit);
 a.count=8;await poll(1,'decrease removes A despite positive net change');
 b.count=0;await poll(0,'decrease to zero');
 b.count=1;await poll(1,'zero is a valid baseline');
 b.archived=true;b.count++;await poll(0,'archived work project');
 assert.ok(!(await flow.innerText()).includes(b.name));
 assert.ok((await flow.innerText()).includes(a.name));
 b.archived=false;b.count++;await poll(0,'archive restore');
 b.count++;await poll(1,'second observation after restore');
 const c=task('NEW','personal','设备丙',90);
 rows.push(c);await poll(1,'new ID');
 c.count++;await poll(2,'new ID second frame');
 rows.pop();await poll(1,'ID removed');
 b.scope='personal';b.count++;await poll(0,'scope migration');
 b.count++;await poll(1,'new scope increase');
 a.count++;await poll(2,'exact IDs remain distinct in same scope and project');
 a.count--;await poll(1,'decrease A only');
 b.project='迁移';b.count++;await poll(0,'project migration');
 b.count++;await poll(1,'new project increase');
 b.project='设备与维护';b.count++;await poll(0,'maintenance migration');
 b.count++;await poll(1,'maintenance history increase');
 b.project=project;b.scope='work';b.count++;await poll(0,'return to former identity');

 // Unknown identity, invalid counts and downward corrections invalidate only that contribution.
 for(const [field,bad] of [['scope',null],['scope','unknown'],['project',''],['project',null],
  ['count',-1],['count',null],['count','9'],['count',1.25],['count',Number.MAX_SAFE_INTEGER+1],['count',undefined]]){
  const label=field+'='+String(bad),old=a[field];
  a.count++;await poll(1,label+' precondition');
  a[field]=bad;await poll(0,label+' rejected');
  if(field!=='count'){a.count++;await poll(0,label+' increase ignored')}
  a[field]=field==='count'?old+5:old;
  await poll(0,label+' valid again')
 }
 a.count++;await poll(1,'before non-finite value');
 fault='nonfinite';await poll(0,'non-finite number rejected');
 fault='';a.count++;await poll(0,'baseline after non-finite number');
 a.count++;await poll(1,'before generation replacement');
 generation='new';a.count++;await poll(0,'generation replaced');
 a.count++;await poll(1,'within new generation');
 events=[];await poll(1,'existing hint retained across event removal');
 await eventsUI(true);
 // No hint survives a change of user context. Establish a clean poll before advancing.
 const resetCase=async(tag,act)=>{
  await act();await expectDelta(0,tag+' reset');reads();
  await same(0,tag+' first stable poll');
  a.count++;await poll(1,tag+' later change')
 };
 await resetCase('project',()=>change('#flowProject',key('personal')));
 assert.ok(!(await flow.innerText()).includes(b.name));
 b.count++;await poll(1,'outside selected project');
 await resetCase('clear filters',()=>q('#flowReset').click());
 await resetCase('stage',()=>change('#flowStage','working'));
 a.status='queued';a.count++;await poll(0,'left filtered set');
 assert.ok(!(await flow.innerText()).includes(a.name));
 a.status='working';a.count++;await poll(0,'returned to filtered set');
 a.count++;await poll(1,'change after re-entry');
 await resetCase('device',()=>change('#flowDevice','设备甲'));
 await resetCase('assignment',()=>q('#assignmentLegend button[data-device="设备甲"]').click());
 await resetCase('assignment clear',()=>q('#assignmentClear').click());
 await resetCase('search',()=>lookup('合成标题'));
 await resetCase('search clear',()=>lookup(''));
 await resetCase('flow view',()=>mode('status'));
 await resetCase('dependency view',()=>mode('dependency'));
 await resetCase('reset stage',()=>q('#flowReset').click());
 // A filter changes and returns to its exact original value while the old board is in flight.
 a.count++;await held('board',0,'project ABA response',async()=>{
  await change('#flowProject',key('work'));await expectDelta(0,'switch to work');
  assert.ok(!(await flow.innerText()).includes(a.name));
  await change('#flowProject','');await expectDelta(0,'back to all before response')
 });
 await same(0,'post-race baseline');a.count++;await poll(1,'post-race new change');
 a.count++;await held('board',0,'search ABA response',async()=>{
  await lookup('合成标题');await lookup('');await expectDelta(0,'search cleared in flight')
 });
 await same(0,'post-search race baseline');a.count++;await poll(1,'new change after search');
 a.count++;await held('observation',0,'provisional view ABA response',async()=>{
  await mode('status');await mode('dependency')
 });
 await same(0,'post-view baseline');a.count++;await poll(1,'new change after view');
 a.count++;await held('board',0,'old request cannot populate new project',()=>change('#flowProject',key('personal')));
 await same(0,'project first frame');a.count++;await poll(1,'visible project only');
 await change('#flowProject','');await expectDelta(0,'back to unfiltered');
 await same(0,'unfiltered again');a.count++;await poll(1,'before visibility loss');
 await show(false);await expectDelta(0,'document hidden');reads();
 a.count++;sequence++;await show(true);await expectDelta(0,'document visible again');
 a.count++;await poll(1,'new change while visible');
 a.count++;await held('board',0,'response while hidden',()=>show(false));
 await show(true);await expectDelta(0,'visible after hidden response');
 a.count++;await poll(1,'before leaving overview');
 a.count++;await held('board',0,'category and scope ABA response',async()=>{
  await category('dev');
  await q('[data-focus=work]').click();await q('[data-focus=all]').click();
  await category('overview');await expectDelta(0,'returned while old request pending')
 });
 await same(0,'post-category baseline');a.count++;await poll(1,'after category race');
 // Scope controls are hidden in overview. Exercise the real workspace controls in development.
 await category('dev');await expectDelta(0,'left overview');
 await q('[data-focus=work]').click();await q('[data-focus=all]').click();
 a.count++;sequence++;await category('overview');await settled();reads(full,'return from development');
 await expectDelta(0,'overview restored');
 a.count++;await poll(1,'new change after return');
 await category('maintenance');await expectDelta(0,'maintenance');
 await category('overview');await settled();reads(full,'return from maintenance');
 await expectDelta(0,'category restoration');
 // A real click can still read detailed evidence, but the passive hint never fetches it.
 a.count=3;await poll(0,'small history fixture');
 await mode('family');await same(0,'family baseline');
 a.count++;await poll(1,'family increase without history fetch');
 const link=q('[data-family-id="'+A+'"] .family-link');
 await link.click();await q('#taskReader .history-list').getByText('合成历史正文0',{exact:true}).waitFor();
 reads(['history'],'explicit detail');
 await page.keyboard.press('Escape');
 assert.ok(await link.evaluate(n=>n===document.activeElement));
 await mode('trace');await expectDelta(0,'trace entry');await same(0,'trace baseline');
 a.count++;await poll(1,'trace increase without history fetch');
 const trace=q('[data-turn-id="'+A+'"]');
 await trace.locator('summary').click();
 await trace.locator('.turn-history-entry').filter({hasText:'合成历史正文0'}).waitFor();
 reads(['history'],'explicit trace');
 await trace.locator('summary').click();
 await expectDelta(1,'trace expansion does not affect count');
 await mode('dependency');await same(0,'after explicit history reads');
 const allowedWrites=[
  ['overview-flow','status'],['overview-flow','dependency'],['overview-flow','status'],['overview-flow','dependency'],
  ['category','dev'],['category','overview'],['category','dev'],['category','overview'],['category','maintenance'],['category','overview'],
  ['overview-flow','family'],['overview-flow','trace'],['overview-flow','dependency']
 ].map(([key,val])=>['local','setItem','dev-board-'+key+'-v1',val]);
 const auditAfter=await audit();
 assert.deepEqual(auditAfter.at(-1),allowedWrites,'only existing explicit view preferences');
 assert.deepEqual(auditAfter.slice(0,3),firstAudit.slice(0,3));
 assert.equal(auditAfter[4],firstAudit[4]);
 // Failures which end trust differ from the temporary withdrawal while awaiting observation.
 for(const [kind,expected,connection] of [
  ['stamp',full,'约束待核实'],['corrupt',full,'约束待核实'],
  ['event-race',['board','events'],'同步失败 · 只读'],
  ['partial',['board'],'同步失败 · 只读'],['NaN',['board'],'同步失败 · 只读'],['failure',['board'],'同步失败 · 只读']
 ]){
  a.count++;await poll(1,kind+' precondition');
  fault=kind;a.count++;await poll(0,kind+' unavailable',{expected,connection});
  fault='';a.count++;await poll(0,kind+' recovery')
 }
 a.count++;await poll(1,'before access loss');
 fault='denied';await page.evaluate(()=>refresh());
 reads(['board'],'revoked');
 assert.match(await q('body').innerText(),/访问权限已失效/);
 assert.equal(await q('#overviewSection').count(),0);
 await expectDelta(0,'revoked');
 // Flush any queued resize/draw callbacks after the DOM is revoked, before reloading.
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
 assert.deepEqual(await audit(),auditAfter);
 fault='';a.count++;sequence++;await start();await expectDelta(0,'reauthorized reload');
 a.count++;await poll(1,'new change after reload');
 reads();
 console.log('PASS request budgets, archive projection, detail/trace reads, focus, storage, URL and revoked DOM checks');
 console.log('record delta UI failures',issues.length);
 assert.deepEqual(issues,[]);
 console.log('PASS project event guidance and scoped history count increases')
}finally{await browser.close()}
