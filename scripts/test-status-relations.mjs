import {launchBrowser,viewportOptions} from './launch-browser.mjs';
// Local browser smoke test. Use PLAYWRIGHT_CORE to point at a local
// playwright-core/index.mjs install. Every browser request is intercepted.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import worker from '../worker/index.js';
const output = process.env.SCREENSHOTS;
if (output) await mkdir(output, {recursive:true});
const tasks=[], constraints=[];
function task(id,name,status,deps=[],project='报表中心',parent_id=null){
  const device='Mac '+(tasks.length%2?'B':'A');
  const display_markers=[{stage:'任务分类',text:['feature','bug','improvement'][tasks.length%3]}];
  tasks.push({id,name,status,project,device,scope:'personal',summary:'测试',next:'检查',blocker:'',history:[]});
  constraints.push({task_id:id,parent_id,parent_version:1,blocked:!!deps.length,
    display_markers,history_count:1,dependency:deps.length?{text:JSON.stringify(deps)}:null});
}
task('T1','报表接口','working');
task('T2','权限校验','review');
task('T3','导出明细','blocked',['T1']);
task('T4','打印预览','blocked',['T1']);
task('T5','分享报表','blocked',['T1','T2','T3','T8','T9']);
task('T6','生成链接','queued',['T5']);
task('T7','订阅日报','queued',[],'报表中心','T5');
task('T8','验证邮箱','testing',[],'账号服务');
task('T9','空态提示','deployed');
task('T10','登录表单','working',[],'账号服务');
task('T11','发送邮件','queued',['T6'],'账号服务');
const board={format:2,persisted:true,constraints_persisted:true,receipt_revision:0,start_requests:[],
  updated_at:'2026-12-26T00:00:00Z',generation:'demo',revision:'a'.repeat(64),total:tasks.length,total_tasks:tasks.length,total_constraints:tasks.length,
  snapshot:{project:'报表中心',updated_at:'2026-12-26T00:00:00Z',tasks,events:[]},constraints,items:[]};
const browser=await launchBrowser();
const errors=[],writes=[];
async function check(mobile){
  const fixture=structuredClone(board);
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},
    ...viewportOptions(mobile),reducedMotion:mobile?'reduce':'no-preference'});
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=='GET')writes.push(req.url());
    if(url.origin==='http://127.0.0.1:4178'&&req.method()==='GET'){
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:await (await worker.fetch(new Request(req.url()),{})).text()});
      if(url.pathname==='/api/v2/board')return route.fulfill({json:fixture});
    }
    return route.abort();
  });
  const card=id=>page.locator('.flow-task[data-task-id="'+id+'"]');
  const paths=page.locator('.dependency-edge-path');
  const press=locator=>mobile?locator.tap():locator.click();
  const shot=async name=>{
    if(!output)return;
    await page.waitForTimeout(180);
    await page.screenshot({path:output+'/'+name+'.png'});
  };
  await page.goto('http://127.0.0.1:4178/?view=overview');
  await press(page.locator('[data-flow-view=status]'));
  await card('T5').waitFor();
  await page.waitForTimeout(150);
  assert.equal(await paths.count(),0);
  await shot(mobile?'mobile-default':'desktop-default');
  await press(card('T5').locator('.pair-name'));
  await page.waitForTimeout(150);
  await shot(mobile?'mobile':'desktop');
  const panel=page.locator('#statusRelations');
  const key=card('T5').locator('..').locator('.wait-key');
  const edges=async expected=>{
    const actual=await paths.evaluateAll(nodes=>nodes.map(p=>p.dataset.from+'>'+p.dataset.to).sort());
    assert.deepEqual(actual,expected.sort());
  };
  const checkLayout=async()=>{
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
    const problems=await page.evaluate(()=>{
      const problems=[];
      if(document.documentElement.scrollWidth>innerWidth)problems.push('horizontal scroll');
      const cards=[...document.querySelectorAll('.flow-task')];
      const boxes=cards.map(c=>c.getBoundingClientRect());
      for(const c of cards){
        const agent=c.parentNode.querySelector('.agent-open'),lock=c.parentNode.querySelector('.wait-key');
        if(c.querySelector('.pair-meta').scrollWidth>c.querySelector('.pair-meta').clientWidth+1)problems.push('metadata overflow '+c.dataset.taskId);
        if(agent&&lock&&agent.getBoundingClientRect().right>lock.getBoundingClientRect().left)problems.push('agent overlap '+c.dataset.taskId);
      }
      if(new Set(boxes.map(b=>b.height)).size>1)problems.push('uneven heights');
      for(const p of document.querySelectorAll('.dependency-edge-path')){
        const box=p.ownerSVGElement.getBoundingClientRect();
        const length=p.getTotalLength();
        const end=p.getPointAtLength(length);
        const target=boxes[cards.findIndex(c=>c.dataset.taskId===p.dataset.to)];
        if(Math.min(Math.abs(end.x+box.left-target.left),Math.abs(end.x+box.left-target.right))>1||Math.abs(end.y+box.top-(target.top+target.bottom)/2)>1)problems.push('arrow misaligned');
        for(let i=0;i<length;i+=2){
          const v=p.getPointAtLength(i),x=v.x+box.left,y=v.y+box.top;
          if(boxes.some(b=>x>b.left+1&&x<b.right-1&&y>b.top+1&&y<b.bottom-1)){
            problems.push('edge intersects task '+p.dataset.from);break;
          }
        }
        if(getComputedStyle(p).animationName!=='none')problems.push('moving edge');
      }
      return problems;
    });
    assert.deepEqual(problems,[],JSON.stringify(page.viewportSize())+' '+problems);
  };
  const upstream=['T1>T5','T2>T5','T3>T5','T8>T5'];
  await edges(mobile?[]:upstream);
  assert.equal(await panel.locator('.before-list button[data-reader-id]').count(),5);
  assert.equal(await panel.locator('.before-list button.relation-id').count(),5);
  assert.match(await panel.innerText(),/已折叠/);
  assert.equal(await page.locator('.relation-before').count(),4);
  assert.equal(await card('T7').getAttribute('aria-expanded'),null);
  assert.equal(await page.locator('.relation-after').count(),0);
  await checkLayout();
  await press(panel.locator('button.relation-toggle'));
  await edges(mobile?[]:[...upstream,'T5>T6']);
  assert.equal(await page.locator('.relation-after').count(),1);
  await checkLayout();
  await shot(mobile?'mobile-downstream':'desktop-downstream');
  const toggle=panel.locator('button.relation-toggle');
  await press(toggle);
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await panel.locator('.after-list').isVisible(),false);
  await edges(mobile?[]:upstream);
  await press(toggle);
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.ok(await panel.locator('.after-list').isVisible());
  await edges(mobile?[]:[...upstream,'T5>T6']);
  if(!mobile){
    await page.emulateMedia({reducedMotion:'reduce'});
    for(const width of [1150,961,960,390,360,1440]){
      await page.setViewportSize({width,height:660});
      await page.evaluate(()=>window.scrollTo(0,210));
      await checkLayout();
      await edges(width>960?[...upstream,'T5>T6']:[]);
    }
  }
  await press(panel.getByText('取消 ×'));
  await edges([]);
  assert.equal(await panel.count(),0);
  await press(key);
  assert.equal(await panel.count(),1);
  await press(key);
  assert.equal(await panel.count(),0);
  await press(card('T1').locator('.pair-name'));
  await edges(mobile?[]:['T1>T3','T1>T4','T1>T5']);
  assert.equal(await page.locator('.relation-after').count(),3);
  await shot(mobile?'mobile-shared':'desktop-shared');
  await press(page.locator('.project-flow-head h3').first());
  assert.equal(await panel.count(),0);
  await edges([]);
  if(!mobile){
    await card('T5').hover();
    await edges(upstream);
    await page.mouse.move(1,1);
    await edges([]);
    await card('T5').focus();
    await page.keyboard.press('Tab');
    assert.ok(await key.evaluate(n=>document.activeElement===n));
    await edges(upstream);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').textContent(),'任务详情 ›');
    await page.keyboard.press('Escape');
    assert.ok(await key.evaluate(n=>document.activeElement===n));
    await edges([]);
    await page.keyboard.press('Space');
    assert.equal(await panel.count(),1);
    await page.keyboard.press('Escape');
    await press(card('T5').locator('..').locator('.agent-open'));
    await page.locator('#agentDetail').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#agentDetail').waitFor({state:'hidden'});
    await press(page.locator('.flow-fold').first());
    await press(card('T5').locator('.pair-name'));
    await edges([...upstream,'T9>T5']);
    await checkLayout();
    assert.equal(await paths.and(page.locator('.satisfied')).count(),1);
  }
  if(mobile)await press(page.locator('#flowToggle'));
  await page.selectOption('#flowProject',JSON.stringify(['personal','报表中心']));
  assert.equal(await panel.count(),0);
  await press(card('T5').locator('.pair-name'));
  assert.match(await panel.innerText(),/筛选外/);
  assert.equal(await page.locator('[data-from=T8]').count(),0);
  await page.selectOption('#flowStage','blocked');
  assert.equal(await panel.count(),0);
  await press(card('T5').locator('.pair-name'));
  await edges(mobile?[]:['T3>T5']);
  await press(page.locator('#flowReset'));
  assert.equal(await panel.count(),0);
  await page.selectOption('#flowDevice','Mac A');
  await press(card('T5').locator('.pair-name'));
  await edges(mobile?[]:['T1>T5','T3>T5','T9>T5']);
  await press(page.locator('#flowReset'));
  await press(card('T1').locator('.pair-name'));
  for(const mode of ['family','dependency','status']){
    await press(page.locator('[data-flow-view='+mode+']'));
    assert.equal(await panel.count(),0);
    await edges([]);
  }
  fixture.constraints.find(g=>g.task_id==='T10').dependency={text:JSON.stringify(['T1','T2','T3','T4','T5','T6','missing'])};
  await press(page.locator('#refresh'));
  await page.locator('.wait-slot:has([data-task-id="T10"])').waitFor();
  await press(card('T10').locator('.pair-name'));
  await edges([]);
  assert.equal(await page.locator('.relation-before').count(),6);
  assert.match(await panel.innerText(),/无法定位 missing/);
  await press(card('T6').locator('.pair-name'));
  await press(panel.getByText('任务详情 ›'));
  const reader=page.locator('#taskReader');
  await reader.waitFor();
  assert.match(page.url(),/view=overview/);
  assert.equal(await reader.locator('#readerName').textContent(),'生成链接');
  await press(reader.locator('.reader-close'));
  assert.equal(await reader.count(),0);
  assert.equal(await panel.count(),1);
  assert.ok(await panel.getByText('任务详情 ›').evaluate(b=>b===document.activeElement));
  await page.keyboard.press('Escape');
  assert.equal(await panel.count(),0);
  // Only an explicit locate action leaves the overview.
  await press(card('T6').locator('.pair-name'));
  const row=panel.locator('.before-list button').filter({hasText:'分享报表'});
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async id=>window.copied=id}}));
  await press(panel.locator('.before-list .relation-id[data-task-key=T5]'));
  assert.equal(await page.evaluate(()=>window.copied),'T5');
  assert.equal(await reader.count(),0);
  await page.evaluate(()=>window.copied=null);
  await press(row);
  assert.equal(await page.evaluate(()=>window.copied),null,'row center copied ID instead of opening detail');
  assert.match(page.url(),/view=overview/);
  await press(reader.getByText('定位任务',{exact:true}));
  await page.locator('#board [data-id="T5"].spotlight').waitFor();
  assert.match(page.url(),/view=dev/);
  await page.close();
  console.log(mobile?'Mobile touch passed':'Desktop, keyboard and resizing passed');
}
try{
  await check(false);
  await check(true);
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log('No page errors or write requests');
}finally{await browser.close()}
