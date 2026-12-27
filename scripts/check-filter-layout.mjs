import {fillSearch} from './fixture-search.mjs';
import {launchBrowser,viewportOptions} from './launch-browser.mjs';
// Run with Node and playwright-core available via local dependencies or NODE_PATH.
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const base = 'https://fixture.invalid/';
const html = await (await worker.fetch(new Request(base), {})).text();
const long = 'LongUnbrokenName'.repeat(15);
const tasks = ['甲'+long, '乙', '设备与维护', '设备与维护'].map((project,i)=>({
  id:'T-'+i, project, name:'样例'+i+long, device:'设备'+i+(i%2?'':long), scope:'work',
  status:'working', summary:'样例', model:'测试', next:'测试', test:'', blocker:'', commit:''
}));
const projectKey=t=>JSON.stringify([t.scope,t.project]);
function board(url) {
  const query = url.searchParams.get('search') || '';
  const matches = tasks.filter(t=>[t.name,t.id,t.project,t.device].some(v=>v.toLowerCase().includes(query.toLowerCase())));
  const start=Number(url.searchParams.get('cursor'));
  const rows = matches.slice(start,start+2);
  const next_cursor=!url.searchParams.has('section') && start+2<matches.length ? String(start+2) : null;
  return {
    format:2, updated_at:'2026-01-01T00:00:00Z',generation:'test', revision:'a'.repeat(64), receipt_revision:0,
    persisted:true, constraints_persisted:true, focus:'all', start_requests:[], items:[],
    next_cursor,total:matches.length,total_tasks:tasks.length,total_constraints:tasks.length,
    snapshot:{updated_at:'2026-01-01T00:00:00Z',project:'合成',tasks:rows,events:[]},
    constraints:rows.map(t=>({task_id:t.id,parent_id:null,parent_version:'initial',display_markers:[],history_count:0}))
  };
}

const browser=await launchBrowser();
try {
  for (const width of [1366,1280,961,801,652,651,650,390,320]) {
    const mobile = width<=650;
    const page = await browser.newPage({viewport:{width,height:850},...viewportOptions(mobile),serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(3500);
    await page.route('**/*',route=>{
      const url = new URL(route.request().url());
      if (url.origin+'/'===base && route.request().method()==='GET') {
        if (url.pathname==='/api/v2/coordinator-observation') return route.fulfill({status:503,body:''});
        if (url.pathname==='/') return route.fulfill({contentType:'text/html',body:html});
        if (url.pathname==='/api/v2/board') return route.fulfill({json:board(url)});
      }
      errors.push(url.pathname);
      return route.abort();
    });
    for (const view of ['overview','dev','maintenance']) {
      await page.goto(base+'?view='+view);
      const flow=view==='overview';
      const search=page.locator(flow?'#flowSearch':'#search');
      const toggle=page.locator(flow?'#flowToggle':'#filterToggle');
      const set=page.locator(flow?'#flowSet':'#filterSet');
      const device=page.locator(flow?'#flowDevice':'#devicePicker');
      const reset=page.locator(flow?'#flowReset':'#resetFilters');
      await page.waitForFunction(()=>document.querySelector('#connection').textContent==='已同步');
      assert.equal(await page.locator('[data-category][aria-pressed=true]').getAttribute('data-category'),view);
      assert.equal(await page.locator('#categoryOverviewCount').textContent(),'4');
      const check=async()=>{
        const bar=await search.locator('..').boundingBox();
        const left=await search.boundingBox();
        const right=await (mobile?toggle:set).boundingBox();
        assert.ok(Math.abs(left.x-bar.x)<1 && left.x+left.width<right.x &&
          Math.abs(right.x+right.width-bar.x-bar.width)<1 && Math.abs(left.y-right.y)<1,
          JSON.stringify({width,view,bar,left,right}));
        const sizes=await set.locator('select:visible,button:visible').evaluateAll(nodes=>nodes.map(n=>[n.id,n.offsetWidth,n.offsetHeight]));
        for(const [id,w,h] of sizes){
          assert.ok(w>=(/reset/i.test(id)?44:80) && h>=(width<=960?44:36),JSON.stringify({width,view,sizes}));
        }
        assert.ok(await search.locator('..').evaluate(node=>
          document.documentElement.scrollWidth<=innerWidth && node.scrollWidth<=node.clientWidth &&
          [...node.querySelectorAll('button,select,input')].every(n=>n.getBoundingClientRect().right<=innerWidth)
        ),width+' '+view+' overflow');
      };
      await check();
      if(flow){
        const chip=page.locator('#assignmentLegend button').filter({hasText:tasks[0].device});
        if(mobile)await chip.tap();else await chip.click();
        await page.waitForFunction(()=>!document.getElementById('metaDetail').hidden);
        assert.ok((await page.locator('#metaDetail').innerText()).includes(tasks[0].device));
        await check();
        await page.keyboard.press('Escape');
        await page.locator('#assignmentClear').click();
        assert.equal(await device.inputValue(),'');
      }
      if(mobile) await search.tap();
      const index=view==='maintenance'?2:0;
      await fillSearch(page,search,'样例'+index);
      assert.equal(await page.evaluate(()=>document.activeElement.id),flow?'flowSearch':'search');
      await page.keyboard.press('Tab');
      if(mobile){
        assert.ok(await toggle.evaluate(n=>n===document.activeElement && n.offsetHeight>=44));
        await toggle.tap();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Escape');
        assert.equal(await toggle.getAttribute('aria-expanded'),'false');
        assert.ok(await toggle.evaluate(n=>n===document.activeElement));
        await toggle.tap();
      } else assert.ok(await set.evaluate(n=>n.contains(document.activeElement)));
      const results=page.locator(flow?'#projectFlowList':'#board');
      assert.ok((await results.innerText()).includes('样例'+index));
      assert.ok(!(await results.innerText()).includes('样例'+(index+1)));
      await device.selectOption(tasks[index+1].device);
      await check();
      assert.ok(!(await results.innerText()).includes('样例'+index));
      if(view!=='maintenance'){
        await page.locator(flow?'#flowProject':'#projectPicker').selectOption(projectKey(tasks[index]));
      }
      if(flow||!mobile)await page.locator(flow?'#flowStage':'#stagePicker').selectOption('working');
      if(view==='dev')await page.locator('#typePicker').selectOption('uncategorized');
      await device.selectOption(tasks[index].device);
      assert.equal(await device.inputValue(),tasks[index].device);
      await device.blur();
      if(!mobile){
        await device.hover();
        assert.ok(await page.locator('#metaDetail').isVisible());
      }
      await device.focus();
      assert.ok((await page.locator('#metaDetail').innerText()).includes(tasks[index].device));
      await check();
      if(width===651 && view==='dev')console.log(await set.locator('select:visible, button:visible').evaluateAll(nodes=>nodes.map(n=>[n.id,n.offsetWidth,n.offsetHeight])));
      assert.ok(await reset.isVisible());
      assert.ok((await results.innerText()).includes('样例'+index));
      assert.ok(!(await results.innerText()).includes('样例'+(index+1)));
      if(mobile) await reset.tap(); else await reset.click();
      assert.equal(await search.inputValue(),'');
      assert.equal(await device.inputValue(),'');
      assert.equal(await page.evaluate(()=>document.activeElement.id),flow?'flowProject':'search');
      await device.selectOption(tasks[index+1].device);
      if(view!=='maintenance')await page.locator(flow?'#flowProject':'#projectPicker').selectOption(projectKey(tasks[1]));
      await check();
      assert.ok((await results.innerText()).includes('样例'+(index+1)));
      await reset.click();
      await fillSearch(page,search,'T-3');
      assert.equal(await page.locator('#categoryOverviewCount').textContent(),'4');
      assert.equal((await results.innerText()).includes('样例3'),view!=='dev');
      await fillSearch(page,search,tasks[3].name);
      assert.equal((await results.innerText()).includes('样例3'),view!=='dev');
      await fillSearch(page,search,'不存在的合成任务');
      assert.ok(!(await results.innerText()).includes('样例'));
      await fillSearch(page,search,'');
      await check();
      assert.deepEqual(errors,[]);
      console.log(width,view,'OK');
    }
    await page.close();
  }
} finally { await browser.close(); }
