// Synthetic Worker HTML and actual inline functions, no real board access.
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
const html=await(await worker.fetch(new Request('https://fixture.invalid/'),{})).text();
const script=html.split('<script>')[1].split('</script>')[0];
new Function(script); // real inline page parses
const from=(a,b)=>{const start=script.indexOf(a),end=script.indexOf(b,start);assert.ok(start>=0&&end>start,a);return script.slice(start,end)};
const helper=from('function taskKey(', 'function cardFor(').split('\nfunction ')[0];
assert.match(helper,/^function taskKey/);
const queryFn=script.match(/function taskSearchQuery\(value,lowercase=false\)\{[^\n]+\}/)[0];
const search=script.match(/function matchesTask\(t,q,includeJournal=true\)\{[^\n]+\}/)[0];
const searchKey=script.match(/function searchKey\(value\)\{[^\n]+\}/)[0];
const evaluate=new Function('assert',`return async()=>{
 let copied=[],notices=[],selected=[],reject=false;
 const make=(tag,cls,text)=>({tag,cls,textContent:text,dataset:{},attrs:{},listeners:{},isConnected:true,setAttribute(k,v){this.attrs[k]=v},addEventListener(k,fn){this.listeners[k]=fn}});
 const navigator={clipboard:{async writeText(value){if(reject)throw Error('denied');copied.push(value)}}};
 const window={getSelection:()=>({selectAllChildren:n=>selected.push(n.textContent)})};
 const announce=s=>notices.push(s);
 ${helper}
 const id='TASK-01/嵌套<&-A\\u030A-'+ 'Ab'.repeat(100),t={id};
 const nested=taskKey(t,'flow-id'),button=taskKey(t,'task-id',true);
 assert.equal(nested.tag,'span');assert.equal(button.tag,'button');assert.equal(button.type,'button');
 assert.equal(button.attrs['aria-label'],'复制任务编号 '+id);
 for(const n of [nested,button]){
  assert.equal(n.textContent,id);assert.equal(n.dataset.taskKey,id);assert.ok(n.title.includes(id));
  assert.ok(n.cls.includes('task-key'));
  let stop=0,prevent=0;
  const e={stopPropagation(){stop++},preventDefault(){prevent++}};
  n.listeners.pointerdown(e);await n.listeners.click(e);
  assert.equal(stop,2);assert.equal(prevent,1);
 }
 assert.deepEqual(copied,[id,id]); // exact raw canonical id, no '#' added
 assert.ok(notices.every(x=>x.includes(id)));
 reject=true;await nested.listeners.click({stopPropagation(){},preventDefault(){}});
 assert.deepEqual(selected,[id]);assert.match(notices.at(-1),/手动复制/);
 nested.isConnected=false;await nested.listeners.click({stopPropagation(){},preventDefault(){}});
 assert.deepEqual(selected,[id]);assert.match(notices.at(-1),/无法复制/);
}`);
await evaluate(assert)();
const runSearch=new Function('assert',`const matchTerm='',historyMatches=new Set();${searchKey}\n${queryFn}\n${search}\nconst a={id:'ABC-01',name:'Alpha'},b={id:'ABC-010',name:'mentions ABC-01'},lower={id:'abc-01',name:'Lower'},composed={id:'Å'},decomposed={id:'A\\u030A'};assert.equal(matchesTask(a,'ABC-01'),true);assert.equal(taskSearchQuery(' ABC-01 ',true),'abc-01');assert.equal(taskSearchQuery(' ABC-01 '),'ABC-01');assert.equal(matchesTask(a,taskSearchQuery('#ABC-01')),true);assert.equal(matchesTask(lower,taskSearchQuery('#ABC-01')),false);assert.equal(matchesTask(b,'#ABC-01'),false);assert.equal(matchesTask(b,'ABC-01'),true);assert.equal(matchesTask(a,'#abc-01'),false);assert.equal(matchesTask(lower,'#abc-01'),true);assert.equal(matchesTask(composed,'#Å'),true);assert.equal(matchesTask(decomposed,'#Å'),false);assert.equal(matchesTask(decomposed,'#A\\u030A'),true);assert.equal(matchesTask(composed,'#A\\u030A'),false);assert.equal(matchesTask(decomposed,'Å'),true);const literal={id:' A\\u030A-<& '};assert.equal(matchesTask(literal,taskSearchQuery('#'+literal.id)),true);assert.equal(matchesTask(literal,taskSearchQuery('#'+literal.id.trim())),false);`);
runSearch(assert);
assert.equal((script.match(/taskSearchQuery\(el\('search'\)\.value,true\)/g)||[]).length,3);
assert.match(script,/taskSearchQuery\(el\('flowSearch'\)\.value\)/);
assert.doesNotMatch(script,/el\('search'\)\.value\.toLowerCase\(\)\.trim\(\)/);
// The former independent surfaces use the same canonical task key. The normal
// navigation target remains the row/reader, not a nested button.
for(const usage of ["taskKey(t,'flow-id')","taskKey(t,'causal-id')","taskKey(t,'family-id')","taskKey(t,'track-id')","taskKey(t,'task-id',true)","taskKey(t,'reader-id',true)","taskKey(t,'reader-full-id',true)","taskKey(t,'approval-task-key',true)","taskKey(t,'block-task-key')","item.append(b,taskKey(other,'relation-id',true))","item.append(row,taskKey({id:d.id},'wait-task-key',true))","taskKey(t,'agent-task-key',true)"]){assert.ok(script.includes(usage),usage)}
assert.match(html,/\.task-key\{[^}]*text-overflow:ellipsis[^}]*user-select:all/);
assert.match(html,/\.reader-fields \.task-key\{[^}]*white-space:normal[^}]*overflow-wrap:anywhere/);
assert.match(html,/\.family-title\{[^}]*text-overflow:ellipsis[^}]*white-space:nowrap/);
assert.match(script,/function jumpToTask\(t,restoreOrigin,panel=null\)/);assert.match(script,/jumpToTask\(t,restoreOrigin,panel\?pinnedRelation\(\):null\)/);assert.match(script,/function bindReader\(trigger,t,opener=trigger\)/);
console.log('PASS real Worker page source, canonical ID raw copy/selection, event isolation, keyboard native button, exact #ID search, all task surfaces, no backend calls');
