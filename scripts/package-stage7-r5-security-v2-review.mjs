import {createHash} from 'node:crypto';
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';

const root=process.cwd();
const stage='artifacts/stage7-r5-security-v2-review-20261125-package';
const files=[
 'artifacts/stage7-r5-security-v2-20261125/build-migration.mjs',
 'artifacts/stage7-r5-security-v2-20261125/migration.sql',
 'artifacts/stage7-r5-security-v2-20261125/audit-final.sql',
 'artifacts/stage7-r5-security-v2-20261125/setup-v2-final.sql',
 'artifacts/stage7-r5-security-v2-20261125/setup-clean-pg17.sql',
 'artifacts/stage7-r5-security-v2-20261125/r5-security-postgres-audit.mjs',
 'artifacts/stage7-r5-security-v2-20261125/postgres-audit-final.log',
 'artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql',
 'artifacts/stage7-r5/install-r5.proposed.sql',
 'artifacts/stage7-r5/preflight-readonly.sql',
 'artifacts/stage7-r5/rollback-roles.proposed.sql',
 'artifacts/stage7-r5/test-role-bridge-postgres17.sql',
 'artifacts/recovery-stage7-pg-read-20261123/plan_runs.full.source.sql',
 'supabase/functions/_shared/r5-identity-assertion.mjs',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab',
 'supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab',
 'tests/stage7-r5-identity-assertion.test.ts',
 'tests/stage7-r5-identity-assertion.test.mjs',
 'tests/stage7-r5-candidates.test.mjs',
 'tests/stage7-r5-candidates-deno.test.ts',
 'scripts/stage7-r5-build-manifests.mjs',
 'docs/stage7-r5-security-v2-local-results-20261125.md',
 'shadow/project-blueprint-v1/contracts.mjs',
];
const sha=b=>createHash('sha256').update(b).digest('hex');
const denyName=/^(?:\.env(?:\..*)?|.*(?:credential|private-key).*)$/i;
const denyContent=[/-----BEGIN [A-Z ]*PRIVATE KEY-----/,/sb_secret_[A-Za-z0-9_=-]{12,}/,/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/];
const staged={};
async function addFile(rel){
 if(denyName.test(rel.split('/').at(-1)))throw Error(`FORBIDDEN_NAME:${rel}`);
 const bytes=await readFile(join(root,rel)),text=bytes.toString('utf8');
 if(denyContent.some(re=>re.test(text)))throw Error(`SENSITIVE_CONTENT_PATTERN:${rel}`);
 const target=join(root,stage,rel);await mkdir(dirname(target),{recursive:true});await copyFile(join(root,rel),target);staged[rel]=sha(bytes);
}
async function addTree(rel){
 const {readdir}=await import('node:fs/promises');
 for(const entry of await readdir(join(root,rel),{withFileTypes:true})){
  const child=`${rel}/${entry.name}`;
  if(entry.isDirectory())await addTree(child);else if(entry.isFile())await addFile(child);
 }
}
for(const rel of files){
 const {stat}=await import('node:fs/promises');
 if((await stat(join(root,rel))).isDirectory())await addTree(rel);else await addFile(rel);
}
const migrationHash=staged['artifacts/stage7-r5-security-v2-20261125/migration.sql'];
const final6Hash=staged['artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql'];
const manifest={package:'MULTIPLAN_STAGE7_R5_SECURITY_V2_LOCAL_REVIEW',created_utc:new Date().toISOString(),project_ref:'uttzuegoegquowakyfoh',migration_sha256:migrationHash,final6_sha256:final6Hash,file_count:Object.keys(staged).length,files:staged};
await writeFile(join(root,stage,'PACKAGE-MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n','utf8');
console.log(`STAGED files=${Object.keys(staged).length} migration_sha256=${migrationHash} final6_sha256=${final6Hash}`);
