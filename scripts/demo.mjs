// A display-only, loopback demonstration. Never deploy this server as authentication.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../worker/index.js';

const db=new DatabaseSync(':memory:');
for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(s=>s.endsWith('.sql')).sort())
 db.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
const DB={
 prepare(query){const s=db.prepare(query);let args=[];
  return {bind(...values){args=values;return this},first(key){const row=s.get(...args);return (key?row?.[key]:row)??null},
   all(){return{results:s.all(...args)}},run(){return{success:true,meta:s.run(...args)}}};
 },
 batch(items){db.exec('BEGIN');try{const result=items.map(q=>q.run());db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
};
const principal='demo-synthetic';
const origin='http://127.0.0.1:4178';
const headers={'oai-authenticated-user-id':principal,'content-type':'application/json'};
async function call(name,args={}){
 const response=await worker.fetch(new Request(origin+'/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),{DB});
 const {result}=await response.json();
 if(result?.isError||!result)throw new Error('Synthetic fixture setup failed');
 return JSON.parse(result.content[0].text);
}
const record=(stage,text)=>({stage,text,time:'2025-01-01T12:00:00.000Z'});
await call('read_development_page');
for(const row of [
 {id:'DEMO-01',name:'Design example',project:'Example project',status:'complete',kind:'feature',history:[record('完成','Synthetic example completed')]},
 {id:'DEMO-02',name:'Dashboard implementation',project:'Example project',status:'working',kind:'improvement',history:[record('开发中','Synthetic implementation note'),record('依赖任务','["DEMO-01"]')]},
 {id:'DEMO-03',name:'Verify display and accessibility',project:'Example project',status:'queued',kind:'bug',history:[record('依赖任务','["DEMO-02"]')]},
 {id:'DEMO-04',name:'Draft release checklist',project:'Second example',status:'review',kind:'feature',history:[record('复审中','Synthetic review note')]}
]){
 const b=await call('read_development_page');
 await call('commit_development_task',{operation_id:crypto.randomUUID(),base_revision:b.revision,base_updated_at:b.updated_at,create:true,task:{id:row.id,name:row.name,project:row.project,scope:'personal',status:row.status,model:'',commit:'',summary:'Synthetic example for local preview.',test:'',blocker:'',next:'',history:[record('任务分类',row.kind),...row.history]}});
}
const server=createServer(async(req,res)=>{
 // No caller credentials, writes, MCP, or external connections are accepted.
 if(req.headers.host!=='127.0.0.1:4178'||req.method!=='GET'||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin!==undefined&&req.headers.origin!==origin)){
  res.writeHead(403,{'content-type':'text/plain'}).end('Read-only local demo');return;
 }
 const url=new URL(req.url,origin);
 if(url.origin!==origin||!['/','/api/v2/board','/api/v2/ideas','/api/v2/priority','/api/v2/coordinator-observation'].includes(url.pathname)){
  res.writeHead(404).end();return;
 }
 try {
  const response=await worker.fetch(new Request(url,{headers}),{DB});
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
 } catch {res.writeHead(500).end('Local demo error');}
});
server.listen(4178,'127.0.0.1',()=>console.log('Read-only synthetic demo: '+origin+' (Ctrl+C to stop)'));
