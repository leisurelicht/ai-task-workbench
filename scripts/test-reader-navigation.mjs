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
try{
 const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce',...viewportOptions(true),serviceWorkers:'block'});
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.writes=[];
  for(const name of ['setItem','removeItem','clear']){
   const method=Storage.prototype[name];
   Storage.prototype[name]=function(...args){window.writes.push([name,args[0]]);return method.apply(this,args)}
  }
 });
 let hold;
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()==='GET'&&u.origin+'/'===base){
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/v2/board')return route.fulfill({json:fixture});
   if(u.pathname==='/api/v2/coordinator-observation'){
    if(hold)await hold;
    return route.fulfill({status:503,body:''})
   }
  }
  errors.push(req.method()+' '+u.pathname);return route.abort()
 });
 const q=s=>page.locator(s);
 const settled=()=>page.waitForFunction(()=>document.querySelector('#refresh:not([aria-busy])')!==null);
 const position=()=>page.evaluate(()=>[scrollX,scrollY]);
 const changes=()=>page.evaluate(()=>[history.length,history.state,window.writes]);
 const focused=selector=>page.evaluate(s=>document.activeElement===document.querySelector(s),selector);
 async function refresh(letter){
  fixture.revision=letter.repeat(64);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 }
 await page.goto(base+'?view=dev');
 await settled();
 const entry='[data-id=R] .task-open';
 await q(entry).evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
 const start=await position();
 assert.ok(start[1]>0);
 await q(entry).tap();
 await q('#taskReader [data-related-id=M]').first().tap();
 const fields=await q('#taskReader .reader-fields').elementHandle();
 await refresh('b');
 await page.waitForFunction(n=>!n.isConnected,fields);
 assert.deepEqual(await position(),start);
 await settled();
 await page.waitForTimeout(650);
 assert.deepEqual(await position(),start);
 await q('.reader-back').tap();
 await q('.reader-close').tap();
 assert.deepEqual(await position(),start);
 assert.ok(await focused(entry));
 console.log('R → M → refresh → back → close',start,await position());

 const overview=base+'?view=overview&keep=1&keep=2#synthetic';
 await page.goto(overview);
 await settled();
 const cards=q('[data-causal-id=R]');
 await cards.nth(1).waitFor();
 const projection=await cards.nth(1).getAttribute('data-observation-projection');
 assert.notEqual(projection,await cards.first().getAttribute('data-observation-projection'));
 await cards.nth(1).press('Enter');
 let release;
 hold=new Promise(resolve=>release=resolve);
 const request=page.waitForRequest('**/api/v2/coordinator-observation');
 await refresh('c');
 await request;
 await page.keyboard.press('Escape');
 const activeProjection=()=>page.evaluate(()=>document.activeElement.dataset.observationProjection);
 assert.equal(await activeProjection(),projection);
 release();hold=null;
 await settled();
 assert.equal(await activeProjection(),projection);
 console.log('Same task, second project after immediate close',projection);

 await q('[data-flow-view=status]').tap();
 await q('[data-task-id=M].flow-task').tap();
 const row='#statusRelations .after-list [data-reader-id=R]';
 await q(row).evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
 await page.evaluate(()=>history.replaceState({example:1},'',location.href));
 const origin=await position(),before=await changes();
 for(let i=0;i<2;i++){
  await q(row).tap();
  await q('.reader-locate').tap();
  await q('#board [data-id=R].spotlight').waitFor();
  assert.equal(page.url(),overview.replace('view=overview','view=dev'));
  assert.deepEqual(await changes(),before);
  if(i===0){
   await q('#returnSource').tap();
   assert.equal(page.url(),overview);
   assert.deepEqual(await position(),origin);
   assert.ok(await focused(row));
   assert.deepEqual(await changes(),before)
  }
 }
 await page.reload();
 await q('[data-category=dev][aria-pressed=true]').waitFor();
 await settled();
 assert.deepEqual(errors,[]);
 console.log('Relation locate, return and reload',page.url(),'no extra storage writes or POST')
}finally{await browser.close()}
