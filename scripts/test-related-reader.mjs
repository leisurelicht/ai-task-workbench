import {fillSearch} from './fixture-search.mjs';
import {launchBrowser,viewportOptions} from './launch-browser.mjs';
// Real Worker HTML with synthetic GET responses only. No live board or accounts.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import worker from '../worker/index.js';
const output=process.env.SCREENSHOTS;
if(output)await mkdir(output,{recursive:true});
const base='https://fixture.invalid/';
const html=await (await worker.fetch(new Request(base),{})).text();
const tasks=[],constraints=[];
function add(id,name,status,scope,project='演示项目',approval=false){
 tasks.push({id,name,status,scope,project,device:'演示设备',summary:'仅供本地预览的合成记录。',next:'核对工具栏图标',test:'检查深色模式下的显示效果。'});
 constraints.push({task_id:id,parent_id:null,parent_version:1,blocked:approval,approval_review:approval,
  display_markers:[{stage:'任务分类',text:'feature'}],history_count:0});
}
add('P','示例开发循环','working','personal');
add('C','示例复审','review','personal');
add('R','示例返工','blocked','personal');
add('M','示例设备检查','working','personal','设备与维护');
add('V','示例验收记录','testing','personal');
constraints.at(-1).parent_id='C';
constraints[1].parent_id='P';constraints[2].parent_id='C';
constraints[2].dependency={text:'["M"]'};constraints[2].blocked=true;
for(let i=0;i<7;i++){
 add('D'+i,'示例交付 '+i,'deployed','personal');
 constraints.at(-1).parent_id='P'
}
const longName='示例很长的归档任务名称'+'LongUnbrokenName'.repeat(35);
tasks.at(-1).name=longName;
const board={format:2,persisted:true,constraints_persisted:true,receipt_revision:0,start_requests:[],
 updated_at:'2026-01-01T00:00:00Z',generation:'demo',revision:'a'.repeat(64),total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,
 snapshot:{project:'演示项目',updated_at:'2026-01-01T00:00:00Z',tasks,events:[]},constraints,items:[],focus:'personal'};
const focusResults=[];
async function check(browser,width){
 const fixture=structuredClone(board);
 let observation=null;
 const mobile=width<600,height=width===320?568:mobile?844:820,errors=[];
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',...viewportOptions(mobile),serviceWorkers:'block'});
 page.setDefaultTimeout(3500);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()==='GET'&&u.origin+'/'===base){
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/v2/board')return route.fulfill({json:fixture});
   if(u.pathname==='/api/v2/coordinator-observation')return route.fulfill(observation?{json:observation}:{status:503,body:''})
  }
  errors.push(req.method()+' '+u.pathname);return route.abort()
 });
 const q=s=>page.locator(s),press=b=>mobile?b.tap():b.click(),esc=()=>page.keyboard.press('Escape');
 const close=q('#taskReader .reader-close'),reader=q('#taskReader'),search=q('#flowSearch');
 const family=id=>q('[data-family-id="'+id+'"] .family-link');
 const related=id=>reader.locator('.related-link[data-related-id="'+id+'"]').first();
 const status=id=>q('[data-task-id="'+id+'"].flow-task');
 const mode=name=>press(q('[data-flow-view="'+name+'"]'));
 const start=async view=>{await page.goto(base+'?view='+view);await q('[data-category="'+view+'"][aria-pressed=true]').waitFor()};
 const state=()=>page.evaluate(()=>[location.href,history.length,scrollX,scrollY,document.querySelector('#flowSearch').value,
  document.querySelector('#search').value,document.querySelector('#archiveView').hidden,
  document.querySelector('[data-flow-view][aria-pressed=true]')?.dataset.flowView]);
 const shot=async name=>{
  if(!output)return;
  if(mobile)await page.waitForTimeout(300);
  await page.screenshot({path:output+'/related-'+width+'-'+name+'.png'})
 };
 let prior,opener;
 async function verify(id){
  await reader.waitFor();
  assert.equal(await reader.count(),1);
  assert.equal(await q('#readerName').innerText(),tasks.find(t=>t.id===id).name);
  assert.equal(await reader.getByRole('button',{name:'关闭',exact:true}).count(),1);
  assert.deepEqual(await state(),prior);
  assert.ok(await reader.evaluate(n=>[...n.querySelectorAll('.track-name')].every(e=>{
   const cs=getComputedStyle(e);
   return cs.textOverflow==='ellipsis'&&cs.whiteSpace==='nowrap'&&cs.animationName==='none'
  })));
  assert.ok(await reader.evaluate(n=>[document.documentElement,n,n.querySelector('.reader-body')].every(e=>e.scrollWidth<=e.clientWidth)))
 }
 async function open(b,id){
  opener=b;
  await b.evaluate(n=>n.scrollIntoView({behavior:'instant',block:'center'}));
  prior=await state();await press(b);await verify(id)
 }
 async function follow(id){await press(related(id));await verify(id)}
 async function back(id){await press(reader.locator('.reader-back'));await verify(id)}
 async function finish(){
  await esc();await reader.waitFor({state:'detached'});
  assert.deepEqual(await state(),prior);
  assert.ok(await opener.evaluate(n=>n===document.activeElement))
 }
 async function refresh(id){
  const old=await reader.locator('.reader-fields').elementHandle();
  fixture.revision=fixture.revision==='b'.repeat(64)?'a'.repeat(64):'b'.repeat(64);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(n=>!n.isConnected,old);
  await verify(id)
 }
 await start('overview');await mode('family');await fillSearch(page,search,'示例');
 const toggle=q('[data-family-id=P] .family-toggle');
 await press(toggle);assert.equal(await family('C').count(),0);await press(toggle);
 await open(family('C'),'C');
 const core=reader.locator('.track-current'),parent=reader.locator('.track-parent .track-node'),children=reader.locator('.track-children .track-node');
 assert.equal(await children.count(),2);
 assert.equal(await reader.locator('.traced').count(),0);
 const [a,b,c]=await Promise.all([parent.boundingBox(),core.boundingBox(),children.first().boundingBox()]);
 assert.ok(mobile?a.y<b.y&&b.y<c.y:a.x<b.x&&b.x<c.x);
 assert.equal(await reader.locator('.relations').count(),0);
 await shot('track');
 await page.keyboard.press('Tab');
 await parent.focus();
 assert.ok(await parent.evaluate(n=>n.matches(':focus-visible')&&getComputedStyle(n).outlineStyle!=='none'));
 await page.keyboard.press('Enter');await verify('P');
 assert.equal(await parent.count(),0);
 assert.equal(await children.count(),3);
 assert.equal(await reader.locator('.traced').getAttribute('data-related-id'),'C');
 await press(reader.locator('.track-more'));assert.equal(await children.count(),8);
 const long=related('D6');
 assert.ok(await long.locator('.track-name').evaluate(n=>n.scrollWidth>n.clientWidth));
 assert.ok((await long.getAttribute('title')).includes(longName));
 await follow('D6');
 assert.equal(await children.count(),0);
 assert.ok((await reader.locator('.reader-body').innerText()).includes(longName));
 await back('P');assert.equal(await children.count(),8);
 await press(reader.locator('.track-more'));assert.equal(await children.count(),3);
 assert.equal(await reader.locator('.traced').getAttribute('data-related-id'),'D6');
 await refresh('P');
 assert.equal(await reader.locator('.traced').getAttribute('data-related-id'),'D6');
 await reader.locator('.reader-body').evaluate(n=>n.scrollTop=0);
 await shot('many');await follow('C');await shot('via-parent');await follow('R');
 assert.match(await reader.innerText(),/返工关系.*待核实/);
 await shot('family');await follow('M');await refresh('M');
 assert.equal(await reader.locator('.reader-track').count(),0);
 assert.equal(await reader.locator('.reader-role-evidence').count(),0);
 assert.doesNotMatch(await reader.innerText(),/返工关系|复审 · 通过|验收 · 通过/);
 const waiting=reader.locator('.relations').filter({hasText:'等待此任务'});
 assert.equal(await waiting.locator('[data-related-id=R]').count(),1);
 assert.match(await waiting.innerText(),/示例返工/);
 await back('R');await back('C');await back('P');await back('C');
 assert.equal(await reader.locator('.reader-back').count(),0);
 await finish();
 await mode('status');await press(status('M'));
 await open(q('#statusRelations .after-list button').filter({hasText:'示例返工'}),'R');
 await follow('C');await follow('P');await refresh('P');await finish();
 await shot('status');
 await open(q('#statusRelations .relation-actions button').first(),'M');
 await follow('R');await finish();
 await start('dev');await open(q('[data-id=R] .task-open'),'R');
 await follow('M');await refresh('M');await back('R');await finish();
 await press(q('#blockerTab'));
 await open(q('#blockers .block-row').filter({hasText:'示例返工'}),'R');
 await follow('M');await refresh('M');await finish();
 await press(q('#archiveTab'));
 const archived=q('#archiveCards .task-open').first();
 const archiveId=await archived.evaluate(n=>n.closest('article').dataset.archiveId);
 await open(archived,archiveId);await follow('P');await follow('C');await follow('R');await follow('M');
 await refresh('M');await finish();
 await start('maintenance');await open(q('[data-id=M] .task-open'),'M');await follow('R');
 await refresh('R');await shot('maintenance');await back('M');await finish();
 if(width!==320){
  // One valid target C appears twice on R, as both parent and prerequisite.
  fixture.constraints.find(g=>g.task_id==='R').dependency={text:'["C"]'};
  fixture.revision='c'.repeat(64);
  const now=Date.now();
  const steps=['submit','reject'].map((result,i)=>({
   result,role:i?'review':'development',host:'local',session:String(i+1).repeat(12),
   checked_at:now-1,completed_at:now-3000+i,source:'codex-thread-turn',
   native_role:null,native_role_missing:'not_reported',summary:i?'review_rejected':'candidate_submitted'
  }));
  observation={generation:fixture.generation,revision:fixture.revision,updated_at:fixture.updated_at,
   receipt_revision:0,sequence:1,epoch_id:'f'.repeat(64),as_of:now,expires_at:now+60000,sessions:[],
   role_evidence:[{task_id:'R',scope:'personal',project:'演示项目',
    rounds:[{round:1,commit:'a'.repeat(40),tree:'b'.repeat(40),steps}]}]};
  await start('dev');
  const hit=b=>mobile?b.tap():b.press('Enter');
  for(const index of [0,1]){
   await hit(q('[data-id=R] .task-open'));
   const role=reader.locator('.reader-role-evidence');
   assert.match(await role.innerText(),/第 1 轮[\s\S]*复审 · 退回[\s\S]*已退回 · 后续候选待核实/);
   assert.doesNotMatch(await role.innerText(),/验收 · 通过/);
   const links=reader.locator('[data-related-id=C]');
   assert.deepEqual(await links.evaluateAll(nodes=>nodes.map(n=>n.closest('.reader-track')?'主任务':n.closest('.relations').querySelector('b').textContent)),['主任务','前置任务']);
   const target=links.nth(index);
   await target.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
   await target.focus();
   assert.ok(await target.evaluate(n=>n===document.activeElement));
   await hit(target);
   assert.equal(await q('#readerName').innerText(),'示例复审');
   await hit(reader.locator('.reader-back'));
   assert.equal(await q('#readerName').innerText(),'示例返工');
   const actual=await links.evaluateAll(nodes=>nodes.indexOf(document.activeElement));
   console.log(width,'return focus',index,actual);
   focusResults.push({width,index,actual});
   await hit(close);
  }
 }
 assert.deepEqual(errors,[]);await page.close();console.log(width,'family, status links, cross-category refresh, archive and back passed')
}
const browser=await launchBrowser();
try{
 for(const width of [1366,390,320])await check(browser,width);
 // Collect both input methods before failing so a desktop failure cannot skip mobile.
 for(const {width,index,actual} of focusResults)assert.equal(actual,index,width+' return to C entry '+index);
}finally{await browser.close()}
