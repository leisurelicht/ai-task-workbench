import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
// Browser-only synthetic fixtures. A separately provisioned Playwright and browser are required.
const suite=["approval-entry","board-p0","browser-workflow","joint-compact-ui","maintenance-reader","narrow","overview-reader","reader-navigation","reader-relation-return","record-delta","related-reader","status-relations","task-reader"];
const env={...process.env,BROWSER:process.env.BROWSER||'chrome'};
for(const name of suite){
 const p=spawnSync(process.execPath,[fileURLToPath(new URL('test-'+name+'.mjs',import.meta.url))],{stdio:'inherit',env});
 if(p.status!==0)process.exit(p.status??1);
}
