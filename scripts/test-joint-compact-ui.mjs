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
tasks[0].next='核对发票';
const kinds={A:'feature',a:'bug',D:'improvement'};
for(const g of constraints)if(kinds[g.task_id])g.display_markers=[{stage:'任务分类',text:kinds[g.task_id]}];
const commit='abc1234'+'c'.repeat(33);
let observation=null;
Object.assign(tasks[1],{model:'mock-model',test:'旧轮单测通过',commit,valid:'合成核验'});
tasks[3].blocker='等待发票';tasks[3].next='提交给财务';
const browser=await launchBrowser();
try{
 const page=await browser.newPage({hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(3000);
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!=='https://fixture.invalid'||route.request().method()!=='GET'){errors.push(url.href);return route.abort()}
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(url.pathname==='/api/v2/coordinator-observation'&&observation)return route.fulfill({json:observation});
  if(url.pathname==='/api/v2/board')return route.fulfill({json:board});
  return route.fulfill({status:404})
 });
 await page.goto('https://fixture.invalid/?view=dev');
 await page.waitForSelector('[data-id="A"]');
 const failures=[];
 for(const width of [320,375,390,768,1024,1280,1440]){
  await page.setViewportSize({width,height:850});
  for(const zoom of [1,2]){
   await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const m=await page.evaluate(()=>{
    const card=cardFor('A'),rect=s=>card.querySelector(s).getBoundingClientRect();
    const title=rect('.task-title'),grip=rect('.grip'),device=rect('.card-device'),project=rect('.project-label');
    const dx=document.documentElement.scrollWidth-innerWidth;
    const out=dx?[...document.querySelectorAll('body *')].filter(n=>{
     const r=n.getBoundingClientRect();return r.width&&r.right>innerWidth+1&&!n.closest('.task-title,.bounded,.task-key')
    }).map(n=>[n.id||n.className||n.tagName,Math.round(n.getBoundingClientRect().right)]).slice(0,14):[];
    const controls=[...document.querySelectorAll('#board .card button')].filter(b=>b.offsetWidth);
    const small=controls.filter(b=>b.offsetWidth<44||b.offsetHeight<44).map(b=>b.className);
    const intersects=[...document.querySelectorAll('#board .card')].filter(n=>n.offsetWidth).some(n=>{
     const list=[...n.querySelectorAll('button,.status,.task-kind')].filter(b=>b.offsetWidth).map(b=>b.getBoundingClientRect());
     return list.some((a,i)=>list.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>0.1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0.1))
    });
    const colors=new Set();
    for(const [id,name] of [['A','Feature'],['a','Bug'],['D','Enhance']]){
     const n=cardFor(id).querySelector('.card-top .task-kind');
     if(!n||!n.offsetWidth||n.title!==name||n.textContent!==name||n.scrollWidth>n.clientWidth+1)throw Error('badge '+name);
     colors.add(getComputedStyle(n).backgroundColor)
    }
    if(colors.size!==3)throw Error('missing distinct badge colors');
    return {dx,out,intersects,small,clipped:card.querySelector('.task-title').scrollWidth>card.querySelector('.task-title').clientWidth,rows:[...card.children].filter(n=>n.offsetHeight).length,
     overlap:Math.min(title.right-grip.left,title.bottom-grip.top),
     aligned:Math.abs(rect('.task-id').top-device.top)<5,meta:project.right<=device.left+0.1,
     single:getComputedStyle(card.querySelector('.task-title')).whiteSpace==='nowrap'&&title.width>0,
     touch:card.querySelector('.grip').offsetHeight>=44&&card.querySelector('.grip').offsetWidth>=44}
   });
   console.log(width,zoom,JSON.stringify(m));
   if(!m.clipped||m.intersects||m.small.length||m.dx>0||m.overlap>0||!m.single||!m.touch||!m.meta||zoom===1&&(m.rows!==2||!m.aligned))failures.push([width,zoom]);
   if(process.env.SHOTS&&[320,1280].includes(width))await page.screenshot({path:process.env.SHOTS+width+'-'+zoom+'.png'})
  }
 }
 await page.evaluate(()=>document.documentElement.style.zoom='');
 constraints[0].display_markers=[];tasks[0].name='整理本月账单';board.revision='b'.repeat(64);
 await page.evaluate(()=>refresh());
 await page.setViewportSize({width:390,height:844});
 for(const surface of ['archive','maintenance']){
  await page.evaluate(s=>s==='archive'?el('archiveTab').click():el('catOps').click(),surface);
  const card=page.locator(surface==='archive'?'#archiveCards .card':'.maintenance-board .card').first();
  await card.waitFor();
  assert.equal(await card.evaluate(n=>n.childElementCount),2);
  await card.locator('.task-open').press('Enter');await page.locator('#taskReader').waitFor();
  await page.locator('.reader-close').click()
 }
 await page.evaluate(()=>el('catDev').click());
 for(const id of ['A','D','a']){
  await page.locator('[data-id="'+id+'"] .task-title').click();
  const reader=page.locator('#taskReader'),detail=await reader.innerText();
  console.log(id,detail.slice(-135).replaceAll('\n','|'));
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+id+'.png'});
  if(id==='A'&&(!detail.includes('核对发票')||/模型|启动回执|交付证据|提交　待核实|返工关系/.test(detail)||await reader.locator('.reader-action').count()))failures.push(id);
  if(id==='D'&&await reader.locator('.reader-action').count()!==1)failures.push('warning');
  if(id==='D'&&!(detail.includes('等待发票')&&detail.indexOf('等待发票')<detail.indexOf('提交给财务')))failures.push(id);
  if(id==='a')for(const value of ['mock-model','单测通过','abc1234','合成核验'])if(!detail.includes(value))failures.push(value);
  await page.locator('.reader-close').click()
 }
 // A task-level success note has the very same hash as a rejected rework round.
 // Exercise the existing reader via the projected ROLE wire response, never a real source.
 const now=Date.now();
 function rejectedRound(round){
  return {round,commit,tree:'d'.repeat(40),steps:['submit','reject'].map((result,i)=>({
   role:i?'review':'development',result,host:'local',session:String(round*10+i).padStart(12,'0'),
   checked_at:now-1,completed_at:now-3000+round*100+i,source:'codex-thread-turn',
   native_role:null,native_role_missing:'not_reported',summary:i?'review_rejected':'candidate_submitted'
  }))}
 }
 observation={generation:board.generation,revision:board.revision,updated_at:stamp,receipt_revision:0,
  sequence:1,epoch_id:'f'.repeat(64),as_of:now,expires_at:now+60000,sessions:[],
  role_evidence:[{task_id:'a',scope:'personal',project:'同名',rounds:[rejectedRound(1),rejectedRound(2)]}]};
 await page.evaluate(()=>refresh());
 await page.locator('[data-id="a"] .task-title').click();
 const records=page.locator('#taskReader .task-records'),role=page.locator('#taskReader .reader-role-evidence');
 assert.match(await records.innerText(),/任务记载.*历史参考[\s\S]*未核实属于当前轮次[\s\S]*旧轮单测通过/);
 assert.ok((await records.innerText()).includes(commit));
 assert.ok((await role.innerText()).includes(commit));
 assert.match(await role.innerText(),/第 2 轮[\s\S]*复审 · 退回/);
 assert.doesNotMatch(await role.innerText(),/旧轮单测通过|验收 · 通过/);
 assert.equal(await page.locator('#taskReader').getByText('验收证据',{exact:true}).count(),0);
 if(process.env.SHOTS){
  await records.scrollIntoViewIfNeeded();await records.evaluate(n=>n.scrollIntoView({block:'start'}));
  await page.screenshot({path:process.env.SHOTS+'same-hash.png'})
 }
 observation=null;await page.evaluate(()=>refresh());
 assert.equal(await role.locator('.role-round').count(),0);
 assert.match(await role.innerText(),/待核实/);
 assert.match(await records.innerText(),/历史参考/);
 await page.locator('.reader-close').click();
 console.log('PASS Feature/Bug/Enhance, same-hash rework rejection and unavailable ROLE');
 assert.equal(await page.locator('#approvalCount').textContent(),'1');
 assert.doesNotMatch(await page.locator('#approvalZone').textContent(),/等你处理/);
 await page.locator('#approvalToggle').click();
 assert.equal(await page.locator('[data-approval-id="P"]').count(),1);
 assert.equal(await page.locator('#board [data-id="P"]').count(),0);
 await page.evaluate(()=>el('catOverview').click());await page.waitForFunction(()=>!busy);
 assert.match(await page.locator('#overviewStats').innerText(),/1\s*待处理/);
 assert.doesNotMatch(await page.locator('#overviewStats').innerText(),/等你处理/);
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
 console.log('PASS compact cards, neutral count, responsive controls and evidence')
}finally{await browser.close()}