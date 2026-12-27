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
for(let i=0;i<8;i++)add('M'+i,'示例维护 '+i,'working','personal','设备与维护');
for(let i=0;i<7;i++)add('C'+i,'示例完成 '+i,'complete','personal','设备与维护');
add('B','示例前置','blocked','personal','设备与维护');
Object.assign(constraints.at(-1),{dependency:{text:'["M3"]'},blocked:true});
add('A','示例申请','blocked','personal','设备与维护',true);
tasks[0].device='另一台设备';constraints[3].history_count=1;
const board={format:2,persisted:true,constraints_persisted:true,receipt_revision:0,start_requests:[],
 updated_at:'2026-01-01T00:00:00Z',generation:'demo',revision:'a'.repeat(64),total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,
 snapshot:{project:'演示项目',updated_at:'2026-01-01T00:00:00Z',tasks,events:[]},constraints,items:[],focus:'personal'};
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
   if(u.pathname==='/api/v2/board'){
    if(u.searchParams.get('section')==='history')return route.fulfill({json:{...fixture,items:[{stage:'处理中',time:'09:20',text:'已记录合成检查结果。'}]}});
    return route.fulfill({json:fixture})
   }
   if(u.pathname==='/api/v2/coordinator-observation')return route.fulfill({status:503,body:''})
  }
  errors.push(req.method()+' '+u.pathname);return route.abort()
 });
 const q=s=>page.locator(s),press=b=>mobile?b.tap():b.click(),esc=()=>page.keyboard.press('Escape');
 await page.goto(base+'?view=maintenance');
 const item=q('[data-id="M3"]'),reader=q('#taskReader'),close=q('.reader-close'),search=q('#search');
 await item.waitFor();
 assert.equal(await q('#board .card details,#archiveCards .card details,#board .grip').count(),0);
 const geom=()=>page.evaluate(()=>[location.href,scrollY,scrollX,history.length,document.querySelector('#search').value,
  document.querySelector('#devicePicker').value,document.querySelector('#archiveView').hidden,
  ...Array.from(document.querySelectorAll('#board .card,#archiveCards .card,#board .lane'),n=>[n.offsetTop,n.offsetHeight])]);
 const shot=async label=>{
  if(!output)return;
  if(mobile)await page.waitForTimeout(300);
  await page.screenshot({path:output+'/maintenance-'+width+'-'+label+'.png'})
 };
 async function checkOpener(trigger,mode,photo=false){
  await trigger.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
  if(mode==='keyboard')await trigger.focus();
  const before=await geom();
  if(photo)assert.ok(before[1]>0);
  if(mode==='keyboard')await page.keyboard.press('Enter');else await press(trigger);
  await reader.waitFor();
  assert.deepEqual(await geom(),before);
  assert.equal(await reader.locator('.reader-foot,.agent-count').count(),0);
  assert.equal(await reader.getByRole('button',{name:'关闭',exact:true}).count(),1);
  assert.equal(await close.innerText(),'关闭');
  assert.ok(await close.evaluate(n=>n===document.activeElement));
  assert.equal(await close.evaluate(n=>getComputedStyle(n).outlineStyle!=='none'),mode==='keyboard');
  const records=reader.locator('.task-records');
  assert.equal(await records.locator('h3').innerText(),'任务记载 · 历史参考');
  assert.equal(await records.locator('.reader-text').innerText(),'检查深色模式下的显示效果。');
  assert.equal(await records.locator('.reader-note').first().innerText(),'以下内容未核实属于当前轮次，不能据此判定本轮通过。');
  assert.match(await reader.locator('.reader-fields').innerText(),/执行状态\s*待核实/);
  assert.doesNotMatch(await reader.innerText(),/启动回执|交付证据|模型|验收 · 通过|会话角色与返工关系/);
  assert.ok(await reader.evaluate(n=>[document.documentElement,n,n.querySelector('.reader-body')].every(e=>e.scrollWidth<=e.clientWidth)));
  const rect=await reader.boundingBox();assert.equal(rect.width,mobile?width-20:784);
  assert.ok(Math.abs(rect.x*2+rect.width-width)<2&&Math.abs(rect.y*2+rect.height-height)<2);
  if(photo){
   await reader.getByText('已记录合成检查结果。').waitFor();
   await shot('open');
   const head=await close.boundingBox();
   await reader.locator('.reader-body').evaluate(n=>n.scrollTop=n.scrollHeight);
   assert.deepEqual(await close.boundingBox(),head);
   fixture.revision='b'.repeat(64);
   const old=await trigger.elementHandle();
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await page.waitForFunction(n=>!n.isConnected,old);
   assert.ok(await reader.isVisible())
  }
  if(mode==='keyboard')await esc();else if(mode==='mask')await page.mouse.click(3,4);else await press(close);
  await reader.waitFor({state:'detached'});
  assert.deepEqual(await geom(),before);
  assert.ok(await trigger.evaluate(n=>n===document.activeElement));
  if(photo)await shot('closed')
 }
 await Promise.all([page.waitForResponse(r=>new URL(r.url()).searchParams.get('search')==='示例'),search.fill('示例')]);
 if(mobile)await press(q('#filterToggle'));
 await q('#devicePicker').selectOption('演示设备');
 assert.equal(await q('[data-id="M0"]').count(),0);
 await checkOpener(item.locator('.task-open'),'click',true);
 await checkOpener(item.locator('.task-title'),'keyboard');
 await checkOpener(item.locator('.task-open'),'mask');
 await checkOpener(q('#lane-done .task-open').first(),'click');
 await checkOpener(q('#lane-done .task-title').first(),'keyboard');
 await press(q('#archiveTab'));
 await checkOpener(q('#archiveCards .task-open').first(),'keyboard');
 await checkOpener(q('#archiveCards .task-title').first(),'click');
 await press(q('#archiveBack'));
 // A separate maintenance task has no technical record. Keep all populated opener cases above.
 fixture.snapshot.tasks.find(t=>t.id==='M2').test='';
 fixture.revision='c'.repeat(64);
 await page.evaluate(()=>refresh());
 await press(q('[data-id="M2"] .task-open'));
 assert.equal(await q('#readerName').innerText(),'示例维护 2');
 assert.equal(await reader.locator('.task-records,.reader-role-evidence').count(),0);
 assert.match(await reader.innerText(),/阶段/);
 assert.doesNotMatch(await reader.innerText(),/启动回执|交付证据|执行状态|模型|关联任务/);
 await press(close);
 await press(q('[data-id="B"] .wait-key'));
 await press(q('#wait-list .wait-target').first());
 assert.match(page.url(),/view=maintenance/);
 await reader.getByText('定位任务',{exact:true}).click();
 await q('[data-id="M3"].spotlight').waitFor();
 assert.equal(await reader.count(),0);
 assert.match(page.url(),/view=maintenance/);
 assert.deepEqual(errors,[]);await page.close();console.log(width,'maintenance passed')
}
const browser=await launchBrowser();
try{for(const width of [1366,390,320])await check(browser,width)}finally{await browser.close()}
