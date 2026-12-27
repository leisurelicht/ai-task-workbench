// Exercise the real worker entry point with synthetic identities and an isolated
// read-only DB stub. The platform authenticates the real header; these fixtures
// do not make network requests or prove that platform dispatch boundary.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../worker/index.js';

const origin='https://fixture.invalid';
const owner='synthetic-owner-001';
const other='synthetic-other-002';
const digest=createHash('sha256').update(JSON.stringify(['ideas-owner-v1',owner])).digest('hex');
const setup='fingerprint-v1';
const identity='oai-authenticated-user-id';
const list='list_development_ideas';
const record='record_development_idea';
const base={IDEAS_OWNER_SHA256:digest};
let checks=0;
function fixture(env={}){
 const reads=[];
 const DB={prepare(sql){
  if(sql.includes('FROM cap_head h JOIN cap_gate c'))return {first:async()=>({n:0})};
  if(sql.startsWith('SELECT * FROM cap_ideas')){
   reads.push(sql);
   const query={all:async()=>({results:[]})};
   return {...query,bind:()=>query};
  }
  assert.fail('Unexpected SQL in authorization-only fixture');
 }};
 return {env:{...env,DB},reads};
}
async function web(f,path='/api/v2/ideas',headers={},method='GET',body){
 return worker.fetch(new Request(origin+path,{method,headers,body}),f.env);
}
async function mcp(f,headers={},name=list,args={}){
 const r=await web(f,'/mcp',{'content-type':'application/json',...headers},'POST',
  JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}));
 assert.equal(r.status,200);
 const output=(await r.json()).result;
 return {isError:!!output.isError,value:JSON.parse(output.content[0].text)};
}
async function allowed(env){
 const f=fixture(env);
 const r=await web(f,undefined,{[identity]:owner});
 assert.equal(r.status,200);
 assert.equal((await r.json()).canAccept,true);
 assert.deepEqual(await mcp(f,{[identity]:owner}),{isError:false,value:{ideas:[],next_after:null}});
 assert.equal(f.reads.length,2);
 checks++;
}
async function denied(env,headers,webStatus=403){
 const f=fixture(env);
 const r=await web(f,undefined,headers);
 assert.equal(r.status,webStatus);
 const result=await r.json();
 assert.equal(typeof result.error,'string');
 assert.equal(Object.hasOwn(result,'caller_fingerprint'),false);
 for(const name of [list,record]){
  assert.deepEqual(await mcp(f,headers,name),{isError:true,value:{error:webStatus===401?'Authentication or origin required':'owner_required'}});
 }
 assert.equal(f.reads.length,0);
 checks++;
}
for(const marker of [undefined,setup,'',null,'unknown-stale-marker']){
 await allowed(marker===undefined?base:{...base,IDEAS_OWNER_SETUP:marker});
 await denied(marker===undefined?base:{...base,IDEAS_OWNER_SETUP:marker},{[identity]:other});
}
for(const env of [{},{IDEAS_OWNER_SETUP:setup},{IDEAS_OWNER_SETUP:''},
 {IDEAS_OWNER_SHA256:null,IDEAS_OWNER_SETUP:setup},
 {IDEAS_OWNER_SHA256:123,IDEAS_OWNER_SETUP:setup},
 {IDEAS_OWNER_SHA256:'',IDEAS_OWNER_SETUP:setup},
 {IDEAS_OWNER_SHA256:'invalid',IDEAS_OWNER_SETUP:setup},
 {IDEAS_OWNER_SHA256:digest.toUpperCase(),IDEAS_OWNER_SETUP:setup},
 {IDEAS_OWNER_SHA256:'0'.repeat(64),IDEAS_OWNER_SETUP:setup},
 {...base,IDEAS_OWNER_ID:owner},
 {...base,IDEAS_OWNER_ID:'',IDEAS_OWNER_SETUP:setup},
 {...base,IDEAS_OWNER_ID:null,IDEAS_OWNER_SETUP:setup}]){
 await denied(env,{[identity]:owner});
}
// Email, claimed fingerprint/signature and service fields do not replace identity.
for(const headers of [{},{'oai-authenticated-user-email':'fixture@example.invalid'},
 {'x-owner-fingerprint':digest,'authorization':'Bearer synthetic-fixture'},
 {'oai-authenticated-user-email':'fixture@example.invalid','x-owner-fingerprint':digest}]){
 await denied({...base,IDEAS_OWNER_SETUP:setup},headers,401);
}
await denied({...base,IDEAS_OWNER_SETUP:setup},{[identity]:other,'x-owner-fingerprint':digest,
 'oai-authenticated-user-email':'fixture@example.invalid'});
await denied({...base,IDEAS_OWNER_SETUP:setup},{[identity]:owner+','+other});
// Any present digest closes the fingerprint endpoint, even invalid ones.
for(const env of [base,{...base,IDEAS_OWNER_SETUP:setup},{...base,IDEAS_OWNER_SETUP:''},
 {...base,IDEAS_OWNER_SETUP:'unknown-stale-marker'},
 {IDEAS_OWNER_SHA256:null,IDEAS_OWNER_SETUP:setup},
 {IDEAS_OWNER_SHA256:'invalid',IDEAS_OWNER_SETUP:setup},
 {IDEAS_OWNER_ID:owner,IDEAS_OWNER_SETUP:setup}]){
 const f=fixture(env);
 for(const id of [owner,other]){
  const r=await web(f,'/api/v2/ideas/owner-fingerprint',{[identity]:id});
  assert.equal(r.status,404);
  assert.equal(Object.hasOwn(await r.json(),'caller_fingerprint'),false);
 }
 assert.equal(f.reads.length,0);
 checks++;
}
// Preserve pre-binding fingerprint read and its origin/fetch-site checks.
{
 const f=fixture({IDEAS_OWNER_SETUP:setup});
 const r=await web(f,'/api/v2/ideas/owner-fingerprint',{[identity]:owner,'sec-fetch-site':'same-origin',origin});
 assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{caller_fingerprint:digest,bound:false});
 for(const headers of [{[identity]:owner,origin:'https://other.invalid'},
  {[identity]:owner,'sec-fetch-site':'cross-site'}]){
  assert.equal((await web(f,'/api/v2/ideas/owner-fingerprint',headers)).status,403);
 }
 assert.equal((await web(f,'/api/v2/ideas/owner-fingerprint',{[identity]:owner},'POST')).status,404);
 assert.equal(f.reads.length,0);
 checks++;
}
// Bound stale setup does not weaken CSRF/validation on real web or MCP handlers.
{
 const f=fixture({...base,IDEAS_OWNER_SETUP:setup});
 for(const headers of [{[identity]:owner},{[identity]:owner,origin:'https://other.invalid'}]){
  assert.equal((await web(f,undefined,{'content-type':'application/json',...headers},'POST','{}')).status,403);
 }
 assert.equal((await web(f,undefined,{[identity]:owner,origin},'POST','{}')).status,415);
 assert.equal((await web(f,undefined,{[identity]:owner,origin,'content-type':'application/json'},'POST','{}')).status,400);
 assert.deepEqual(await mcp(f,{[identity]:owner,origin:'https://other.invalid'}),{isError:true,value:{error:'Authentication or origin required'}});
 assert.deepEqual(await mcp(f,{[identity]:owner,origin},record),{isError:true,value:{error:'invalid_suggestion'}});
 assert.equal(f.reads.length,0);
 checks++;
}
console.log('PASS '+checks+' authorization fixture groups (real worker; synthetic only, no writes).');
