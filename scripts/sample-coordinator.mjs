// Offline boundary only. The root supplies an authorized registry and a trusted
// projection of a fresh native read_thread response. No discovery, persistence or submit.
const nativeId=v=>typeof v==='string'&&/^[A-Za-z0-9_:-]{1,200}$/.test(v);
const fields=['host','environment','thread_id','turn_id'];
const terminal=new Set(['completed','failed','interrupted']);

function bound(pin,b){
 return b?.authorized===true&&b.connected===true&&b.environment===pin.environment&&
  b.host===pin.host&&b.hostId===pin.hostId;
}

// Inspect only identity, status and the single newest turn. Never traverse items.
const waits=['waitingForApproval','waitingForUserInput'];
const waitFlags=new Set([...waits,'waitingOnApproval','waitingOnUserInput']);
const evidence=(source_state='unknown',wait_clear=false,completed_at=null)=>({
 source_state,wait_clear,completed_at,
 status:wait_clear?'running':source_state==='reported_terminal'?'terminal':'unknown'
});
function classify(pin,m,start,end){
 const thread=m?.native?.thread, turns=m?.native?.turns, status=thread?.status;
 if(m?.source!=='read_thread'||m.current!==true||m.unambiguous!==true||m.connected!==true||
    !Number.isSafeInteger(m.sampled_at)||m.sampled_at<start||m.sampled_at>end||
    thread?.hostId!==pin.hostId||thread.id!==pin.thread_id||
    (thread.environmentId!==undefined&&thread.environmentId!==pin.environment)||
    !Array.isArray(turns)||turns.length!==1||turns[0]?.id!==pin.turn_id)return evidence();
 const turn=turns[0];
 if(turn.startedAt!=null&&(!Number.isSafeInteger(turn.startedAt)||turn.startedAt<=0||
    turn.startedAt>Math.floor(start/1000)))return evidence();
 let waiting=false;
 for(const src of [m,thread,status,turn]){
  if(!src||typeof src!=='object')return evidence();
  for(const key of waitFlags){
   if(src[key]===true)waiting=true;
   else if(src[key]!==undefined&&src[key]!==false)return evidence();
  }
  if('activeFlags' in src){
   if(!Array.isArray(src.activeFlags)||src.activeFlags.some(flag=>!waitFlags.has(flag)))return evidence();
   if(src.activeFlags.length)waiting=true;
  }
 }
 if(turn.status==='inProgress'&&status.type==='active'&&turn.completedAt===null){
  if(waiting)return evidence('reported_waiting');
  if(!Array.isArray(status.activeFlags))return evidence();
  // Empty activeFlags can be synthesized by the provider. Never infer either negative.
  return evidence('reported_active',waits.every(key=>m[key]===false));
 }
 const at=turn.completedAt;
 if(!waiting&&status.type==='idle'&&terminal.has(turn.status)&&Number.isSafeInteger(at)&&at>0&&
    at<=Math.floor(start/1000)&&
    (turn.startedAt==null||turn.startedAt<=at))
  return evidence('reported_terminal',false,at);
 return evidence();
}

// One invocation = one complete snapshot. Null means do not replace any server state.
export async function sampleOnce({board,base,registry,getBinding,readMetadata,clock=Date.now}){
 const tasks=board?.snapshot?.tasks;
 if(typeof readMetadata!=='function'||!Array.isArray(registry)||!registry.length||
    !Array.isArray(tasks)||board.persisted!==true||board.constraints_persisted!==true||
    board.format!==2||board.section!=='tasks'||tasks.length!==board.total_tasks||board.total!==tasks.length||
    !base?.generation||typeof base.epoch_id!=='string'||!/^[0-9a-f]{64}$/.test(base.epoch_id)||!base.revision||!base.updated_at||!Number.isSafeInteger(base.receipt_revision)||base.receipt_revision<0||
    !['generation','revision','updated_at','receipt_revision'].every(k=>board[k]===base[k])||
    !Number.isSafeInteger(base.sequence)||base.sequence<0||base.sequence>=Number.MAX_SAFE_INTEGER)return null;
 const {generation,revision,updated_at,receipt_revision,sequence:expected_sequence,epoch_id:expected_epoch}=base;
 const byId=new Map(tasks.map(t=>[t?.id,t])),groups=new Map();
 if(byId.size!==tasks.length)return null;
 let count=0;
 for(const row of registry){
  if(!row||row.generation!==generation||!fields.every(k=>nativeId(row[k]))||!['local','durable'].includes(row.host)||
     !['personal','work'].includes(row.scope)||typeof row.project!=='string'||!row.project.trim()||
     row.project==='设备与维护'||!Array.isArray(row.task_ids)||!row.task_ids.length)return null;
  const {host,hostId,environment,thread_id,turn_id}=row;
  if(!nativeId(hostId)||hostId==='durable'||(hostId==='local'&&host!=='local'))return null;
  const key=JSON.stringify([host,environment,thread_id]);
  const group=groups.get(key)??{pin:{host,hostId,environment,thread_id,turn_id},scope:row.scope,project:row.project,ids:new Set()};
  // The receiver cannot represent two current turns for a single thread.
  if(group.pin.hostId!==hostId||group.pin.turn_id!==turn_id||group.scope!==row.scope||group.project!==row.project)return null;
  for(const id of row.task_ids){
   const task=byId.get(id);
   if(typeof id!=='string'||!id.trim()||id.length>120||task?.scope!==row.scope||task.project!==row.project)return null;
   if(!group.ids.has(id))count++;
   group.ids.add(id);
  }
  groups.set(key,group);
  if(groups.size>50||group.ids.size>50||count>200)return null;
 }
 // Reject conflicting environment bindings or aliases that could double-count one native run.
 const environments=new Map(),sources=new Set();
 for(const {pin} of groups.values()){
  const target=JSON.stringify([pin.host,pin.hostId]),source=pin.thread_id;
  if((environments.has(pin.environment)&&environments.get(pin.environment)!==target)||sources.has(source))return null;
  environments.set(pin.environment,target);
  sources.add(source);
 }
 const sessions=[];
 for(const {pin,ids} of groups.values()){
  const sampled_at=clock();
  let metadata=null;
  try{
   if(bound(pin,await getBinding(pin.environment))){
    const result=await readMetadata({hostId:pin.hostId,threadId:pin.thread_id,includeTurns:true,
     turnLimit:1,itemLimit:1,includeOutputs:false,maxOutputCharsPerItem:0},{environment:pin.environment});
    if(bound(pin,await getBinding(pin.environment)))metadata=result;
   }
  }catch{/* A failed read is not evidence of completion. */}
  const end=clock();
  if(!Number.isSafeInteger(sampled_at)||sampled_at<=0||!Number.isSafeInteger(end)||end<sampled_at)return null;
  // Conservatively date the attempt at its start, including unknowns. Never refresh old evidence.
  const {hostId,...session}=pin;
  sessions.push({...session,task_ids:[...ids].sort(),...classify(pin,metadata,sampled_at,end),sampled_at});
 }
 const now=clock();
 if(!Number.isSafeInteger(now)||sessions.some(s=>now<s.sampled_at||now-s.sampled_at>60000))return null;
 const registered=sessions.length,running=sessions.filter(s=>s.status==='running').length;
 const unknown=sessions.filter(s=>s.status==='unknown').length;
 return {
  proposal:{generation,revision,updated_at,receipt_revision,expected_epoch,expected_sequence,sessions},
  summary:{registered,running:unknown&&!running?null:running,unknown,terminal:registered-running-unknown},
  expiresAt:Math.min(...sessions.map(s=>s.sampled_at))+120000
 };
}
