import {isDeepStrictEqual} from 'node:util';

// Receiver-only preflight. Only text comes from the chat body. Authenticate
// sender, time and message ID independently. Pin the current room and owner.
// readBinding must consult a trusted registry, never echo caller input. It
// returns all bindings for the request and authoritative replay state.
// Neither a board URL nor a chat command supplies an origin or destination.
// Before any hand-off, independently review external actions, recheck board
// and binding versions, and atomically consume BOTH message ID and nonce.
// No I/O other than the injected reads. This result is never an authorization.
const room=/^[0-9a-f]{64}~[0-9a-f]{32}$/;
const thread=/^codex:\/\/threads\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\?hostId=(local|durable)$/i;
const id=x=>typeof x==='string'&&!!x&&x.trim()===x;
const exact=(value,fields)=>value&&Object.keys(value).length===fields.length&&fields.every(k=>Object.hasOwn(value,k));

function validRoute(source,currentRoom){
 const {origin,target}=source;
 if(!origin||origin.time!==source.time||!id(origin.time)||!id(currentRoom)||!room.test(currentRoom)||source.receiverRoom!==currentRoom)return false;
 if(origin.kind==='dot'){
  if(!exact(origin,['kind','room','messageId','time'])||!id(origin.room)||!room.test(origin.room)||
     !id(origin.messageId)||!/^Sentinel_[0-9a-f]{32}$/.test(origin.messageId))return false;
 }else if(origin.kind==='codex'){
  if(!exact(origin,['kind','thread','nativeRequestId','time'])||!id(origin.thread)||!thread.test(origin.thread)||
     !id(origin.nativeRequestId))return false;
 }else return false;
 if(target===null)return origin.kind==='dot'&&currentRoom===origin.room;
 const keys=['generation','taskId','requestId','project','scope'];
 return exact(target,['thread',...keys])&&id(target.thread)&&thread.test(target.thread)&&
  keys.every(k=>id(target[k])&&target[k]===source[k]);
}

// If the board has a link, it must corroborate the independently pinned origin.
function agrees(entry,origin){
 if(entry===null)return true;
 if(entry?.stage!=='授权入口'||entry.time!==origin.time||typeof entry.text!=='string')return false;
 if(origin.kind==='codex')return entry.text===origin.thread;
 return entry.text==='https://chatgpt.com/dots?id='+origin.room+'&message_id='+origin.messageId||
  entry.text==='https://chatgpt.com/dots?id='+origin.room.replace('~','%7E')+'&message_id='+origin.messageId;
}

export async function resolveApproval({text,sender,owner,messageId,sentAt,currentRoom,source,read,readBinding}){
 if(typeof text!=='string'||typeof read!=='function'||typeof readBinding!=='function')return null;
 const code=/^确认 (APR-[0-9A-F]{24})$/.exec(text)?.[1];
 const now=Date.now();
 if(!code||!id(owner)||sender!==owner||!id(messageId)||!Number.isSafeInteger(sentAt)||sentAt>now||
    !source||source.owner!==owner||!id(source.nonce)||!/^[a-f0-9]{32,64}$/.test(source.nonce)||
    !Number.isSafeInteger(source.boundAt)||source.boundAt>sentAt||
    !Number.isSafeInteger(source.expiresAt)||source.expiresAt<=now||
    !validRoute(source,currentRoom)||messageId===source.origin.messageId||messageId===source.origin.nativeRequestId)return null;
 source=structuredClone(source);
 const seen=new Set(),cursors=new Set();
 let first,match,cursor=null;
 do{
  if(cursors.has(cursor))return null;
  cursors.add(cursor);
  const p=await read(cursor?{cursor}:{});
  first??=p;
  if(!p||p.format!==2||p.section!=='tasks'||p.persisted!==true||p.constraints_persisted!==true||
     !p.generation||p.generation!==source.generation||!p.updated_at||!/^[a-f0-9]{64}$/.test(p.revision)||
     !Number.isSafeInteger(p.receipt_revision)||p.total!==p.total_tasks||p.total!==p.total_constraints||
     ['generation','revision','receipt_revision','updated_at','total'].some(k=>p[k]!==first[k])||
     !Array.isArray(p.constraints)||!p.constraints.length||p.snapshot?.tasks?.length!==p.constraints.length)return null;
  for(const [i,g] of p.constraints.entries()){
   const t=p.snapshot.tasks[i];
   if(!t?.id||t.id!==g?.task_id||seen.has(t.id)||g.corrupt||!g.version)return null;
   seen.add(t.id);
   if(g.approval_code!==code)continue;
   const a=g.approval;
   if(match||!agrees(a?.entry,source.origin)||g.version!==source.expectedVersion||g.approval_review!==false||g.blocked!==true||a?.state!=='pending'||a.decision!==null||
      !['queued','working','testing','review','blocked'].includes(t.status)||
      !a.request_id||a.request_id!==source.requestId||t.id!==source.taskId||
      a.request_id.slice(a.request_id.indexOf('/'))!=='/'+t.id||a.request?.stage!=='需要你确认'||
      !a.request?.text||a.request.text!==source.text||a.request.time!==source.time||
      !(Date.parse(a.request.time)<=source.boundAt&&Date.parse(a.request_id.split('/')[0])<=source.boundAt)||
      !t.project||!['personal','work'].includes(t.scope)||
      ['project','scope'].some(k=>t[k]!==g[k]||t[k]!==a[k]||t[k]!==source[k]))return null;
   const data=new TextEncoder().encode(JSON.stringify(['approval-locator-v1',p.generation,t.id,a.request_id]));
   const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
   const expected='APR-'+Array.from(bytes.slice(0,12),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
   if(code!==expected)return null;
   match={code,task_id:t.id,request_id:a.request_id,expected_version:g.version,
    generation:p.generation,base_revision:p.revision,base_updated_at:p.updated_at,receipt_revision:p.receipt_revision,
    project:t.project,scope:t.scope,request:structuredClone(a.request),source_message:messageId,
    origin:source.origin,target:source.target,owner,currentRoom,sentAt,nonce:source.nonce,expiresAt:source.expiresAt};
  }
  cursor=p.next_cursor;
  if(cursor!==null&&(typeof cursor!=='string'||!cursor||seen.size>=p.total))return null;
 }while(cursor);
 if(!match||seen.size!==first.total)return null;
 const state=await readBinding({owner,currentRoom,messageId,generation:match.generation,taskId:match.task_id,requestId:match.request_id});
 if(!Array.isArray(state?.bindings)||state.bindings.length!==1||!isDeepStrictEqual(state.bindings[0],source)||
    state.messageUnused!==true||state.nonceUnused!==true||!id(state.version)||Date.now()>=source.expiresAt)return null;
 return {...match,bindingVersion:state.version,requiresCAS:true,requiresExternalReview:true};
}
