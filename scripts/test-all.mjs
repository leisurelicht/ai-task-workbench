import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const suite=['approval-entry','decision-inbox','flow-history','flow-trace','role-evidence','coordinator-observation','ideas-bound-state','priority','task-id-display'];
for(const name of suite){
 const p=spawnSync(process.execPath,[fileURLToPath(new URL('test-'+name+'.mjs',import.meta.url))],{stdio:'inherit'});
 if(p.status!==0)process.exit(p.status??1);
}
