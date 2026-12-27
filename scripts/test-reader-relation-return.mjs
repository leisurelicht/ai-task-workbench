// Synthetic GET responses only. Run with BROWSER and PLAYWRIGHT_CORE.
import assert from 'node:assert/strict';
import {launchBrowser,viewportOptions} from './launch-browser.mjs';
import worker from '../worker/index.js';

const base='https://fixture.invalid/';
const html=await (await worker.fetch(new Request(base),{})).text();
const stamp='2026-01-01T00:00:00Z',tasks=[],constraints=[];
function add(id,status,dependency,parent_id=null){
 const project=id==='M'?'设备与维护':'演示项目';
 tasks.push({id,name:'示例任务 '+id,scope:'personal',project,status,device:'演示设备',summary:'合成记录',next:'检查'});
 constraints.push({task_id:id,parent_id,parent_version:1,blocked:!!dependency,approval_review:false,
  dependency:dependency?{text:JSON.stringify([dependency])}:null,
  display_markers:[{stage:'任务分类',text:'feature'}],history_count:0});
}
add('P','working');
add('C','review',null,'P');
add('R','blocked','M','C');
add('M','working');
add('V','testing',null,'C');
for(let i=0;i<7;i++)add('D'+i,'deployed',null,'P');
const fixture={format:2,persisted:true,constraints_persisted:true,receipt_revision:0,start_requests:[],
 generation:'demo',revision:'a'.repeat(64),updated_at:stamp,total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,
 snapshot:{project:'演示项目',updated_at:stamp,tasks,events:[]},constraints,items:[],focus:'personal'};
const browser=await launchBrowser();
async function check(width,height){
 const mobile=width<600,errors=[];
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',...viewportOptions(mobile),serviceWorkers:'block'});
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>errors.push(e.message));
 const board=structuredClone(fixture),guard=board.constraints.find(g=>g.task_id==='R');
 await page.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()==='GET'&&url.origin+'/'===base){
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(url.pathname==='/api/v2/board')return route.fulfill({json:board});
   if(url.pathname==='/api/v2/coordinator-observation')return route.fulfill({status:503,body:''})
  }
  errors.push(req.method()+' '+url.pathname);return route.abort()
 });
 const q=s=>page.locator(s),hit=b=>mobile?b.tap():b.press('Enter');
 const entry=q('[data-id=R] .task-open'),reader=q('#taskReader');
 const settled=()=>page.waitForFunction(()=>document.querySelector('#refresh:not([aria-busy])')!==null);
 // Resolve and measure the live card atomically across the two refresh paints.
 const position=()=>page.evaluate(()=>[scrollX,scrollY,innerHeight,document.scrollingElement.scrollHeight,
  document.querySelector('[data-id=R] .task-open').getBoundingClientRect().top]);
 const center=b=>b.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
 async function refresh(letter){
  board.revision=letter.repeat(64);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
 }
 await page.goto(base+'?view=dev');
 await settled();
 await center(entry);
 const start=await position();
 if(width===390)assert.ok(start[1]>0);
 const verify=async label=>{
  const actual=await position();
  console.log(width,label,actual);
  // The provisional read-only paint can add warning rows below the card.
  // Check both axes and the opener even then, and all geometry once settled.
  assert.deepEqual(actual.slice(0,3),start.slice(0,3));
  assert.equal(actual[4],start[4]);
  if(label!=='repaint'||width===390)assert.equal(actual[3],start[3]);
  assert.ok(await reader.evaluate(n=>n.open&&n.contains(document.activeElement)))
 };
 await hit(entry);await verify('R');
 await hit(reader.locator('[data-related-id=M]').first());await verify('M');
 const fields=await reader.locator('.reader-fields').elementHandle();
 await refresh('b');
 await page.waitForFunction(n=>!n.isConnected,fields);
 await verify('repaint');
 await settled();await verify('settled');await page.waitForTimeout(650);
 await verify('650ms');
 await hit(q('.reader-back'));await verify('back');
 await hit(q('.reader-close'));
 assert.deepEqual(await position(),start);
 assert.ok(await entry.evaluate(n=>n===document.activeElement));
 console.log(width,'closed',await position());

 // C is simultaneously the parent and prerequisite of R. Exercise both
 // directions, including a repaint and removal of the selected relationship.
 guard.dependency={text:'["C"]'};
 await refresh('c');await settled();
 for(const [source,target,index,revision] of [
  ['R','C',0],['R','C',1],['C','R',0],['C','R',1],['R','C',1,'d'],['R','C',1,'e']
 ]){
  await hit(q('[data-id='+source+'] .task-open'));
  const links=reader.locator('[data-related-id='+target+']');
  assert.equal(await links.count(),2);
  const link=links.nth(index);
  assert.ok(await link.evaluate((n,i)=>!!n.closest(i?'.relations':'.reader-track'),index));
  await center(link);await link.focus();
  const offset=()=>q('.reader-body').evaluate(n=>[scrollY,n.scrollTop]);
  const before=await offset();
  await hit(link);
  assert.equal(await q('#readerName').innerText(),'示例任务 '+target);
  if(revision){
   if(revision==='e')guard.dependency=null;
   await refresh(revision);await settled()
  }
  await hit(q('.reader-back'));
  assert.equal(await q('#readerName').innerText(),'示例任务 '+source);
  const expected=revision==='e'?0:index;
  if(revision==='e')assert.equal(await links.count(),1);
  const actual=await links.evaluateAll(nodes=>nodes.indexOf(document.activeElement));
  assert.equal(actual,expected);
  if(!revision)assert.deepEqual(await offset(),before);
  console.log(width,source,target,index,'→',actual,revision||'unchanged');
  await hit(q('.reader-close'))
 }
 assert.deepEqual(errors,[]);
 await page.close()
}
try{
 for(const [width,height] of [[390,844],[1280,820],[320,568]])await check(width,height)
}finally{await browser.close()}
