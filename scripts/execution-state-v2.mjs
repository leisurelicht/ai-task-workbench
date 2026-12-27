// OFFLINE only: a pure projection over an independently verified exact native
// registration and metadata. Never connect this to the coarse coordinator wire.
const identityKeys=['host','hostId','environment','thread_id','turn_id'];
const terminal=new Set(['completed','failed','interrupted']);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_:-]{1,200}$/.test(x);
const validIdentity=x=>x&&identityKeys.every(k=>id(x[k]))&&['local','durable'].includes(x.host);
const same=(a,b)=>validIdentity(a)&&validIdentity(b)&&identityKeys.every(k=>a[k]===b[k]);
const ms=x=>Number.isSafeInteger(x)&&x>0;
const identity=x=>Object.fromEntries(identityKeys.map(k=>[k,x[k]]));
const unknown=()=>({state:'unknown',running:null});
export function executionState({enabled,pin,previous=null,sample=null,now}){
 if(enabled!==true)return {state:'off',running:null,record:null};
 if(!validIdentity(pin)||!ms(now))return {...unknown(),record:null};
 const prior=same(previous?.identity,pin)&&ms(previous.at)?previous:null;
 const unknownAt=(at)=>({...unknown(),record:{identity:identity(pin),at,state:'unknown',signature:null}});
 const retain=(record,disconnected=false)=>{
  if(record.at>now)return {...unknown(),record:null};
  if(terminal.has(record.state))return {state:record.state,running:false,record};
  if(disconnected)return {state:'disconnected',running:null,record};
  if(now-record.at>=120000)return {state:'stale',running:null,record};
  return {state:record.state,running:record.state==='running'?true:
   ['waitingApproval','waitingInput','waitingBoth'].includes(record.state)?false:null,record};
 };
 // Exact terminal evidence cannot regress to a later nonterminal declaration.
 if(prior&&terminal.has(prior.state))return retain(prior);
 if(!sample)return prior?retain(prior):{...unknown(),record:null};
 // Only a trusted read adapter may vouch for this projection. No items,
 // prompts, thread names or board status are accepted as evidence.
 const matching=same(sample.identity,pin),timed=ms(sample.at)&&sample.at<=now;
 // A newer invalid reading withdraws the display, but still fences earlier
 // samples for this registration. A mismatched identity has no own clock.
 if(sample.source!=='read_thread'||sample.verified!==true||sample.current!==true||sample.unambiguous!==true||!matching||!timed||
    ['waitingApproval','waitingInput'].some(k=>sample[k]!==undefined&&typeof sample[k]!=='boolean')){
  if(matching&&timed&&prior&&sample.at<prior.at)return retain(prior);
  const at=Math.max(prior?.at||0,matching&&timed?sample.at:0);
  return at?unknownAt(at):{...unknown(),record:null};
 }
 const signature=JSON.stringify(['connected','threadStatus','turnStatus','completedAt','waitingApproval','waitingInput','executionConfirmed'].map(k=>[typeof sample[k],sample[k]]));
 const record={identity:identity(pin),at:sample.at,state:'unknown',signature};
 // Verified terminal evidence is durable for this exact turn, even if an
 // earlier sample arrived after a nonterminal one or is older than the live TTL.
 if(sample.connected===true&&terminal.has(sample.turnStatus)&&sample.threadStatus==='idle'&&ms(sample.completedAt)&&
  sample.completedAt<=Math.floor(sample.at/1000)&&sample.waitingApproval!==true&&sample.waitingInput!==true){
  record.state=sample.turnStatus;record.completedAt=sample.completedAt;return retain(record)
 }
 if(prior&&sample.at<prior.at)return retain(prior);
 if(prior&&sample.at===prior.at)return signature===prior.signature?retain(prior):unknownAt(prior.at);
 if(sample.connected===false){record.state='disconnected';return retain(record,true)}
 if(sample.connected!==true)return {...unknown(),record};
 if(now-sample.at>=120000)return {state:'stale',running:null,record};
 if(sample.threadStatus==='active'&&sample.turnStatus==='inProgress'&&sample.completedAt===null){
  const a=sample.waitingApproval,b=sample.waitingInput;
  if(a===true&&b===true)record.state='waitingBoth';
  else if(a===true)record.state='waitingApproval';
  else if(b===true)record.state='waitingInput';
  else if(a===false&&b===false&&sample.executionConfirmed===true)record.state='running';
 }
 return retain(record)
}
