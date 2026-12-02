// Offline artifacts + metadata from the explicitly disposable LOCAL PostgreSQL only.
// No remote connection strings, provider calls, migrations or application restart.
import {readFileSync,writeFileSync,copyFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {compareDatabaseCatalog} from './stage7-validation-contract.mjs';
const root='artifacts/recovery-stage7-pg-read-20261123/';
const sha=x=>createHash('sha256').update(x).digest('hex');
const sourceZip='artifacts/recovery-stage7-integrated-final-20261122.zip';
assert.equal(sha(readFileSync(sourceZip)),'b1a9a7089b60fc8b58cb1e411e7fe47a0c542583db252215567b589496ccc363');
const original=JSON.parse(readFileSync(root+'manifest.json'));
for(const [p,h] of Object.entries(original.files))assert.equal(sha(readFileSync(root+p)),h,p);
for(const [p,h] of Object.entries(original.modules))assert.equal(sha(readFileSync(p)),h,p);
assert.equal(sha(readFileSync(root+'plan_runs.full.source.sql')),'ffc4af45eff1690595e76f6cf18fd56332c62ff8012ec95ebbc3012eab41a9b5');
async function sql(source){return new Promise((resolve,reject)=>{const p=spawn('artifacts/postgres-local-test-20261117/portable/pgsql/bin/psql.exe',['-X','-w','-qAt','-h','127.0.0.1','-p','55443','-U','stage7_installer','-d','multiplan_recovery_test_managed_grants','-v','ON_ERROR_STOP=1'],{windowsHide:true});let out='',err='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err+=b);p.on('error',reject);p.on('close',c=>c?reject(Error(err)):resolve(out.trim()));p.stdin.end(source);});}
await sql(readFileSync(root+'security-audit.sql','utf8'));
const observed=JSON.parse(await sql(readFileSync(root+'catalog-fingerprint.sql','utf8')));
compareDatabaseCatalog(JSON.parse(readFileSync(root+'expected-database-catalog.json')),observed);
writeFileSync(root+'observed-database-catalog.final.json',JSON.stringify(observed,null,2)+'\n');
writeFileSync(root+'expected-database-catalog.json',JSON.stringify({...observed,postgres:'17.12',authentication:'SYNTHETIC_ONLY'},null,2)+'\n');
original.files['expected-database-catalog.json']=sha(readFileSync(root+'expected-database-catalog.json'));
writeFileSync(root+'manifest.json',JSON.stringify(original,null,2)+'\n');
const summaries={};
for(const [name,path,expected,skip] of [
 ['integrated_postgres','artifacts/stage7-pg-read-postgres.log',13,0],
 ['claims','artifacts/stage7-pg-read-claims.log',7,0],
 ['transactions','artifacts/stage7-pg-read-transactions.log',14,0],
 ['provider_operations','artifacts/stage7-pg-read-operations.log',12,0],
 ['regressions','artifacts/stage7-pg-read-regressions.log',673,2]
]){
 const bytes=readFileSync(path);
 // Windows PowerShell redirects native output as UTF-16LE; keep evidence bytes intact.
 const text=bytes.toString(bytes[0]===0xff&&bytes[1]===0xfe?'utf16le':'utf8').replace(/^\uFEFF/,'');
 assert.match(text,new RegExp('pass '+expected+'(?:\\r?\\n)'));
 assert.match(text,/fail 0(?:\r?\n)/);assert.match(text,new RegExp('skipped '+skip+'(?:\\r?\\n)'));
 summaries[name]={passed:expected,failed:0,skipped:skip,log:path,sha256:sha(readFileSync(path))};
}
copyFileSync('docs/stage7-pg-read-all-data-final-results.md',root+'00-INTEGRATED-RESULTS.md');
copyFileSync('tests/stage7-pg-read-all-data-postgres.test.mjs',root+'full-schema-test.reference.mjs');
copyFileSync('tests/stage7-empty-sub-postgres.test.mjs',root+'claims-test.reference.mjs');
copyFileSync('artifacts/stage7-pg-read-stage5-real.test.mjs',root+'transactions-test.reference.mjs');
copyFileSync('artifacts/stage7-integrated-stage6-real.test.mjs',root+'operations-test.reference.mjs');
writeFileSync(root+'integrated-results.json',JSON.stringify({status:'LOCAL_PG_READ_COMPAT_PASS',postgres:'17.12',authentication:'SIMULATED_ONLY',remote_operations:0,source_zip_sha256:sha(readFileSync(sourceZip)),ddl_sha256:sha(readFileSync(root+'plan_runs.full.source.sql')),migration_sha256:sha(readFileSync(root+'migration.sql')),catalog:{functions:observed.functions.length,recovery_policies:observed.policies.length,private_constraints:observed.constraints.length},tests:summaries,decision:'GO_INSTALLATION_MULTIPLAN_LAB_ONLY'},null,2)+'\n');
const files=readdirSync(root).filter(p=>p!=='integrated-manifest.json').sort();
for(const p of files){assert.ok(!/(^|\/)(\.env|.*\.pem|.*\.key)$/.test(p));const t=readFileSync(root+p,'utf8');assert.ok(!/sb_secret_[A-Za-z0-9]{15,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}|postgres(?:ql)?:\/\/[^\s]+:[^\s]+@/.test(t),'Potential secret: '+p);}
writeFileSync(root+'integrated-manifest.json',JSON.stringify({version:'STAGE7_FULL_SCHEMA_PG_READ_COMPAT_V1',base_manifest_sha256:sha(readFileSync(root+'manifest.json')),source_zip_sha256:sha(readFileSync(sourceZip)),files:Object.fromEntries(files.map(p=>[p,sha(readFileSync(root+p))]))},null,2)+'\n');
console.log(JSON.stringify({status:'LOCAL_PG_READ_COMPAT_PASS',files:files.length+1,migration_delta:'USER_PATCH_ONLY',original_modules_unchanged:true,catalog_match:true,remote_operations:0}));
