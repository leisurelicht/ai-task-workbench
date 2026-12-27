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
for(let i=0;i<12;i++)add('P'+i,'示例任务 '+i,'working','personal');
add('W','示例工具栏图标','deployed','work');
add('M','示例维护','working','personal','设备与维护');
add('A','示例申请','blocked','personal','演示项目',true);
const issued=new Date().toISOString();
Object.assign(constraints.at(-1),{scope:'personal',project:'演示项目',approval_review:false,approval:{
 state:'pending',decision:null,scope:'personal',project:'演示项目',request_id:issued+'/A',
 request:{stage:'需要你确认',time:issued,text:'请核对申请范围'},entry:null}});
add('AR','示例授权待核实','blocked','personal','演示项目',true);
add('Q','示例长标题'+ '任务看板的移动端交互与显示效果检查'.repeat(3),'queued','personal');
constraints.at(-1).display_markers=[];
add('E','示例优化','review','personal');
constraints.at(-1).display_markers[0].text='improvement';
const board={format:2,persisted:true,constraints_persisted:true,receipt_revision:0,start_requests:[],
 updated_at:issued,generation:'demo',revision:'a'.repeat(64),total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,
 snapshot:{project:'演示项目',updated_at:issued,tasks,events:[]},constraints,items:[],focus:'personal'};
async function check(browser,width){
 const fixture=structuredClone(board);
 const mobile=width<600,height=width===320?568:mobile?844:820,errors=[];
 const page=await browser.newPage({viewport:{width,height},...viewportOptions(mobile),serviceWorkers:'block'});
 page.setDefaultTimeout(3500);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()==='GET'&&u.origin+'/'===base){
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/v2/board')return route.fulfill({json:fixture});
   if(u.pathname==='/api/v2/coordinator-observation')return route.fulfill({status:503,body:''})
  }
  errors.push(req.method()+' '+u.pathname);return route.abort()
 });
 const q=s=>page.locator(s),press=b=>mobile?b.tap():b.click(),esc=()=>page.keyboard.press('Escape');
 const close=q('#taskReader .reader-close'),reader=q('#taskReader'),search=q('#flowSearch');
 const family=id=>q('[data-family-id="'+id+'"] .family-link');
 const state=()=>page.evaluate(()=>[location.href,history.length,scrollX,scrollY,document.querySelector('#flowSearch').value,
  document.querySelector('[data-flow-view][aria-pressed=true]').dataset.flowView,localStorage.getItem('dev-board-category-v1'),
  document.body.classList.contains('overview-mode')]);
 const shot=async name=>{
  if(!output)return;
  if(mobile)await page.waitForTimeout(300);
  await page.screenshot({path:output+'/overview-'+width+'-'+name+'.png'})
 };
 await page.goto(base+'?view=dev');
 await page.goto(base+'?view=overview');
 await press(q('[data-flow-view=family]'));await family('W').waitFor();
 await fillSearch(page,search,'示例');
 assert.equal(await q('[data-approval-id=AR]').count(),0);
 async function roundTrip(opener,mode,photo=false){
  await opener.evaluate(n=>n.scrollIntoView({behavior:'instant',block:'center'}));
  if(mode==='keyboard')await opener.focus();
  const before=await state();
  if(photo)assert.ok(before[3]>0);
  if(mode==='keyboard')await page.keyboard.press('Enter');else await press(opener);
  await reader.waitFor();
  assert.deepEqual(await state(),before);
  assert.equal(await close.innerText(),'关闭');
  assert.equal(await reader.getByRole('button',{name:'关闭',exact:true}).count(),1);
  assert.equal(await reader.locator('.reader-foot').count(),0);
  assert.ok(await close.evaluate(n=>n===document.activeElement));
  const outline=()=>close.evaluate(n=>getComputedStyle(n).outlineStyle);
  if(mode==='keyboard')assert.notEqual(await outline(),'none');
  else assert.equal(await outline(),'none');
  assert.ok(await reader.evaluate(n=>[document.documentElement,n,n.querySelector('.reader-body')].every(e=>e.scrollWidth<=e.clientWidth)));
  if(photo){
   await shot('open');
   await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
   assert.notEqual(await outline(),'none');
  }
  if(mode==='keyboard')await esc();
  else if(mode==='mask')await page.mouse.click(3,3);
  else await press(close);
  await reader.waitFor({state:'detached'});
  assert.deepEqual(await state(),before);
  assert.ok(await opener.evaluate(n=>n===document.activeElement));
  if(photo)await shot('closed')
 }
 for(const id of ['Q','E','M','A']){
  await press(family(id));
  const locate=reader.locator('.reader-tags .reader-locate');
  assert.equal(await locate.innerText(),id==='A'?'定位待处理':'定位任务');
  assert.equal(await reader.locator('.reader-nav').count(),1);
  assert.ok(await locate.evaluate(btn=>{
   const tags=btn.parentElement,box=btn.getBoundingClientRect(),title=document.querySelector('#readerName');
   return Math.abs(box.right-tags.getBoundingClientRect().right)<1&&tags.scrollWidth<=tags.clientWidth&&
    title.getBoundingClientRect().right<=document.querySelector('.reader-close').getBoundingClientRect().left&&
    title.clientHeight<=parseFloat(getComputedStyle(title).lineHeight)+1&&
    [...tags.children].every(e=>Math.abs(e.getBoundingClientRect().y+e.offsetHeight/2-box.y-box.height/2)<1);
  }),width+' '+id);
  if(id==='Q'){
   await shot('queued');
   await page.keyboard.press('Tab');await page.keyboard.press('Tab');
   assert.ok(await locate.evaluate(b=>b.matches(':focus-visible')&&getComputedStyle(b).outlineStyle!=='none'));
  }
  await esc();
 }
 await roundTrip(family('W'),'click',true);
 await roundTrip(family('W'),'keyboard');
 await roundTrip(family('P9'),'mask');
 await roundTrip(family('M'),'click');
 await press(family('A'));assert.equal(await reader.locator('.reader-nav').innerText(),'定位待处理');await esc();
 await press(q('[data-flow-view=dependency]'));
 await roundTrip(q('[data-causal-id="P0"]').first(),'click');
 await press(q('[data-flow-view=status]'));
 const card=q('.flow-task[data-task-id="P0"]');
 await roundTrip(card,'click');
 // A view change can itself require repaint. Establish a stable frame first.
 const poll=async()=> {
  const [response]=await Promise.all([
   page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v2/board'),
   page.evaluate(()=>refresh())
  ]);
  assert.equal((await response.json()).revision,fixture.revision);
  assert.equal(await q('#connection').textContent(),'已同步');
 };
 await poll();
 await press(card);
 const old=await card.elementHandle(),fields=await reader.locator('.reader-fields').elementHandle();
 await poll();
 assert.ok(await old.evaluate(n=>n.isConnected));
 assert.ok(await fields.evaluate(n=>n.isConnected));
 assert.ok(await close.evaluate(n=>n===document.activeElement));
 fixture.revision='b'.repeat(64);
 fixture.snapshot.tasks[0].name='示例任务 0 更新';
 await poll();
 await page.waitForFunction(n=>!n.isConnected,old);
 assert.equal(await reader.locator('#readerName').innerText(),fixture.snapshot.tasks[0].name);
 const updated=await card.elementHandle();
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await page.waitForFunction(n=>!n.isConnected,updated);
 await esc();await reader.waitFor({state:'detached'});assert.ok(await card.evaluate(n=>n===document.activeElement));
 await page.goBack();assert.equal(page.url(),base+'?view=dev');
 await page.goForward();assert.equal(page.url(),base+'?view=overview');
 await press(q('[data-flow-view=family]'));await press(family('W'));
 await press(reader.getByText('定位任务',{exact:true}));
 assert.match(page.url(),/view=dev/);assert.equal(await reader.count(),0);
 await press(q('[data-category=overview]'));await press(family('A'));
 await press(reader.getByText('定位待处理',{exact:true}));
 await q('[data-approval-id="A"].spotlight').waitFor();
 assert.equal(await reader.count(),0);
 assert.deepEqual(errors,[]);await page.close();console.log(width,'overview reader passed')
}
const browser=await launchBrowser();
try{for(const width of [1366,390,320])await check(browser,width)}finally{await browser.close()}
