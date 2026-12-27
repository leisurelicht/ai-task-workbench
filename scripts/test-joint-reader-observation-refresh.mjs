// Pure synthetic actual served refresh/agentView/reader functions; no browser,
// remote site, platform Agent or network. COMPARE_WORKER can point at a prior
// isolated Worker module to reproduce the regression without changing source.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {default:worker}=await import(process.env.COMPARE_WORKER?pathToFileURL(process.env.COMPARE_WORKER).href:'../worker/index.js');
const html=await(await worker.fetch(new Request('https://fixture.invalid/'),{})).text(),script=html.split('<script>')[1].split('</script>')[0];
const part=(a,b)=>{const i=script.indexOf(a),j=script.indexOf(b,i);assert(i>=0&&j>i,a);return script.slice(i,j)};
const stamp='2026-01-01T00:00:00Z',task={id:'WORK',scope:'work',project:'SYNTH',status:'working',name:'SYNTH WORK'};
const x={persisted:true,constraints_persisted:true,revision:'a'.repeat(64),generation:'fixture',receipt_revision:0,updated_at:stamp,focus:'all',constraints:[{task_id:task.id,scope:task.scope,project:task.project,blocked:false,corrupt:false,parent_id:null,parent_version:1,history_count:3,display_markers:[]}],snapshot:{updated_at:stamp,tasks:[task],events:[]},start_requests:[]};
const now=Date.now(),session={host:'local',session:'f'.repeat(64),task_ids:[task.id],status:'running',source_state:'reported_active',wait_clear:true,completed_at:null,sampled_at:now};
const steps=(checked_at,result='reject')=>[{result:'submit',host:'local',session:'a'.repeat(12),checked_at},{result,host:'local',session:'b'.repeat(12),checked_at}];
const observation={generation:x.generation,revision:x.revision,receipt_revision:x.receipt_revision,sequence:1,epoch_id:'e'.repeat(64),as_of:now,expires:now+60000,sessions:[session],roleEvidence:[{task_id:task.id,project:task.project,scope:task.scope,rounds:[{round:1,commit:'a'.repeat(40),tree:'c'.repeat(40),steps:steps(now-1000)},{round:2,commit:'d'.repeat(40),tree:'e'.repeat(40),steps:steps(now,'clean')}]}]};
const ui=new Function('initial','first',[
`let x=initial, nextObs=first, data=null, revoked=false,boardGeneration=null,ideasBoardRevision=null,receiptRevision=null,boardGuardKey='',lastFrame='',lastDisplay='',constraintsReady=false,deviceSnapshot=null,coordinatorRun=0,coordinatorSnapshot=null,coordinatorExpiry=0,focus='all',priority=null,ordering=false,drag=false,keyboardDrag=false,prioritySaving=false,focusBusy=false,searchPending=false,deviceTimer;
 const document={visibilityState:'visible'},focusLabels={all:'全部'},startRequests=new Map(),submitting=new Set(),fences=[];
 let suspend=false,release,activeReader=null,shown=0,focused=null,roleHost,pagination={count:2,rows:['first','second']};
 const timers=new Map(),setTimeout=(fn,ms)=>{const id=timers.size+1;timers.set(id,fn);return id},clearTimeout=id=>timers.delete(id);
 const btn={setAttribute(){},removeAttribute(){}},el=id=>id==='agentDetail'?null:btn;btn.value='';
 const collectPages=async()=>structuredClone(x),loadPriority=async()=>{},loadCoordinator=async()=>{fences.push({ready:constraintsReady,label:agentView({id:'WORK'}).label});if(suspend)await new Promise(r=>release=r);return nextObs;},mergeRequests=()=>{},
 repaint=s=>{data=s},cancelJournal=()=>{},setTraceReadVersion=()=>{},overviewSync=()=>{},decisionItem=()=>null,displayKey=()=> 'fixed',renderDeviceGlance=()=>{},renderDevices=()=>{},maintenanceDevices=()=>{},findJournal=()=>{},closeCoordinatorDetail=()=>{},expireCoordinatorRead=()=>{};
 const taskById=id=>data?.tasks.find(t=>t.id===id),current='WORK';let revision,receipt,lastTrace;
 function make(tag,cls,text=''){return {tag,cls,textContent:text,children:[],append(...xs){this.children.push(...xs)},contains(n){return n===this||this.children.some(c=>c.contains(n))},replaceChildren(...xs){if(focused&&this.contains(focused))focused=null;this.children=xs},focus(){focused=this}};}
 const body={scrollTop:137,querySelector:()=>roleHost},tags={querySelector:()=>null},updateAgentChip=()=>{};
 const show=()=>{shown++;focused=null;pagination={count:0,rows:[]};roleHost=make('div')},finish=()=>{};
 roleHost=make('div');`,
 part('const noAgents=','// Keep admission high-water'),
 part('function applyCoordinatorSnapshot(','function inspectAgents('),
 part('function traceVersionOf(','function setTraceReadVersion('),
 part('function projectArchiveProjection(','let archiveUiRun'),
 part('function frameKey(','function restoreCoordinatorView'),
 `function openReader(){revision=ideasBoardRevision;receipt=receiptRevision;`,
 part('activeReader={syncObservation()','dialog.oncancel'),
 `activeReader.syncObservation();}
 return {refresh,openReader,role:()=>roleHost,shown:()=>shown,page:()=>pagination,focused:()=>focused,read:()=>data,sample:()=>coordinatorSnapshot,
 view:()=>agentView({id:'WORK'}),fences,replace(v,o){x=v;nextObs=o},hold(){suspend=true},release(){suspend=false;release()},waiting:()=>!!release};`
].join('\n'))(x,observation);
await ui.refresh();assert.equal(ui.view().label,'1/1');ui.openReader();
const previousRole=ui.role(),history=previousRole.children[2],summary=history.children[0],page=ui.page();
history.open=true;summary.focus();
const refreshed=structuredClone(observation);refreshed.sequence++;refreshed.roleEvidence[0].rounds[0].steps[0].checked_at++;
const same={...x,device_status:{checked_at:stamp}};ui.replace(same,refreshed);await ui.refresh();
if(process.env.ONLY_STALE!=='1'){
 assert.equal(ui.shown(),0,'same-revision observation/device refresh must not rebuild the reader');
 assert.equal(ui.role(),previousRole);assert.equal(ui.role().children[2],history);assert.equal(history.open,true);assert.equal(ui.focused(),summary);assert.equal(ui.page(),page);assert.equal(ui.page().count,2);
}
// Then real graph revision or guard changes revoke old UI immediately, even
// if coordinator/priority requests are not yet complete.
const changed=structuredClone(x);changed.revision='b'.repeat(64);const bound={...refreshed,revision:changed.revision,sequence:3};
ui.replace(changed,bound);ui.hold();const inflight=ui.refresh();
for(let i=0;i<20&&!ui.waiting();i++)await new Promise(r=>setImmediate(r));
assert.ok(ui.waiting());assert.equal(ui.fences.at(-1).ready,false);
assert.equal(ui.view().label,'待核实','old live must disappear before delayed auxiliary reads complete');
assert.equal(ui.sample(),null,'old coordinator snapshot must be cleared at invalidation');
ui.release();await inflight;assert.equal(ui.view().label,'1/1');assert.ok(ui.shown()>0);
console.log('PASS actual delayed refresh revokes stale live, same revision keeps expanded role history, pagination object, and focused summary; true revision changes rebuild');
