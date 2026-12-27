import {fillSearch} from './fixture-search.mjs';
import {launchBrowser} from './launch-browser.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
const sql=new DatabaseSync(':memory:');
const migration=f=>sql.exec(readFileSync(new URL('../drizzle/'+f+'.sql',import.meta.url),'utf8'));
for(const f of ['0000_empty_board','0001_task_family','0002_priority','0003_coordinator_observation','0004_idea_scope','0005_project_archive'])migration(f);
const DB={prepare(q){const s=sql.prepare(q);return {bind(...a){return {first(k){const r=s.get(...a);return (k?r?.[k]:r)??null},all(){return {results:s.all(...a)}},run(){return {success:true,meta:s.run(...a)}}}},first(k){return this.bind().first(k)},all(){return this.bind().all()}}},batch(steps){sql.exec('BEGIN');try{const r=steps.map(s=>s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
const origin='https://combined-fixture.invalid',principal='combined-fixture-owner';
const env={DB,PRIORITY_MODE:'owner-v1',IDEAS_OWNER_SHA256:createHash('sha256').update(JSON.stringify(['ideas-owner-v1',principal])).digest('hex')};

const identity={'oai-authenticated-user-id':principal,origin,'content-type':'application/json'};
async function req(path,body,flags={},headers={}){return worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...identity,...headers},body:body===undefined?undefined:JSON.stringify(body)}),{...env,...flags})}
async function rpc(method,params,flags={},headers={}){return (await (await req('/mcp',{jsonrpc:'2.0',id:1,method,params},flags,headers)).json()).result}
const call=(name,args={},flags={},headers={})=>rpc('tools/call',{name,arguments:args},flags,headers);
const value=r=>JSON.parse(r.content[0].text);
const read=async()=> (await (await req('/api/v2/board')).json());
const list=async(flags,headers)=> (await rpc('tools/list',{},flags,headers)).tools.map(t=>t.name);
const marker=(stage,text)=>({stage,text,time:new Date().toISOString()});
let board=await read();
for(const [id,scope,project,history] of [['A','personal','fixture',['开发中']],['B','personal','fixture',[]],['C','work','workfixture',[]]]){
 const task={id,name:id,scope,project,status:'queued',model:'',commit:'',summary:'fixture',test:'',blocker:'',next:'',device:'fixture',history:history.map(s=>marker(s,'synthetic history A'))};
 const r=await call('commit_development_task',{operation_id:crypto.randomUUID(),base_revision:board.revision,base_updated_at:board.updated_at,create:true,task,events:[{time:new Date().toISOString(),text:'fixture journal',scope,project}]});
 assert.equal(value(r).persisted,true);board=await read();
}
const browser=await launchBrowser();
try{
 const page=await browser.newPage({viewport:{width:1366,height:860},serviceWorkers:'block'});
 page.setDefaultTimeout(5000);
 let samples=false;
 const posts=[];
 const errors=[],q=s=>page.locator(s),shot=async name=>{if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/'+name+'.png'})};
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.origin!==origin||!['/','/api/v2/board','/api/v2/focus','/api/v2/coordinator-observation','/api/v2/priority','/api/v2/ideas','/api/v2/start-request'].includes(u.pathname)){
   errors.push(u.pathname);return route.abort()
  }
  if(r.method()==='POST')posts.push(u.pathname);
  if(u.pathname==='/api/v2/coordinator-observation'){
   assert.equal(r.method(),'GET');
   if(!samples)return route.fulfill({status:503,body:''});
   const now=Date.now(),x=await read();
   return route.fulfill({json:{generation:x.generation,revision:x.revision,receipt_revision:x.receipt_revision,
    updated_at:x.snapshot.updated_at,sequence:1,epoch_id:'e'.repeat(64),as_of:now,expires_at:now+2500,
    sessions:['running','unknown','terminal'].map((status,i)=>({session:String(i+1).repeat(64),host:'local',
     status,source_state:['reported_active','unknown','reported_terminal'][i],wait_clear:i===0,
     completed_at:i===2?Math.floor(now/1000):null,sampled_at:now,task_ids:['A']}))}});
  }
  const res=await req(u.pathname+u.search,r.postDataJSON()??undefined);
  if(r.method()==='POST')console.log(u.pathname,res.status);
  if(!res.ok)errors.push([u.pathname,res.status]);
  return route.fulfill({status:res.status,contentType:res.headers.get('content-type'),body:await res.text()});
 });
 const go=async view=>{await page.goto(origin+'/?view='+view);await q('#connection').filter({hasText:'已同步'}).waitFor({state:'attached'})};
 const write=async(path,act)=>{
  const [r]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/v2/'+path&&r.request().method()==='POST'),act()]);
  assert.ok(r.ok(),await r.text())
 };
 await go('overview');
 await q('#deviceGlance').click();await q('#devicePanel[open]').waitFor();await shot('devices');await page.keyboard.press('Escape');await q('#devicePanel[open]').waitFor({state:'detached'});
 await q('#deviceGlance').click();await q('#deviceMaintenance').click();
 await q('#catOps[aria-pressed=true]').waitFor();await q('#catOverview').click();
 await q('[data-flow-view=trace]').click();
 const trace=q('.turn-row[data-turn-id=A]');
 await trace.locator('summary').click();
 assert.match(await trace.locator('.turn-history-entry').first().innerText(),/synthetic history A/);
 await shot('trace');
 await trace.locator('summary').click();assert.equal(await trace.locator('.turn-history').isVisible(),false);
 await q('[data-flow-view=status]').click();await q('.agent-open').first().click();assert.match(await q('#agentDetail').innerText(),/待核实/);await shot('unknown');await page.keyboard.press('Escape');
 samples=true;
 await go('overview');await q('[data-flow-view=status]').click();
 const agent=q('.agent-open[data-observation-task=A]');
 await agent.click();assert.match(await q('#agentDetail').innerText(),/已核实运行下限 1/);
 await shot('agent-synthetic');
 await q('#agentDetail').waitFor({state:'detached'});
 await agent.click();assert.match(await q('#agentDetail').innerText(),/已过期/);
 assert.doesNotMatch(await q('#agentDetail').innerText(),/已核实运行下限/);
 samples=false;
 await go('dev');
 await q('#moreToggle').click();await write('focus',()=>q('[data-scope-choice=personal]').click());
 await go('dev');assert.equal((await read()).focus,'personal');
 await q('.order-toggle').click();
 const first=q('.order-handle').first(),id=await first.evaluate(n=>n.closest('.card').dataset.id);
 const before=(await (await req('/api/v2/priority')).json()).scopes;
 await write('priority',()=>first.press('Alt+ArrowDown'));
 await page.waitForFunction(id=>document.querySelector('.order-handle')?.closest('.card').dataset.id!==id,id);
 await shot('priority');await go('dev');
 const after=(await (await req('/api/v2/priority')).json()).scopes;
 assert.deepEqual(after.work,before.work);
 assert.deepEqual(after.personal.ids,[...before.personal.ids].reverse());
 assert.equal(await q('#lane-queued .card').first().getAttribute('data-id'),after.personal.ids[0]);
 await q('.order-toggle').click();
 const handles=q('.order-handle');
 await write('priority',()=>handles.first().dragTo(handles.nth(1)));
 await go('dev');
 assert.deepEqual((await (await req('/api/v2/priority')).json()).scopes.personal.ids,before.personal.ids);
 await fillSearch(page,q('#search'),'#A');
 assert.equal(await q('#board article[data-id]').count(),1);
 await q('[data-id=A] .task-title').click();
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async id=>window.testCopy=id}}));
 await q('#taskReader .reader-id').click();assert.equal(await page.evaluate(()=>window.testCopy),'A');
 await q('.reader-close').click();await fillSearch(page,q('#search'),'');
 assert.equal(await q('#board article[data-id]').count(),2);
 await q('#ideasOpen').click();await q('#ideasNew').click();
 const f=t=>q('#ideasBody').getByLabel(new RegExp('^'+t)),btn=t=>q('#ideasBody').getByRole('button',{name:t,exact:true});
 for(const [k,v] of Object.entries({标题:'合成建议',项目:'fixture',提出人或助手:'合成',预期价值:'核对',风险与代价:'无'}))await f(k).fill(v);
 await f('归属').selectOption('personal');await write('ideas',()=>btn('保存草稿').click());
 await q('.ip-card').first().click();await write('ideas',()=>btn('提交讨论').click());
 await q('#ideasQuery').fill('无此条目');assert.equal(await q('.ip-card').count(),0);await q('#ideasQuery').fill('合成');
 await q('.ip-card').first().click();await btn('采纳并核对范围').click();
 await f('归属').selectOption('personal');
 for(const k of ['本次开发范围','验收标准','采纳理由'])await f(k).fill('合成核对');
 await f('前置条件').selectOption('none');await q('.ip-check input').check();await shot('ideas');
 await write('ideas',()=>btn('确认采纳并加入待排期').click());await q('#ideasNote').filter({hasText:'未启动'}).waitFor();
 await q('#ideasClose').click();await go('dev');
 const accepted=await read();
 assert.equal(accepted.start_requests.length,0);
 assert.deepEqual(accepted.snapshot.tasks.filter(t=>t.name==='合成建议').map(t=>t.status),['queued']);
 const grip=q('[data-id=B] .grip'),lane=q('[data-drop-lane=working]').first();
 await grip.hover();await page.mouse.down();await lane.hover();
 await q('.drag-ghost').waitFor();
 await page.keyboard.press('Escape');await page.mouse.up();
 await q('.drag-ghost').waitFor({state:'detached'});
 assert.equal((await read()).start_requests.length,0);
 await go('dev');
 await write('start-request',()=>q('[data-id=A] .grip').click());assert.deepEqual((await read()).start_requests.map(r=>r.task_id),['A']);
 await go('dev');
 await write('start-request',()=>grip.dragTo(lane,{targetPosition:{x:50,y:35}}));
 const started=await read();
 assert.deepEqual(started.start_requests.map(r=>r.task_id).sort(),['A','B']);
 assert.ok(started.snapshot.tasks.filter(t=>['A','B'].includes(t.id)).every(t=>t.status==='queued'));
 await go('dev');
 for(const zoom of [1.25,2]){
  await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
  await q('[data-id=B] .task-title').click();await shot('zoom-'+zoom);
  console.log('CSS zoom',zoom,await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.querySelector('#taskReader').getBoundingClientRect().width]));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'zoom '+zoom);
  assert.ok(await q('#taskReader').evaluate(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth+1&&r.y>=0&&r.bottom<=innerHeight+1}));
  await q('.reader-close').click()
 }
 await page.evaluate(()=>document.documentElement.style.zoom='1');
 for(const width of [1093,683,390,320]){
  await page.setViewportSize({width,height:650});
  await go('dev');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'reflow '+width);
 }
 assert.deepEqual(posts,['focus','priority','priority','ideas','ideas','ideas','start-request','start-request'].map(k=>'/api/v2/'+k));
 assert.deepEqual(errors,[]);console.log('workflow passed');
}finally{await browser.close()}
