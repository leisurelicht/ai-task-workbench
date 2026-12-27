// Verify merged P0 refresh fences use full validated graph but render an archive projection.
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
const html=await(await worker.fetch(new Request('https://fixture.invalid/'),{})).text(),script=html.split('<script>')[1].split('</script>')[0];
const part=(a,b)=>{const i=script.indexOf(a),j=script.indexOf(b,i);assert(i>=0&&j>i,a);return script.slice(i,j)};
const stamp='2026-01-01T00:00:00Z',task=(id,scope)=>({id,scope,project:'SYNTH Same project',status:'complete',name:id});
const main=task('MAIN','personal'),work=task('WORK','work');
const guard=(t,a)=>({task_id:t.id,project:t.project,scope:t.scope,blocked:false,corrupt:false,project_archived:a,display_markers:[],history_count:1,parent_id:null,parent_version:1});
const x={persisted:true,constraints_persisted:true,revision:'a'.repeat(64),generation:'fixture',receipt_revision:0,updated_at:stamp,focus:'all',constraints:[guard(main,true),guard(work,false)],snapshot:{project:main.project,main:'hidden baseline',headline:'hidden headline',next:'hidden next',updated_at:stamp,tasks:[main,work],events:[{project:main.project,scope:'personal',text:'hidden'},{project:work.project,scope:'work',text:'visible'}]},start_requests:[]};
const run=new Function('initial',[
`let x=initial, data=null, revoked=false,boardGeneration=null,ideasBoardRevision=null,receiptRevision=null,boardGuardKey='',lastFrame='',lastDisplay='',constraintsReady=false,deviceSnapshot=null,coordinatorRun=0,coordinatorSnapshot=null,focus='all',priority=null,ordering=false,drag=false,keyboardDrag=false,prioritySaving=false,focusBusy=false,searchPending=false,deviceTimer;
 const document={visibilityState:'visible'},focusLabels={all:'全部'},startRequests=new Map(),submitting=new Set(),draws=[],fences=[];
 const btn={setAttribute(){},removeAttribute(){}},el=()=>btn;btn.value='';
 const collectPages=async()=>structuredClone(x),loadPriority=async()=>{},loadCoordinator=async()=>{fences.push(constraintsReady);return null},applyCoordinatorSnapshot=v=>coordinatorSnapshot=v,mergeRequests=()=>{},
 repaint=s=>{data=s;draws.push(s.tasks.map(t=>t.id))},cancelJournal=()=>{},setTraceReadVersion=()=>{},activeReader=null,overviewSync=()=>{},
 decisionItem=()=>null,displayKey=()=> 'fixed',renderDeviceGlance=()=>{},renderDevices=()=>{},maintenanceDevices=()=>{},findJournal=()=>{};`,
 part('function traceVersionOf(','function setTraceReadVersion('),
 part('function projectArchiveProjection(','let archiveUiRun'),
 part('function frameKey(','function restoreCoordinatorView'),
 `return {refresh,draws,fences,read:()=>data,replace(v){x=v},ready:()=>constraintsReady};`
].join('\n'))(x);
await run.refresh();assert.deepEqual(run.read().tasks.map(t=>t.id),['WORK']);assert.deepEqual(run.read().events.map(e=>e.text),['visible']);assert.equal(run.read().headline,'');assert.equal(run.ready(),true);
await run.refresh();assert.equal(run.draws.length,1,'unchanged full snapshot must avoid projected-index false invalidation');
const changed=structuredClone(x);changed.constraints[0].invalid=true;run.replace(changed);await run.refresh();assert.equal(run.fences.at(-1),false,'hidden full-graph guard change must revoke old authority before auxiliary read');assert.deepEqual(run.read().tasks.map(t=>t.id),['WORK']);
const restored=structuredClone(x);restored.revision='b'.repeat(64);restored.constraints[0].project_archived=false;run.replace(restored);await run.refresh();assert.deepEqual(run.read().tasks.map(t=>t.id),['MAIN','WORK']);assert.equal(run.ready(),true);
assert.ok(script.includes('historyMatches=new Set(x.snapshot.tasks.filter((t,i)=>!x.constraints[i]?.project_archived)'));
assert.equal((html.match(/id="projectArchiveOpen"/g)||[]).length,1);assert.equal((html.match(/id="returnSource"/g)||[]).length,1);
console.log('PASS actual merged P0 refresh, full guard invalidation, unchanged archive projection, scope-filtered task/event view, restore, independent navigation controls');
