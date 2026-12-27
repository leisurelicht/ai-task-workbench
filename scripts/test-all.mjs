import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
// Always run the dependency-free synthetic core suite; browser suites are separate.
const suite=["approval-entry","combined-preference-observation","coordinator-observation","decision-inbox","execution-state-v2","flow-history","flow-trace","idea-scope","ideas-bound-state","joint-p0-archive-refresh","joint-reader-observation-refresh","priority","project-archive","role-evidence","task-id-display"];
const env={...process.env}; delete env.BROWSER; delete env.PLAYWRIGHT_CORE;
for(const name of suite){
 const p=spawnSync(process.execPath,[fileURLToPath(new URL('test-'+name+'.mjs',import.meta.url))],{stdio:'inherit',env});
 if(p.status!==0)process.exit(p.status??1);
}
