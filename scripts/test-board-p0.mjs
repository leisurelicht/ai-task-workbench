// One isolated browser, one page. No site or external network traffic.
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import {launchBrowser} from './launch-browser.mjs';
const html=await (await worker.fetch(new Request('https://fixture.invalid/'),{})).text();
const stamp=new Date().toISOString(),tasks=[],constraints=[];
function add(id,scope,status,project='同名',fields={}){
 tasks.push({id,name:id+' 合成标题'.repeat(32),scope,status,project,device:'设备甲',summary:'摘要',next:'下一步',blocker:'',commit:'',model:''});
 constraints.push({task_id:id,scope,project,blocked:false,approval_review:false,parent_id:null,parent_version:1,history_count:0,display_markers:[],...fields})
}
add('A','work','queued');add('a','personal','working');add('U',null,'queued');
add('D','work','queued','同名',{dependency:{text:'["a"]'}});
add('X','work','blocked','同名',{blocked:true,approval_review:true});
add('P','personal','blocked','同名',{blocked:true});
tasks.at(-1).blocker='请你确认范围';
add('OPS','personal','queued','设备与维护');
add('OPS2','work','queued','设备与维护');
for(let i=0;i<7;i++)add('M'+i,'work','merged');
const board={format:2,generation:'fixture',revision:'a'.repeat(64),updated_at:stamp,focus:'all',persisted:true,constraints_persisted:true,receipt_revision:0,start_requests:[],
 total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,items:[],constraints,
 snapshot:{updated_at:stamp,project:'同名',headline:'合成',tasks,events:[]},
 device_status:{devices:{设备甲:'online',设备乙:'unknown'},access:{设备甲:'ineligible'},checked_at:stamp}};
const browser=await launchBrowser();
try{
 const page=await browser.newPage({hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
 page.setDefaultTimeout(4000);
 const errors=[],writes=[],queries=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 let failure=0,release,aborted=false;
 await page.addInitScript(()=>{
  localStorage.setItem('dev-board-project-v1',JSON.stringify({all:'同名'}));
  window.writes=[];const set=Storage.prototype.setItem;
  Storage.prototype.setItem=function(...args){window.writes.push(args[0]);return set.apply(this,args)};
  const request=window.fetch;
  window.fetch=(url,options)=>{
   if(String(url).includes('cursor=next'))options.signal.addEventListener('abort',()=>window.cancelled=true);
   return request(url,options)
  }
 });
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),q=url.searchParams.get('search');
  if(url.origin!=='https://fixture.invalid')return route.abort();
  if(req.method()!=='GET')writes.push(url.pathname);
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(url.pathname==='/api/v2/focus'){board.focus=req.postDataJSON().focus;return route.fulfill({json:{focus:board.focus}})}
  if(url.pathname!=='/api/v2/board')return route.fulfill({status:404});
  if(q)queries.push(q);
  if(q==='旧结果')return route.fulfill({json:{...board,generation:'old'}});
  if(q==='拒绝')return route.fulfill({status:403});
  if(q==='分页'){
   if(url.searchParams.has('cursor')){
    await new Promise(r=>release=r);return route.fulfill({json:board}).catch(()=>{})
   }
   return route.fulfill({json:{...board,next_cursor:'next'}})
  }
  if(failure===1)return route.abort();
  if(failure===2){await new Promise(r=>release=r);return route.abort().catch(()=>{})}
  return route.fulfill({json:board})
 });
 await page.goto('https://fixture.invalid/?view=dev');
 const $=s=>page.locator(s),run=fn=>page.evaluate(fn);
 await $('#connection').getByText('已同步').waitFor({state:'attached'});
 assert.equal(await run(()=>activeProject()),'');
 assert.equal(await run(()=>projectGroups().size),3);
 assert.equal(await run(()=>decisionItems.size),1);
 assert.equal(await run(()=>blockerGroups().flatMap(g=>g[1]).some(t=>t.id==='P')),false);
 const guard=constraints.find(g=>g.task_id==='P'),original=structuredClone(guard);
 guard.approval={state:'pending',scope:guard.scope,project:guard.project,request_id:'fixture',
  request:{stage:'需要你确认',time:stamp,text:'合成审批内容'}};
 guard.approval_code='APR-'+'A'.repeat(24);
 await run(()=>el('approvalToggle').click());
 const pending=$('[data-approval-id="P"]');
 for(const flag of ['invalid','dependency_review','cycle']){
  guard[flag]=true;await run(()=>refresh());
  assert.equal(await $('#approvalCount').textContent(),'1');
  assert.equal(await pending.count(),1);
  assert.match(await pending.getAttribute('aria-label'),/授权待核实.*前置关系异常，不可提交/);
  assert.doesNotMatch(await $('#approvalZone').innerText(),/等你处理|APR-|合成审批内容|复制/);
  assert.equal(await pending.locator('a,button').count(),1);
  assert.ok(await run(()=>!canStart(taskById('P'))&&!cardFor('P')&&!blockerGroups().flatMap(g=>g[1]).some(t=>t.id==='P')));
  await pending.locator('[data-approval-control=detail]').click();
  assert.match(await $('#taskReader').innerText(),/前置关系异常，不可提交/);
  assert.equal(await $('#taskReader .approval-command,#taskReader .approval-copy,#taskReader .approval-action,#taskReader button.reader-id,#taskReader button.reader-full-id').count(),0);
  await $('#taskReader .reader-close').click();delete guard[flag]
 }
 await run(()=>refresh());
 assert.equal(await pending.locator('.approval-command').count(),1);
 assert.equal(await pending.locator('.approval-copy').count(),1);
 constraints[constraints.indexOf(guard)]=original;
 await run(async()=>{await refresh();el('approvalToggle').click()});
 assert.equal(await run(()=>canStart(taskById('U'))),false);
 assert.equal(await run(()=>decisionItem(taskById('X'),Date.now())),null);
 assert.equal(await run(()=>done(taskById('M1'))&&!deliveryEvidence(taskById('M1'))&&flowExecution()==='待核实'&&receiptLabel(taskById('M1'))==='未记录'),true);
 assert.match(await $('#deviceCount').textContent(),/已核 1 · 待核 1/);
 assert.equal(await $('#foregroundState').textContent(),'在线');
 assert.match(await $('#devicePanel').textContent(),/不可用于任务/);
 await run(()=>{for(const scope of ['personal','all','work'])document.querySelector('[data-focus='+scope+']').click()});
 assert.equal(await run(()=>scoped().some(t=>t.id==='U')||canStart(taskById('D'))),false);
 assert.equal(await run(()=>canStart(taskById('A'))),true);
 assert.equal(await run(()=>taskDependencyState(taskById('D')).items[0].target.id),'a');
 assert.deepEqual(await run(()=>window.writes),[]);assert.deepEqual(writes,[]);
 await run(()=>chooseFocus('all'));assert.deepEqual(writes,['/api/v2/focus']);
 const layout=async selector=>{
  const result=await page.evaluate(selector=>{
   const title=document.querySelector(selector);title.focus();
   const box=title.getBoundingClientRect(),grip=title.closest('.dev-title-row').querySelector('.grip');
   return [getComputedStyle(title).whiteSpace,box.height>=44,box.width>0,title.scrollWidth>title.clientWidth,!grip||box.right<=grip.getBoundingClientRect().left,document.documentElement.scrollWidth<=innerWidth+1]
  },selector);
  assert.deepEqual(result,['nowrap',true,true,true,true,true],selector+' '+JSON.stringify(page.viewportSize()))
 };
 for(const width of [320,375,390,768,1024,1280,1440]){
  await page.setViewportSize({width,height:880});
  await layout('[data-id="A"] .task-title');
  await layout('.delivered-card .task-title');
  await run(()=>switchView('archive'));await layout('#archiveCards .task-title');await run(()=>switchView('board'));
  await run(()=>el('catOps').click());await layout('.maintenance-board .task-title');await run(()=>el('catDev').click())
 }
 for(const width of [320,375,390,768,1024,1280,1440]){
  await page.setViewportSize({width,height:880});
  await run(()=>document.documentElement.style.zoom='200%');
  assert.ok(await run(()=>[...document.querySelectorAll('#board .task-title')].filter(n=>n.offsetWidth).every(n=>{
   const r=n.getBoundingClientRect(),grip=n.closest('.dev-title-row').querySelector('.grip');
   return getComputedStyle(n).whiteSpace==='nowrap'&&(!grip||r.right<=grip.getBoundingClientRect().left||r.bottom<=grip.getBoundingClientRect().top)
  })&&cardFor('A').querySelector('.task-title').offsetWidth>0),'200% title at '+width);
  await run(()=>document.documentElement.style.zoom='')
 }
 await run(()=>el('catOverview').click());await page.waitForFunction(()=>!busy);
 assert.equal(await $('.maintenance-flow').count(),2);
 await run(()=>el('catDev').click());
 await run(()=>{const b=cardFor('A').querySelector('.task-title');b.click()});
 const detail=$('#taskReader');
 const basic=await detail.innerText();
 assert.match(basic,/阶段\s*待排期/);
 assert.doesNotMatch(basic,/启动回执|执行状态|交付证据|模型|返工关系|任务记载/);
 assert.equal(await detail.locator('.reader-action,.task-records,.reader-role-evidence:visible').count(),0);
 await $('#taskReader .reader-close').click();
 // Only a projected delivery marker is evidence. A receipt alone never proves execution.
 const delivered={stage:'已交付',time:stamp,text:'合成交付'};
 Object.assign(tasks.find(t=>t.id==='M6'),{model:'synthetic-model',commit:'a'.repeat(40),status:'deployed'});
 constraints.find(g=>g.task_id==='M6').display_markers=[delivered];
 board.receipt_revision=1;
 board.start_requests=[{task_id:'M6',requested_at:stamp}];
 board.revision='b'.repeat(64);
 await run(()=>refresh());
 assert.deepEqual(await run(()=>['A','D','M6'].map(id=>canStart(taskById(id)))),[true,false,false]);
 await run(()=>cardFor('M6').querySelector('.task-title').click());
 const fields=await detail.locator('.reader-fields > div').evaluateAll(rows=>
  Object.fromEntries(rows.map(row=>[row.firstElementChild.textContent,row.lastElementChild.textContent])));
 assert.equal(fields['阶段'],'已部署');
 assert.equal(fields['启动回执'],'已收到请求');
 assert.equal(fields['执行状态'],'待核实');
 assert.equal(fields['模型'],'synthetic-model');
 assert.equal(fields['交付证据'],stamp);
 assert.ok((await detail.locator('.task-records').innerText()).includes('a'.repeat(40)));
 for(const label of ['阶段','启动回执','执行状态','交付证据'])assert.ok((await $('#taskReader').innerText()).includes(label));
 await $('#taskReader .reader-close').click();
 // Explicit cross-scope locate is distinct from closing the reader.
 await page.setViewportSize({width:1280,height:460});
 await run(()=>{
  browseScope('work');projectSelections.work=projectKeyOf(taskById('D'));
  workspaceFilters.device='设备甲';workspaceFilters.stage='queued';el('search').value='#D';render(data)
 });
 let visits=0;
 const sourceState=()=>run(()=>[viewFocus(),activeProject(),workspaceFilters.device,workspaceFilters.stage,el('search').value,scrollY]);
 for(const entry of ['.wait-key','.task-title','.task-open','.wait-key']){
  const selector='[data-id="D"] '+entry;
  await $(selector).evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));await $(selector).focus();
  const before=await sourceState();assert.ok(before.at(-1)>0);
  await page.keyboard.press('Enter');
  if(entry==='.wait-key')await $('#wait-list .wait-target').press('Enter');
  else await $('#taskReader [data-related-id="a"]').press('Enter');
  await $('#taskReader .reader-locate').press('Enter');
  assert.equal(await run(()=>viewFocus()),'personal');
  const removed=++visits===4;
  if(removed){constraints.find(g=>g.task_id==='D').dependency=null;await run(()=>refresh())}
  await $('#returnSource').press('Enter');
  const focused=await run(()=>[document.activeElement.tagName,document.activeElement.className,document.activeElement.closest('.card')?.dataset.id]);
  console.log('return',entry,before,await sourceState(),focused);
  assert.deepEqual(await sourceState(),before);
  assert.ok(await $(removed?'[data-id="D"] .task-title':selector).evaluate(n=>n===document.activeElement));
  assert.equal(await $('#wait-list').count(),0)
 }
 await run(()=>{resetWorkspace();browseScope('all');el('search').value='';render(data)});
 await page.setViewportSize({width:1440,height:880});
 await run(()=>{el('search').value='旧结果';return findJournal()});
 assert.equal(await run(()=>historyMatches.size),0);
 queries.length=0;
 await run(()=>{el('search').value='#A';renderBoard();jumpToTask(taskById('OPS'));el('returnSource').click()});
 assert.equal(await $('#search').inputValue(),'#A');assert.equal(await $('#board .card').count(),1);
 await run(()=>{const s=el('search');s.dispatchEvent(new CompositionEvent('compositionstart'));s.value='分页';s.dispatchEvent(new InputEvent('input',{isComposing:true}))});
 await page.waitForTimeout(300);assert.deepEqual(queries,[]);
 await run(()=>el('search').dispatchEvent(new CompositionEvent('compositionend')));

 for(let i=0;i<40&&!release;i++)await page.waitForTimeout(25);
 assert.ok(release);await $('#search').fill('#A');aborted=await run(()=>window.cancelled);release();release=null;
 assert.ok(aborted);await page.waitForTimeout(300);assert.equal(await $('#board .card').count(),1);
 assert.ok(await run(async()=>{const b=cardFor('A').querySelector('.task-title');b.focus();const y=scrollY;await refresh();return b.isConnected&&document.activeElement===b&&scrollY===y}));
 constraints[0].blocked=true;await run(()=>refresh());assert.equal(await $('.grip').count(),0);
 assert.ok(await run(()=>document.activeElement.classList.contains('task-title')));
 await run(async()=>{const read=refresh();el('search').focus();await read});
 assert.equal(await run(()=>document.activeElement.id),'search');
 tasks.find(t=>t.id==='P').blocker='请你确认。有效至 '+new Date(Date.now()+750).toISOString();
 await run(()=>refresh());assert.equal(await run(()=>decisionItems.size),1);
 await page.waitForFunction(()=>decisionItems.size===0);
 failure=1;await run(()=>refresh());assert.equal(await run(()=>!!data&&!constraintsReady&&!canStart(taskById('A'))),true);
 failure=0;await run(()=>refresh());
 failure=2;await run(()=>{void refresh()});
 for(let i=0;i<40&&!release;i++)await page.waitForTimeout(25);
 assert.ok(release);await $('#search').fill('拒绝');await page.waitForFunction(()=>revoked);release();
 await page.waitForFunction(()=>!busy);
 assert.match(await $('body').innerText(),/访问权限已失效/);assert.equal(await run(()=>data),null);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,['/api/v2/focus']);
 console.log('PASS P0 synthetic page, scope, safety, layout, IME, cancellation, refresh, expiry and denial')
}finally{await browser.close()}
