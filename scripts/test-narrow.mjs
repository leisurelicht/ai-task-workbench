// BROWSER=chrome|firefox|webkit PLAYWRIGHT_CORE=/path/to/index.mjs node scripts/test-narrow.mjs
// One isolated page per engine. Optional SCREENSHOTS points to an existing directory.
// FIRST must be 24/24 per engine. REACHABLE includes separate diagnostic offsets.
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
  if(url.pathname==='/api/v2/board')return route.fulfill({json:board});
  return route.fulfill({status:404})
 });
 // No writes are expected, even on orientation changes or keyboard selection.
 await page.addInitScript(()=>{
  window.stageAudit={writes:[],scrolls:[]};
  for(const key of ['setItem','removeItem','clear']){
   const original=Storage.prototype[key];
   Storage.prototype[key]=function(...args){
    window.stageAudit.writes.push([key,args[0]]);
    return original.apply(this,args)
   }
  }
  for(const key of ['scrollTo','scrollBy','scroll']){
   const original=window[key];
   window[key]=function(...args){
    window.stageAudit.scrolls.push([key,args[0]?.top??args[1]]);
    return original.apply(this,args)
   }
  }
 });
 const sizes=[[320,568],[375,812],[390,844]];
 const targets=['.task-title','.grip','.task-open','.task-id','.status','.task-kind','.project-label','.card-device'];
 const problems=[],misses=[],shots=process.env.SCREENSHOTS;
 const check=(ok,...detail)=>{if(!ok)problems.push(detail)};
 const bar=page.locator('#mobileStageSwitch');
 const frames=()=>page.evaluate(async()=>{
  await document.fonts.ready;
  for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)
 });
 async function viewport(width,height,zoom){
  await page.setViewportSize({width,height});
  await page.evaluate(z=>document.documentElement.style.zoom=String(z),zoom);
  await page.waitForTimeout(180);
  await frames()
 }
 await page.goto('https://fixture.invalid/?view=dev');
 await page.waitForSelector('[data-id="A"]');
 const storage=()=>page.evaluate(()=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage)]);
 const initial=await storage();
 // Same fixture, selectors, center action and hit predicate as the compact-layout baseline.
 // One invocation per sample. Never substitute a sibling, ancestor or alternate point.
 async function measure(sel,pos){
  return page.locator('[data-id=A] '+sel).evaluate(async(n,pos)=>{
   const r=n.getBoundingClientRect();
   n.scrollIntoView({behavior:'instant',block:'center'});
   window.scrollBy({top:n.getBoundingClientRect().top+r.height/2-innerHeight*pos,behavior:'instant'});
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   const b=n.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2,z=document.elementFromPoint(x,y);
   const hit=!!z&&n.contains(z)&&b.bottom<=innerHeight+1&&b.top>=-1;
   return {target:n.className,w:n.offsetWidth,h:n.offsetHeight,x,y,hit,blockedBy:hit?null:z?.className}
  },pos)
 }
 async function touch(width,height,result,phase){
  await page.touchscreen.tap(result.x,result.y);
  const reader=page.locator('#taskReader'),close=reader.locator('.reader-close');
  if(!await reader.isVisible()){problems.push([phase,width,'title tap']);return}
  if(shots)await page.screenshot({path:shots+'/'+phase+width+'reader.png'});
  const box=await close.boundingBox();
  const reachable=box&&box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=height+1;
  check(reachable,phase,width,'reader close',box);
  if(reachable)await close.tap();else await page.keyboard.press('Escape');
  check(!await reader.isVisible(),phase,width,'reader still visible');
  console.log(phase,width,'reader close',box,reachable)
 }
 let first=0,samples=0;
 for(const [width,height] of sizes){
  await viewport(width,height,2);
  for(const sel of targets){
   const result=await measure(sel,.5);
   console.log('first',width,sel,JSON.stringify(result));
   samples++;
   if(result.hit)first++;else misses.push({width,height,sel});
   if(!['.status','.task-kind'].includes(sel))check(result.w>=44&&result.h>=44,width,sel,'size',result);
   if(shots&&['.status','.task-title'].includes(sel))await page.screenshot({path:shots+'/'+width+sel+'.png'});
   if(sel==='.task-title'&&result.hit)await touch(width,height,result,'first')
  }
 }
 console.log('FIRST',first,'/',samples);
 check(first===24&&samples===24,'first center hits',first,samples,misses);
 // Separate diagnostic pass only after the strict verdict. Its hits cannot clear failures.
 let reachable=first;
 for(const [width,height] of sizes){
  const failed=misses.filter(m=>m.width===width);
  if(!failed.length)continue;
  await viewport(width,height,2);
  for(const {sel} of failed){
   for(const pos of [.72,.86,.94,.3]){
    const result=await measure(sel,pos);
    console.log('diagnostic',width,sel,pos,JSON.stringify(result));
    if(!result.hit)continue;
    reachable++;
    if(sel==='.task-title')await touch(width,height,result,'diagnostic');
    break
   }
  }
 }
 console.log('REACHABLE including diagnostics',reachable,'/',samples);
 check(reachable===24,'reachability',reachable);

 const labels={all:'全部状态',queued:'待排期',working:'开发中',testing:'验收 / 复审',blocked:'有阻塞',done:'已结束'};
 const normal=[10,3,1,0,1,5];
 // Range rectangles detect wraps even when flex/grid boxes themselves fit.
 async function inspect(tag,counts,selected='all',regular=false){
  await frames();
  const info=await bar.evaluate((root,{labels,counts,selected,regular})=>{
   const issues=[],rect=n=>n.getBoundingClientRect(),box=rect(root),buttons=[...root.querySelectorAll('button[data-state]')];
   const within=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;
   const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
   const textRects=(node,skip)=>{
    const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),out=[];
    for(let t=walker.nextNode();t;t=walker.nextNode()){
     if(skip?.contains(t)||!t.data.trim())continue;
     const range=document.createRange();range.selectNodeContents(t);
     out.push(...[...range.getClientRects()].filter(r=>r.width>0&&r.height>0))
    }
    return out
   };
   const order=buttons.map(b=>b.dataset.state);
   if(order.join()!==Object.keys(labels).join())issues.push(['stages',order]);
   if(document.documentElement.scrollWidth>innerWidth+1||box.left< -1||box.right>innerWidth+1||root.scrollWidth>root.clientWidth+1)issues.push('horizontal overflow');
   const geometry=buttons.map((b,i)=>{
    const id=b.dataset.state,r=rect(b),c=b.querySelector('.count');
    if(!c){issues.push([id,'no count']);return []}
    const copy=b.cloneNode(true);copy.querySelector('.count').remove();
    const label=copy.textContent.trim().replace(/\s+/g,' '),value=c.textContent.trim();
    if(label!==labels[id]||value!==String(counts[i]))issues.push([id,'content',label,value,counts[i]]);
    if(b.getAttribute('aria-pressed')!==String(id===selected))issues.push([id,'selection']);
    if(b.offsetWidth<44||b.offsetHeight<44||!within(r,box)||b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1)issues.push([id,'box',b.offsetWidth,b.offsetHeight]);
    if(buttons.slice(0,i).some(other=>overlaps(r,rect(other))))issues.push([id,'overlapping buttons']);
    const title=textRects(b,c),digits=textRects(c);
    for(const [name,parts] of [['label',title],['count',digits]]){
     if(!parts.length||parts.some(p=>Math.abs(p.top-parts[0].top)>1||!within(p,r)))issues.push([id,name,'fragmented or clipped',parts.length]);
    }
    if(!within(rect(c),r)||digits.some(d=>!within(d,rect(c)))||title.some(t=>overlaps(t,rect(c))))issues.push([id,'badge overlap or clipping']);
    return [r.left-box.left,r.top-box.top,r.width,r.height]
   });
   const columns=geometry.filter(g=>Math.abs(g[1]-geometry[0][1])<1).length;
   const position=getComputedStyle(root).position;
   if(regular&&(columns!==3||position!=='sticky'))issues.push(['normal layout',columns,position]);
   return {issues,columns,position,ratio:box.height/innerHeight,geometry}
  },{labels,counts,selected,regular});
  // Height ratio is diagnostic only. No pass/fail threshold based on scrolling.
  console.log(tag,info.columns,info.position,info.ratio.toFixed(3),JSON.stringify(info.issues));
  check(!info.issues.length,tag,info.issues);
  return info
 }
 const reset=()=>page.evaluate(()=>{renderBoard();window.scrollTo({top:0,behavior:'instant'})});
 async function stable(tag){
  const sample=()=>bar.evaluate(root=>[scrollX,scrollY,getComputedStyle(root).position,
   ...[root,...root.querySelectorAll('button')].flatMap(n=>{
    const b=n.getBoundingClientRect();return [b.x,b.y,b.width,b.height]
   })]);
  await frames();
  const before=await sample();
  for(let i=0;i<3;i++){
   await frames();
   const after=await sample();
   if(before.length!==after.length||after.some((v,j)=>typeof v==='number'?Math.abs(v-before[j])>1:v!==before[j])){
    problems.push([tag,'unstable',before,after]);break
   }
  }
 }
 // Drive the real filter renderer with synthetic rows, without adding 999 cards to the board.
 for(const [width,height] of sizes)for(const zoom of [2,1]){
  await viewport(width,height,zoom);
  await reset();
  const tag=width+'@'+zoom,regular=zoom===1&&width>=375;
  const initialLayout=await inspect(tag,normal,'all',regular);
  for(const n of [0,9,99,999]){
   for(const i of (n?[1,2,3,4,5]:[1])){
    const id=Object.keys(labels)[i];
    await page.evaluate(({n,id})=>{
     const rows=Array.from({length:n},(_,j)=>({id:'sample-'+j,project:'同名',scope:'work',status:id==='done'?'merged':id}));
     renderMobileStages(rows,[],'')
    },{n,id});
    const counts=[n,0,0,0,0,0];counts[i]=n;
    await inspect(tag+' '+id+'='+n,counts,'all',regular&&n<=9)
   }
  }
  await reset();
  const restored=await inspect(tag+' restored',normal,'all',regular);
  check(restored.columns===initialLayout.columns&&restored.position===initialLayout.position,tag,'not restored');
  await stable(tag);
  // Scrolling alone must not change the layout policy or button geometry.
  await bar.evaluate(root=>window.scrollBy({top:root.getBoundingClientRect().top+80,behavior:'instant'}));
  const scrolled=await inspect(tag+' scrolled',normal,'all',regular);
  check(scrolled.position===restored.position&&scrolled.columns===restored.columns&&
   scrolled.geometry.every((row,i)=>row.every((v,j)=>Math.abs(v-restored.geometry[i][j])<=1)),tag,'layout changed on scroll')
 }
 // Normal view actually pins after scrolling, not just a CSS declaration.
 for(const [width,height] of sizes.slice(1)){
  await viewport(width,height,1);
  await reset();await frames();
  await bar.evaluate(root=>root.scrollIntoView({block:'start',behavior:'instant'}));
  await page.evaluate(()=>window.scrollBy({top:100,behavior:'instant'}));
  await frames();
  check(Math.abs((await bar.boundingBox()).y)<=1,width,'not pinned');
  await stable('pinned '+width)
 }
 await viewport(320,568,2);
 await reset();await frames();
 const queued=bar.locator('[data-state=queued]');
 // Playwright WebKit on macOS uses Option+Tab for all controls, including buttons.
 // This native control protocol was verified on macOS; other systems are not yet verified.
 // Fix the key pair before testing. Never retry with a different key or refocus between presses.
 const [forward,reverse]=process.platform==='darwin'&&browser.browserType().name()==='webkit'?['Alt+Tab','Alt+Shift+Tab']:['Tab','Shift+Tab'];
 await queued.evaluate(n=>n.focus({preventScroll:true}));
 check(await queued.evaluate(n=>n===document.activeElement),'initial keyboard focus');
 await page.keyboard.press(forward);
 check(await bar.locator('[data-state=working]').evaluate(n=>n===document.activeElement),'keyboard order');
 await page.keyboard.press(reverse);
 check(await queued.evaluate(n=>n===document.activeElement),'reverse keyboard order');
 await bar.evaluate(root=>{
  window.scrollBy({top:root.getBoundingClientRect().top+12,behavior:'instant'});
 });
 await frames();
 const before=await bar.evaluate(root=>{
  window.stageAudit.scrolls.length=0;
  return {top:root.getBoundingClientRect().top,position:getComputedStyle(root).position,y:scrollY}
 });
 check(before.top<0&&before.position!=='sticky'&&before.position!=='fixed','expected in-flow bar above viewport',before);
 await page.keyboard.press('Enter');
 await frames();
 const after=await page.evaluate(()=>({y:scrollY,calls:window.stageAudit.scrolls.slice()}));
 console.log('selection at narrow width',before,after);
 if(before.top<0)check(!after.calls.length&&Math.abs(before.y-after.y)<=1,'unwanted pinned compensation',before,after);
 async function selection(tag){
  await inspect(tag,normal,'queued');
  check(await queued.evaluate(n=>n===document.activeElement),tag,'lost keyboard focus');
  check(await page.locator('#lane-queued').isVisible()&&!await page.locator('#lane-working').isVisible(),tag,'wrong visible lanes');
  await stable(tag)
 }
 await selection('keyboard');
 // Change only the available inline space and font, then rotate with the selection intact.
 await viewport(390,844,1);
 await selection('portrait');
 await page.evaluate(()=>renderMobileStages(Array.from({length:999},(_,j)=>({id:'sample-'+j,project:'同名',scope:'work',status:'testing'})),[],''));
 await inspect('selected count change',[999,0,0,999,0,0],'queued');
 check(await queued.evaluate(n=>n===document.activeElement),'count change lost keyboard focus');
 await page.evaluate(()=>renderBoard());
 await selection('count restored');
 const narrow=await page.addStyleTag({content:'#mobileStageSwitch{width:180px!important;max-width:100%}'});
 await selection('container');
 const larger=await page.addStyleTag({content:'#mobileStageSwitch button{font-size:14px!important}'});
 await selection('larger font');
 await larger.evaluate(n=>n.remove());await narrow.evaluate(n=>n.remove());
 await selection('size restored');
 await viewport(568,320,1);
 await selection('landscape');
 await viewport(375,812,1);
 await selection('portrait restored');
 await inspect('portrait sticky',normal,'queued',true);
 await bar.locator('[data-state=all]').evaluate(n=>n.focus({preventScroll:true}));
 await page.keyboard.press('Space');
 await inspect('space reset',normal,'all',true);
 check(await page.locator('#lane-working').isVisible(),'reset did not restore working');
 await stable('space reset');
 assert.deepEqual(await storage(),initial);
 assert.deepEqual(await page.evaluate(()=>window.stageAudit.writes),[]);
 // Independent native controls, after the board and storage checks. No app handlers.
 await page.goto('about:blank');
 await page.setContent('<!doctype html><input id="before"><button id="queued">Queued</button><button id="working">Working</button><input id="after">');
 await page.locator('#before').focus();
 const order=[];
 for(const key of [forward,forward,reverse]){
  await page.keyboard.press(key);
  order.push(await page.evaluate(()=>document.activeElement.id))
 }
 console.log('native buttons',forward,reverse,order);
 assert.deepEqual(order,['queued','working','queued']);
 assert.deepEqual(errors,[]);
 console.log('issues',problems.length);
 assert.equal(problems.length,0,JSON.stringify(problems.slice(0,3)))
}finally{await browser.close()}
