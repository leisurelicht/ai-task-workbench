import assert from 'node:assert/strict';
import {executionState} from './execution-state-v2.mjs';
const pin={host:'local',hostId:'SYNTH-HOST',environment:'SYNTH-ENV',thread_id:'SYNTH-THREAD',turn_id:'SYNTH-TURN'};
const now=200000,base={source:'read_thread',verified:true,current:true,unambiguous:true,identity:pin,at:now,connected:true,threadStatus:'active',turnStatus:'inProgress',completedAt:null};
const evalState=(patch={},previous=null,time=now,enabled=true,fixture=pin)=>executionState({enabled,pin:fixture,previous,sample:{...base,...patch},now:time});
assert.equal(evalState().state,'unknown');assert.equal(evalState({executionConfirmed:true}).running,null);
assert.equal(evalState({waitingApproval:false,waitingInput:false}).running,null);
const live=evalState({waitingApproval:false,waitingInput:false,executionConfirmed:true});assert.equal(live.state,'running');
for(const [a,b,s] of [[true,false,'waitingApproval'],[false,true,'waitingInput'],[true,true,'waitingBoth']])assert.equal(evalState({waitingApproval:a,waitingInput:b,executionConfirmed:true}).state,s);
assert.equal(evalState({connected:false}).state,'disconnected');
assert.equal(evalState({waitingApproval:'false',waitingInput:false,executionConfirmed:true}).state,'unknown');
for(const threadStatus of ['systemError','notLoaded','idle'])assert.equal(evalState({threadStatus}).state,'unknown');
for(const x of ['completed','failed','interrupted']){
 const finished=evalState({threadStatus:'idle',turnStatus:x,completedAt:199});
 assert.equal(finished.state,x);assert.equal(evalState({at:now+10,connected:false},finished.record,now+10).state,x);
 assert.equal(evalState({at:now-1},finished.record).state,x);
 assert.equal(evalState({at:now+1},finished.record,now+1,false).state,'off');
 const next={...pin,turn_id:'OTHER'};
 assert.equal(evalState({identity:next},finished.record,now,true,next).state,'unknown');
}
for(const key of Object.keys(pin))assert.equal(evalState({identity:{...pin,[key]:'OTHER'}},live.record).state,'unknown');
assert.equal(evalState({at:now-1,connected:false},live.record).state,'running');
const sameRun={waitingApproval:false,waitingInput:false,executionConfirmed:true};
assert.equal(evalState(sameRun,live.record).state,'running');
for(const patch of [{waitingApproval:true},{connected:false}]){
 const conflict=evalState({...sameRun,...patch},live.record);
 assert.equal(conflict.state,'unknown');assert.equal(conflict.running,null);
 assert.equal(evalState(sameRun,conflict.record).state,'unknown');
 assert.equal(evalState({...sameRun,at:now+1},conflict.record,now+1).state,'running');
}
const invalidNew=evalState({at:now+1,verified:false},live.record,now+1);
assert.equal(invalidNew.state,'unknown');assert.equal(invalidNew.record.at,now+1);
assert.equal(evalState(sameRun,invalidNew.record,now+1).state,'unknown');
assert.equal(evalState({...sameRun,at:now+2},invalidNew.record,now+2).state,'running');

assert.equal(evalState({at:now,waitingApproval:false,waitingInput:false,executionConfirmed:true},live.record,now+120000).state,'stale');
assert.equal(evalState({at:now+1,connected:false},live.record,now+1).state,'disconnected');
assert.equal(evalState({at:now+2,waitingApproval:false,waitingInput:false,executionConfirmed:true},live.record,now+2).state,'running');
assert.equal(evalState({},live.record,now,false).record,null);
for(const patch of [{verified:false},{current:false},{unambiguous:false},{source:'item/started'},{activeFlags:[]}]){
 const invalid=evalState(patch, null);assert.equal(invalid.state,'unknown')
}
assert.equal(evalState({at:now-1000,threadStatus:'idle',turnStatus:'completed',completedAt:198},live.record).state,'completed');
assert.equal(evalState({threadStatus:'idle',turnStatus:'failed',completedAt:199},null,now+120000).state,'failed');
console.log('PASS offline exact identity, waits, explicit execution, OFF, stale, disconnect, terminal and out-of-order state table');
