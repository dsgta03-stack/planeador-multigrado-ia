import {createHash} from 'node:crypto';
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {join,relative,sep} from 'node:path';

const root=process.cwd();
const candidates=[
  {dir:'supabase/functions/multiplan-stage7-worker-canonical-r5-lab',name:'canonical-worker-r5'},
  {dir:'supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab',name:'checkpoint-harness-r5'},
];
const selectedCandidates=process.argv.includes('--canonical-only')?candidates.slice(0,1):candidates;
const sharedDependencies=[
  'supabase/functions/_shared/r5-coordinator-auth.mjs',
  'supabase/functions/_shared/r5-identity-assertion.mjs',
  'supabase/functions/_shared/r5-window-scope.mjs',
  'supabase/functions/_shared/supabase-root-ca-2021.mjs',
];
const final6Path='artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql';
const securityV2Path='artifacts/stage7-r5-security-v2-20261125/migration.sql';
const final6Bytes=await readFile(join(root,final6Path));
const securityV2Bytes=await readFile(join(root,securityV2Path));
const securityV2Sql=securityV2Bytes.toString('utf8');
if(!securityV2Sql.includes('CREATE TABLE multiplan_recovery_isolated.r5_identity_assertion_uses')||
   !securityV2Sql.includes('CREATE OR REPLACE FUNCTION multiplan_recovery_isolated.current_r5_identity_assertion()')||
   !securityV2Sql.includes("'R5_IDENTITY_ASSERTION_V2'")||
   !securityV2Sql.includes('FOR UPDATE'))throw Error('R5_SECURITY_V2_SQL_CONTRACT_MISMATCH');
const sha=b=>createHash('sha256').update(b).digest('hex');
const forbiddenName=/^(?:\.env(?:\..*)?|.*(?:secret|credential|private-key).*)$/i;
const forbiddenContent=[/-----BEGIN [A-Z ]*PRIVATE KEY-----/,/sb_secret_[A-Za-z0-9_=-]{12,}/,/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/];
const verifyOnly=process.argv.includes('--verify');
async function walk(dir){
 const out=[];
 for(const entry of await readdir(dir,{withFileTypes:true})){
  // Deno's nodeModulesDir=auto cache is runtime-generated and is not part of
  // the deployable candidate or its source digest.
  if(entry.isDirectory()&&entry.name!=='node_modules')out.push(...await walk(join(dir,entry.name)));
  else if(entry.isFile()&&entry.name!=='manifest.json')out.push(join(dir,entry.name));
 }
 return out.sort();
}
for(const candidate of selectedCandidates){
 const base=join(root,candidate.dir),files={},shared={};
 for(const path of await walk(base)){
  const rel=relative(base,path).split(sep).join('/');
  if(forbiddenName.test(rel))throw Error(`${candidate.name}: forbidden filename`);
  const bytes=await readFile(path),content=bytes.toString('utf8');
  if(forbiddenContent.some(pattern=>pattern.test(content)))throw Error(`${candidate.name}: sensitive content pattern`);
  files[rel]=sha(bytes);
 }
 for(const path of sharedDependencies){
  const rel=relative(root,join(root,path)).split(sep).join('/');
  if(forbiddenName.test(rel))throw Error(`${candidate.name}: forbidden shared filename`);
  const bytes=await readFile(join(root,path)),content=bytes.toString('utf8');
  if(forbiddenContent.some(pattern=>pattern.test(content)))throw Error(`${candidate.name}: sensitive shared content pattern`);
  shared[rel]=sha(bytes);
 }
 const digestInput={...files,...shared};
 const sourceDigest=sha(Object.entries(digestInput).map(([name,digest])=>`${name}\0${digest}`).join('\n'));
 const manifest={manifest_version:'MULTIPLAN_STAGE7_R5_CANDIDATE_V2',candidate:candidate.name,project_ref:'uttzuegoegquowakyfoh',schema:'multiplan_recovery_isolated',sql_final6_version:'stage7_isolated_schema_r4_final6',sql_final6_sha256:sha(final6Bytes),sql_security_v2_version:'R5_SECURITY_V2',sql_security_v2_sha256:sha(securityV2Bytes),source_digest:sourceDigest,files,shared_dependencies:shared};
 const manifestPath=join(base,'manifest.json');
 if(verifyOnly){
  const existing=JSON.parse(await readFile(manifestPath,'utf8'));
  if(JSON.stringify(existing)!==JSON.stringify(manifest))throw Error(`${candidate.name}: manifest mismatch`);
  console.log(`${candidate.name}: VERIFIED ${Object.keys(files).length} files + ${Object.keys(shared).length} shared dependency; source_digest=${sourceDigest}; manifest_sha256=${sha(await readFile(manifestPath))}`);
 }else{
  await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n','utf8');
  console.log(`${candidate.name}: ${Object.keys(files).length} files + ${Object.keys(shared).length} shared dependency; source_digest=${sourceDigest}; manifest_sha256=${sha(await readFile(manifestPath))}`);
 }
}
