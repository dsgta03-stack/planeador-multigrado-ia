import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {dirname,join,relative,resolve,sep} from 'node:path';

const repo=resolve(process.cwd());
const sourcePackage=resolve(repo,'artifacts/stage7-r5-lab-review-candidate-20261125-final6');
const out=resolve(repo,'artifacts/stage7-r5-predeploy-review-20261125-final7b');
const manifestPath=join(out,'MANIFEST.sha256.json');
if(await stat(out).then(()=>true,()=>false))throw Error('OUTPUT_EXISTS_REFUSE_OVERWRITE');
await cp(sourcePackage,out,{recursive:true,errorOnExist:true,force:false});
await import('node:fs/promises').then(fs=>fs.rm(join(out,'MANIFEST.sha256.json'),{force:true}));

const files=new Set();
const importPattern=/(?:\bfrom\s*|\bimport\s*\()\s*['"]([^'"]+)['"]|\bnew\s+URL\(\s*['"]([^'"]+)['"]/g;
const readPattern=/\b(?:readFileSync|readFile|openSync)\(\s*['"]([^'"]+\.(?:json|sql|mjs|js|ts))['"]/g;
const safeRel=rel=>rel.replaceAll('\\','/').replace(/^\.\//,'');
async function addFile(rel){
 const normalized=safeRel(rel);
 if(normalized.startsWith('../')||normalized.includes('/../')||/\.env(?:\.|$)|\.log$|\.zip$|\.bundle$/i.test(normalized))return;
 const abs=resolve(repo,normalized);if(!abs.startsWith(repo+sep)||files.has(normalized))return;
 let st;try{st=await stat(abs);}catch{return;}if(!st.isFile())return;
 files.add(normalized);const source=await readFile(abs,'utf8');
 for(const re of [importPattern,readPattern]){
  re.lastIndex=0;
  for(let m;(m=re.exec(source));){
   const spec=m[1]??m[2];let target;
   if(spec.startsWith('.'))target=join(dirname(normalized),spec);
   else if(/^(?:artifacts|tests|shadow|supabase|docs|scripts)\//.test(spec))target=spec;
   else continue;
   for(const candidate of [target,`${target}.mjs`,`${target}.js`,`${target}.json`,`${target}.ts`,join(target,'index.mjs'),join(target,'index.js')]){
    try{if((await stat(resolve(repo,candidate))).isFile()){await addFile(candidate);break;}}catch{}
   }
  }
 }
}

const roots=[
 'supabase/functions/_shared/r5-coordinator-auth.mjs',
 'supabase/functions/_shared/r5-identity-assertion.mjs',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/index.ts',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/deno.json',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/deno.lock',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/v18-adapter.mjs',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/v18-primitives.mjs',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/worker-core.mjs',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/canonical-store.mjs',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/ownership-boundary.mjs',
 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/vendor/recovery-ownership.mjs',
 'supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/index.ts',
 'supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/deno.json',
 'supabase/functions/multiplan-stage7-checkpoint-harness-r5-lab/deno.lock',
 'shadow/pipeline-v1/experimental-private-resume.mjs',
 'shadow/pipeline-v1/lab-postgres-canonical-context.mjs',
 'shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs',
 'shadow/pipeline-v1/r5-private-bundle-transport.mjs',
 'shadow/pipeline-v1/r5-private-local-transport.mjs',
 'artifacts/stage7-r5-key-provision-v1/provision-key-helper.sql',
 'scripts/stage7-r5/provision-key.ts',
 'scripts/stage7-r5/provision-hmac-keys.ps1',
 'tests/experimental-private-resume-r5-postgres.test.mjs',
 'tests/experimental-private-resume.test.mjs',
 'tests/stage7-r5-candidates.test.mjs',
 'tests/stage7-r5-candidates-deno.test.ts',
 'tests/stage7-r5-identity-assertion.test.mjs',
 'tests/stage7-r5-identity-assertion.test.ts',
 'tests/stage7-r5-key-provision-postgres.test.mjs',
 'tests/stage7-r5-private-bundle-transport.test.mjs',
 'tests/stage7-r5-private-bundle-deno.test.ts',
 'tests/stage7-r5-private-bundle-postgres-deno.test.ts',
 'tests/fixtures/stage-recovery-synthetic.mjs',
 'docs/stage7-r5-local-predeploy-acceptance-20261125.md',
 'scripts/build-stage7-r5-predeploy-review-final7.mjs',
];
for(const rel of roots)await addFile(rel);

for(const rel of [...files].sort()){
 const target=join(out,rel);await mkdir(dirname(target),{recursive:true});
 await cp(resolve(repo,rel),target,{force:true});
}
await writeFile(join(out,'supabase/config.toml'),`[functions.multiplan-stage7-worker-canonical-r5-lab]\nverify_jwt = true\n\n[functions.multiplan-stage7-checkpoint-harness-r5-lab]\nverify_jwt = true\n`);
await writeFile(join(out,'PACKAGE-STATUS.md'),`# R5 predeploy review package — status BLOCKED\n\nThis package records local implementation and verification. It is not authorization to install SQL, provision secrets or deploy functions. The new Edge handlers remain disabled by default and verify_jwt remains enabled.\n\nBlocking items: (1) the runtime secret manager for the private Node coordinator has not been identified, so the second copy of MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64 has no verified destination; (2) no authenticated real Supabase session or R5 login was used; (3) no actual IPv4 Session Pooler TLS connection was made; (4) no deployed Edge-to-coordinator private handoff was exercised.\n\nNo remote calls, grants, secret writes, migrations or deployments were made.\n`);

const hashes={};
async function walk(dir){for(const entry of await readdir(dir,{withFileTypes:true})){const abs=join(dir,entry.name);if(entry.isDirectory())await walk(abs);else{const rel=safeRel(relative(out,abs));if(rel==='MANIFEST.sha256.json'||/\.env(?:\.|$)|\.log$|\.zip$|\.bundle$/i.test(rel))continue;hashes[rel]=createHash('sha256').update(await readFile(abs)).digest('hex');}}}
await walk(out);
for(const rel of Object.keys(hashes)){
 const bytes=await readFile(join(out,rel));
 const pemMarkers=['-----BEGIN '+'PRIVATE KEY-----','-----BEGIN RSA '+'PRIVATE KEY-----'];
 if(pemMarkers.some(marker=>bytes.includes(Buffer.from(marker))))throw Error(`PRIVATE_KEY_MATERIAL_FOUND:${rel}`);
}
const v2Path=join(out,'artifacts/stage7-r5-security-v2-20261125/migration.sql');
const final6Path=join(out,'artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql');
const manifest={package:'MULTIPLAN_STAGE7_R5_PREDEPLOY_REVIEW',manifest_version:1,package_status:'BLOCKED',project_ref:'uttzuegoegquowakyfoh',base_candidate:'stage7-r5-lab-review-candidate-20261125-final6',integration_local_test:'tests/experimental-private-resume-r5-postgres.test.mjs',v2_migration_sha256:createHash('sha256').update(await readFile(v2Path)).digest('hex'),final6_dependency_sha256:createHash('sha256').update(await readFile(final6Path)).digest('hex'),file_count:Object.keys(hashes).length,files:hashes};
await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({packageDir:out,file_count:manifest.file_count,v2_migration_sha256:manifest.v2_migration_sha256,final6_dependency_sha256:manifest.final6_dependency_sha256,zipPath:`${out}.zip`},null,2));
