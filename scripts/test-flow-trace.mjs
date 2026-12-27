// Offline only. Optional stdout preview uses just the trace renderer, never board I/O.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from '../worker/index.js';

const html=await (await worker.fetch(new Request('https://fixture.invalid/?view=overview'),{})).text();
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const section=(a,b)=>{const i=script.indexOf(a),j=script.indexOf(b,i);assert.ok(i>=0&&j>i);return script.slice(i,j)};
const line=a=>section(a,'\n');
const trace=section('function projectRounds(','function renderOverview(');
const make=line('function make(tag,cls,text)');
const css=html.slice(html.indexOf('.turn-row{'),html.indexOf('</style>'));
assert.match(css,/height:58px;display:grid;grid-template-rows:20px 18px/);
assert.match(css,/prefers-reduced-motion:no-preference/);
assert.deepEqual([...css.matchAll(/\.(turn-\w+):after/g)].map(m=>m[1]),['turn-running']);
assert.doesNotMatch(trace,/fetch\(|localStorage|innerHTML|coordinatorSnapshot|\.status\b/);

function example(now){
 const records=new Map();
 function slot(id,round,role,state){
  const agent='S'+id,turn='fixture-'+id;
  records.set(turn,{taskId:'DEMO',agent,turn,round,role,state,current:true,
   ...(['waiting','running'].includes(state)?{waitingApproval:state==='waiting',waitingInput:false,sampledAt:now,expiresAt:now+120000}:{endedAt:now-1000})});
  return {agent,turn};
 }
 const plan={taskId:'DEMO',rounds:[
  [[slot(1,1,'开发','ended'),slot(2,1,'开发','ended')],[slot(3,1,'复审','ended')],[slot(4,1,'验收','rework')]],
  [[slot(5,2,'开发','ended')],[slot(6,2,'复审','waiting'),slot(7,2,'复审','running')],[null]]
 ]};
 return {plan,records};
}
const task=(id,name,parent_id=null)=>({id,name,project:'合成项目',scope:'work',_guard:{parent_id}});
const tasks=[task('DEMO','导出报表'),task('SUB','检查表头','DEMO'),task('ALT','同步目录')];
const entries=[{project:'合成项目',scope:'work',tasks}];
if(process.argv.includes('--preview')){
 console.log(`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
 <title>回合轨迹 · 离线合成预览</title><style>
 body{--sub:#566780;color:#1d3553;background:#f2f6fb;font:14px system-ui;margin:5% auto;padding:0 12px;max-width:860px}
 section{padding:0 16px;background:white;border-radius:14px}.project-flow-head{display:flex;align-items:center;gap:12px}.flow-count{margin-left:auto}
 ${css}</style><h2>项目流水 · 回合轨迹</h2><p>纯合成演示 · 所有 Agent 与状态均为模拟。120 秒后实时样本失效，刷新重播。</p>
 <main></main><script>${make}
 ${trace}
 ${example.toString()}
 const overviewScopeLabel=()=>'工作',tasks=${JSON.stringify(tasks)},now=Date.now(),{plan,records}=example(now);
 renderRoundTrace(document.querySelector('main'),[{project:'合成项目',scope:'work',tasks}],tasks,new Set(tasks.map(t=>t.id)),
 {lookup:id=>projectRounds(id,plan,key=>records.get(key),now),expanded:new Set(['DEMO'])});
 </script></html>`);
 process.exit(0);
}

class Element{
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={setProperty(){}};this.classList={remove(){},toggle(){}}}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
 setAttribute(k,v){this[k]=v}
 addEventListener(k,fn){this[k]=fn}
 all(){return [this,...this.children.flatMap(c=>c.all())]}
 querySelectorAll(q){assert.equal(q,'.turn-row[open]');return this.all().filter(c=>c.open)}
}
const buttons=[...html.matchAll(/data-flow-view="(\w+)"/g)].map(m=>{
 const b=new Element('button');b.dataset.flowView=m[1];return b;
});
assert.deepEqual(buttons.map(b=>b.dataset.flowView),['status','dependency','family','trace']);
const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,new Element('div'));return elements.get(id)};
const root=el('projectFlowList'),timers=[],noop=()=>{},now=200000;
let filter=()=>true,saved,dependency=0;
const ctx=vm.createContext({el,Date:{now:()=>now},setTimeout:(fn,ms)=>timers.push({fn,ms}),
 document:{createElement:t=>new Element(t),querySelector:el,querySelectorAll:q=>{assert.equal(q,'[data-flow-view]');return buttons}},
 localStorage:{getItem:()=>saved,setItem:(k,v)=>{assert.equal(k,'dev-board-overview-flow-v1');saved=v}},
 data:{tasks,events:[]},category:'overview',activeReader:null,assignmentFilter:null,causalChains:[],activeOverviewEdges:[],
 constraintsReady:true,decisionItems:new Map([['SUB',{kind:'确认 / 决定'}]]),
 clearSpotlight:noop,closeWait:noop,working:noop,pendingApproval:noop,done:noop,renderAssignments:noop,
 updateFlowFilters:()=>filter,overviewScope:t=>t.scope,overviewScopeLabel:g=>g.scope,
 directDependencies:()=>({items:[]}),dependencyCheck:()=>({items:[],invalid:false}),dependencyLabel:d=>d.id,statusLabel:t=>t.status||'待核实',queueDependencyDraw:noop,renderCausalProjects:()=>dependency++});
vm.runInContext([make,trace,line('let overviewFlowMode='),section('function renderOverview(','let activeOverviewEdges='),
 line("document.querySelectorAll('[data-flow-view]').forEach(b=>b.addEventListener")].join('\n'),ctx);
const rows=()=>root.all().filter(n=>n.tag==='details');
Object.assign(tasks[0],{status:'deployed',agent:'FAKE',rounds:[1],running:true});
Object.assign(tasks[1],{status:'blocked'});
const before=structuredClone(tasks);
buttons[3].click();
assert.equal(saved,'trace');assert.equal(buttons[3]['aria-pressed'],'true');
const decisionStat=el('overviewStats').children.find(n=>n.children.some(c=>c.textContent==='待处理'));
const blockedStat=el('overviewStats').children.find(n=>n.children.some(c=>c.textContent==='其他阻塞'));
assert.equal(decisionStat.children[0].textContent,1);assert.equal(blockedStat.children[0].textContent,0);
assert.equal(rows().length,2);assert.equal(root.all().filter(n=>n.textContent==='轨迹未知').length,2);
assert.ok(!root.all().some(n=>n.tag==='button'||n.className?.includes('turn-node')));
rows()[0].open=true;
filter=t=>t.id==='SUB';ctx.renderOverview(ctx.data);
assert.equal(rows().length,1);assert.ok(rows()[0].open);
assert.match(rows()[0].children[0].children[0].textContent,/筛选外主任务 · DEMO/);
filter=()=>false;ctx.renderOverview(ctx.data);assert.equal(rows().length,0);
filter=()=>true;buttons[1].click();assert.equal(dependency,1);assert.equal(saved,'dependency');
assert.deepEqual(tasks,before);

const {plan,records}=example(now);
const project=(time=now,p=plan)=>ctx.projectRounds('DEMO',p,k=>records.get(k),time);
assert.equal(project(now,null).length,0);
assert.equal(project(now,{...plan,taskId:'ALT'}).length,0);
for(const key of ['agent','turn']){
 const copy=structuredClone(plan);copy.rounds[1][0][0][key]=plan.rounds[0][0][0][key];
 assert.equal(project(now,copy).length,0);
}
const live=records.get('fixture-7');
for(const patch of [{taskId:'ALT'},{agent:'S2'},{turn:'other'},{role:'开发'},{round:1},{current:false},
 {sampledAt:now+1},{expiresAt:now+120001},{waitingInput:undefined},{endedAt:now},{state:'active'},{state:'ended'}]){
 records.set(live.turn,{...live,...patch});assert.equal(project()[1][1][1].state,'unknown');
}
records.set(live.turn,live);
assert.equal(project(now+120000)[1][1][1].state,'unknown');
assert.equal(project(now+120000)[0][2][0].state,'rework');
root.replaceChildren();
ctx.renderRoundTrace(root,entries,tasks,new Set(['DEMO']),{lookup:id=>id==='DEMO'?project():[]});
const nodes=root.all().filter(n=>n.className?.startsWith('turn-node'));
assert.deepEqual(nodes.map(n=>n.children[1].textContent),['已结束','已结束','已结束','退回返工','已结束','等待','运行中','未到']);
assert.ok(root.all().some(n=>n.textContent==='汇合 →'));
assert.equal(timers.length,2);
for(const timer of timers){assert.equal(timer.ms,120000);timer.fn()}
assert.ok(nodes.slice(5,7).every(n=>n.className==='turn-node turn-unknown'));
assert.equal(nodes[3].children[1].textContent,'退回返工');
console.log('PASS Worker overview click, filter, expansion, default isolation, parallel rounds, identity, wait, expiry and terminal evidence');
