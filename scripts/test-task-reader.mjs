import {fillSearch} from './fixture-search.mjs';
import {launchBrowser,viewportOptions} from './launch-browser.mjs';
// Only serve the worker HTML and synthetic GET responses. Never contact a board.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import worker from '../worker/index.js';
const output=process.env.SCREENSHOTS;
if(output)await mkdir(output,{recursive:true});
const base='https://fixture.invalid/';
const html=await (await worker.fetch(new Request(base+'?view=dev'),{})).text();
const long='LongText'.repeat(90);
async function check(width,wheelOnly=false){
 const mobile=width<=390,height=width===320?568:mobile?844:820;
 const tasks=[],constraints=[],errors=[];
 let failHistory=false;
 function add(id,name,status,guard={}){
  tasks.push({id,name,status,project:'示例图标库',scope:'personal',device:'测试机 A',model:'',commit:'',
   summary:'合成示例 · 检查工具栏在两套主题下的显示效果。',test:'明暗主题下，工具栏图标与背景的对比度均达到 3:1。',
   next:'色板确认后，调整图标颜色并复测两套主题。',blocker:status==='blocked'?'深色主题的背景色值尚未确认。':''});
  constraints.push({task_id:id,scope:'personal',project:'示例图标库',approval_review:false,parent_id:null,parent_version:1,history_count:2,blocked:false,
   display_markers:[{stage:'任务分类',text:'bug'}],...guard});
 }
 add('D08','修复深色主题下的图标对比度','blocked',{blocked:true,dependency:{text:'["D04"]'}});
 add('D04','确认主题色板','working');
 add('D02','整理图标分类','queued');
 add('D03','增加尺寸筛选','queued',{blocked:true,dependency:{text:'["D08"]'}});
 add('D05','检查键盘导航','review',{parent_id:'D08'});
 add('D06','示例授权','blocked',{blocked:true,approval_review:true});
 for(let i=0;i<7;i++)add('C'+i,'示例交付 '+i,'deployed');
 const fixture={format:2,persisted:true,constraints_persisted:true,receipt_revision:0,start_requests:[],
  updated_at:'2026-12-26T00:00:00Z',generation:'demo',revision:'a'.repeat(64),total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,
  snapshot:{project:'示例图标库',updated_at:'2026-12-26T00:00:00Z',tasks,events:[]},constraints,items:[]};
 const page=await browser.newPage({viewport:{width,height},...viewportOptions(mobile&&!wheelOnly),serviceWorkers:'block',reducedMotion:mobile?'reduce':'no-preference'});
 page.setDefaultTimeout(3000);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin+'/'===base&&req.method()==='GET'){
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(url.pathname==='/api/v2/coordinator-observation')return route.fulfill({status:503,body:''});
   if(url.pathname==='/api/v2/board'){
    const more=url.searchParams.get('cursor');
    const history=url.searchParams.get('section')==='history';
    if(url.searchParams.get('search')==='d08')return route.fulfill({json:{...fixture,total:1,snapshot:{...fixture.snapshot,tasks:tasks.slice(0,1)},constraints:constraints.slice(0,1)}});
    if(history&&failHistory){failHistory=false;return route.fulfill({status:503,body:''})}
    const row=more?{stage:'开发中',time:'10:08',text:long,audit_verified:false}:{stage:'有阻塞',time:'10:24',text:'背景色仍在调整，已暂停复测。'};
    return route.fulfill({json:history?{...fixture,items:[row],next_cursor:more?null:'2'}:fixture});
   }
  }
  errors.push([req.method(),req.url()]);return route.abort()
 });
 await page.goto(base+'?view=dev');
 const q=s=>page.locator(s),reader=q('#taskReader'),body=q('.reader-body'),close=q('.reader-close');
 const title=q('[data-id="D08"] .task-title'),esc=()=>page.keyboard.press('Escape');
 const geom=()=>page.evaluate(()=>[scrollY, ...Array.from(document.querySelectorAll('#board>.lane,#board>.blocked-zone,#board article'),n=>n.getBoundingClientRect().toJSON())]);
 const fits=async()=>{
  const result=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#taskReader,.reader-body,.reader-head')].map(n=>n.scrollWidth-n.clientWidth));
  assert.deepEqual(result,[0,0,0,0]);
  const rect=await reader.boundingBox();assert.equal(rect.width,mobile?width-20:784);
  assert.ok(Math.abs(rect.x*2+rect.width-width)<2&&Math.abs(rect.y*2+rect.height-height)<2)
 };
 await title.waitFor();await page.evaluate(()=>document.fonts.ready);
 assert.equal(await q('[data-id="D02"] .grip').count(),1);
 assert.equal(await q('[data-id="D03"] .grip').count(),0);
 // Ambiguous approval records remain visible blockers, not current user decisions.
 assert.equal(await q('[data-approval-id="D06"]').count(),0);
 assert.equal(await q('[data-id="D06"]').count(),1);
 await title.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
 await title.focus();const before=await geom();
 if(mobile&&!wheelOnly)await title.tap();else await page.keyboard.press('Enter');
 await q('.reader-body .entry').waitFor();
 await fits();assert.deepEqual(await geom(),before);
 assert.ok(await close.evaluate(n=>n===document.activeElement));
 assert.match(await reader.innerText(),/待核实/);
 assert.match(await reader.innerText(),/D04 完成/);
 if(mobile)await page.waitForTimeout(350); // Let Chrome's touch highlight fade before capture.
 if(output&&!wheelOnly)await page.screenshot({path:output+'/'+width+'.png'});
 assert.ok(await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY==='hidden'));
 // Mobile WebKit does not expose a wheel. Exercise keyboard containment and
 // run the same narrow viewport separately with WebKit's desktop wheel.
 if(mobile&&!wheelOnly&&browser.browserType().name()==='webkit')await page.keyboard.press('PageDown');
 else{await page.mouse.move(4,4);await page.mouse.wheel(0,500)}
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 assert.deepEqual(await geom(),before);
 if(wheelOnly){
  await body.evaluate(n=>n.scrollTop=0);
  await body.hover();await page.mouse.wheel(0,300);
  await page.waitForFunction(()=>document.querySelector('.reader-body').scrollTop>0);
  assert.deepEqual(await geom(),before);
  assert.deepEqual(errors,[]);await page.close();console.log('WebKit narrow desktop wheel containment passed');return;
 }
 await page.keyboard.press('Shift+Tab');assert.ok(await reader.evaluate(n=>n.contains(document.activeElement)));
 await page.keyboard.press('Tab');assert.ok(await close.evaluate(n=>n===document.activeElement));
 await q('#taskReader .agent-count').click();await q('#agentDetail').waitFor();await esc();await q('#agentDetail').waitFor({state:'detached'});
 const head=await close.boundingBox();
 await q('.reader-body .history-more').focus();await page.keyboard.press('Enter');await q('.reader-body .entry').nth(1).waitFor();
 assert.ok(await body.evaluate(n=>n===document.activeElement));
 assert.match(await body.innerText(),/历史文本，未核验/);
 await body.evaluate(n=>n.scrollTop=n.scrollHeight);assert.ok(await body.evaluate(n=>n.scrollTop>0));await fits();assert.deepEqual(await close.boundingBox(),head);
 assert.deepEqual(await geom(),before);
 if(output&&!wheelOnly)await page.screenshot({path:output+'/'+width+'-relations.png'});
 await q('.reader-body .related-link').filter({hasText:'D04'}).click();
 assert.equal(await q('#readerName').textContent(),'确认主题色板');
 await q('.reader-back').click();
 assert.equal(await q('.reader-body .entry').count(),2);
 assert.ok(await q('.reader-body .related-link').filter({hasText:'D04'}).evaluate(n=>n===document.activeElement));
 await esc();
 await reader.waitFor({state:'detached'});assert.deepEqual(await geom(),before);
 assert.ok(await title.evaluate(n=>n===document.activeElement));
 const trigger=q('[data-id="D08"] .task-open');
 await trigger.click();
 await page.mouse.move(width/2,height/2);await page.mouse.down();await page.mouse.move(3,4);await page.mouse.up();
 assert.ok(await reader.isVisible());
 await page.mouse.click(3,4);await reader.waitFor({state:'detached'});
 assert.ok(await trigger.evaluate(n=>n===document.activeElement));
 const search=q('#search');
 await fillSearch(page,search,'D08');await q('[data-id="D04"]').waitFor({state:'detached'});
 await trigger.click();await q('.related-link').filter({hasText:'D04'}).click();
 await close.click();assert.equal(await search.inputValue(),'D08');
 await fillSearch(page,search,'');await q('[data-id="D04"]').waitFor();
 await trigger.click();tasks[0].name=long;fixture.revision='b'.repeat(64);
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await q('#readerName').filter({hasText:long}).waitFor();
 await fits();assert.ok((await body.innerText()).includes(long));
 if(output&&!wheelOnly)await page.screenshot({path:output+'/'+width+'-long.png'});
 await close.click();assert.ok(await trigger.evaluate(n=>n===document.activeElement));
 failHistory=true;
 await q('[data-id="D02"] .task-title').click();
 await q('.reader-body .history-more').filter({hasText:'读取失败'}).click();
 await q('.reader-body .entry').waitFor();await close.click();
 await q('[data-id="D03"] .wait-key').click();
 const waitItem=q('#wait-list .wait-item').filter({hasText:'D08'});
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async id=>window.copied=id}}));
 const copy=waitItem.locator('.wait-task-key');
 if(mobile)await copy.tap();else await copy.click();
 assert.equal(await page.evaluate(()=>window.copied),'D08');
 assert.equal(await reader.count(),0);
 assert.equal(await waitItem.locator('.wait-target button').count(),0);
 if(mobile)await waitItem.locator('.wait-target').tap();else await waitItem.locator('.wait-target').click();
 assert.match(page.url(),/view=dev/);
 await reader.getByText('定位任务',{exact:true}).click();
 await q('[data-id="D08"].spotlight').waitFor();
 assert.equal(await reader.count(),0);
 if(mobile)await q('#mobileStageSwitch [data-state="done"]').click();
 await q('#lane-done .task-open').first().click();await close.click();
 await q('#archiveTab').click();
 const archived=q('#archiveCards [data-archive-id]');
 assert.equal(await archived.count(),2);
 const hiddenId=await archived.first().getAttribute('data-archive-id');
 assert.equal(await q('#board [data-id="'+hiddenId+'"]').count(),0);
 await fillSearch(page,search,'#'+hiddenId);assert.equal(await archived.count(),1);
 await q('#archiveCards .task-open').first().click();await fits();await esc();
 await reader.waitFor({state:'detached'});
 await fillSearch(page,search,'');assert.equal(await archived.count(),2);
 await q('#archiveBack').click();await q('#archiveTab').click();assert.equal(await archived.count(),2);
 assert.deepEqual(errors,[]);await page.close();console.log(width,'passed')
}
const browser=await launchBrowser();
try{
 for(const width of [1366,1280,390,320])await check(width);
 if(browser.browserType().name()==='webkit')await check(390,true);
}finally{await browser.close()}
