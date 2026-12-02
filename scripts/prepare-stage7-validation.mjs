// Offline packaging only. Does not invoke a CLI, database or network.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs';
import {resolve,relative,join} from 'node:path';
import {createHash} from 'node:crypto';
import {localReviewCodeVersion} from '../shadow/pipeline-v1/local-review-checkpoint.mjs';
import {ACCEPTANCE_CASES} from './stage7-validation-contract.mjs';
// Managed-compatible package is the default; legacy artifacts remain untouched.
const managed=!process.argv.includes('--legacy-grants');
const root=resolve(import.meta.dirname,'..'),out=join(root,managed?'artifacts/recovery-stage7-managed-grants':'artifacts/recovery-stage7-validation');
const sha=x=>createHash('sha256').update(x).digest('hex');
const read=p=>readFileSync(join(root,p),'utf8');
const sources=['docs/sql/recovery-checkpoints-v1.supabase.proposed.sql','docs/sql/recovery-stage-checkpoints-v1.proposed.sql'];
const sql=sources.map(read),body=s=>s.replace(/^begin;\r?$/m,'').replace(/^commit;\r?$/m,'');
const guard=read('docs/sql/stage7-isolation-guard.sql');
const audit=read('docs/sql/stage7-security-audit.sql')+(managed?'\n'+read('docs/sql/stage7-managed-security-audit.sql'):'');
const grant='grant multiplan_recovery_owner to current_user with inherit false, set true;\n';
let base=body(sql[0]).replace('create schema multiplan_recovery authorization multiplan_recovery_owner;',grant+'create schema multiplan_recovery authorization multiplan_recovery_owner;').replace('revoke all on schema multiplan_recovery from public;','set local role multiplan_recovery_owner;\nrevoke all on schema multiplan_recovery from public;\nreset role;');
let stage=body(sql[1]);
if(managed){
 sources.push('docs/sql/stage7-private-claims.sql');
 const helper=read(sources.at(-1));
 base=base.replace('grant usage on schema public,auth to multiplan_recovery_owner;','grant usage on schema public to multiplan_recovery_owner;').replace('grant execute on function auth.uid() to multiplan_recovery_owner;','');
 // Keep only the metadata prerequisite for the existing Auth installation.
 const marker='-- Narrow read policy for the internal function owner; no new browser grants.';
 const at=base.indexOf(marker);if(at<0)throw Error('CLAIMS_INSERTION_POINT_MISSING');
 base=base.slice(0,at)+helper+'\n'+base.slice(at).replaceAll('auth.uid()','multiplan_recovery.verified_actor_uid()');
 stage=stage.replaceAll('auth.uid()','multiplan_recovery.verified_actor_uid()');
}
const sourceDigest=managed?sha(base+'\n'+stage):sha(sql.join('\n'));
const hardening=`
reset role;
create role multiplan_stage7_worker nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
grant multiplan_recovery_executor to multiplan_stage7_worker with inherit false, set true;
set local role multiplan_recovery_owner;
do $hardening$ declare r record; begin
 for r in select oid::regprocedure as signature from pg_proc where pronamespace='multiplan_recovery'::regnamespace loop
  execute format('alter function %s set search_path = pg_catalog, multiplan_recovery, pg_temp',r.signature);
 end loop;
 execute format('comment on schema multiplan_recovery is %L','MULTIPLAN_STAGE7_ISOLATED:'||current_setting('multiplan.validation.project_ref')||':${sourceDigest}');
end $hardening$;
revoke all on schema multiplan_recovery from anon,authenticated,service_role;
revoke all on all tables in schema multiplan_recovery from anon,authenticated,service_role;
revoke all on all functions in schema multiplan_recovery from anon,authenticated,service_role;
${managed?`do $$ begin
 execute format('revoke usage on schema multiplan_recovery from %I',session_user);
 execute format('revoke execute on function multiplan_recovery.verified_actor_uid() from %I',session_user);
end $$;`:""}
reset role;
revoke multiplan_recovery_owner from current_user;
`;
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'migration.sql'),`-- ISOLATED VALIDATION ONLY. One transaction; never apply to production.\nbegin;\n${guard}\n${base}\n${stage}\n${hardening}\n${audit}\ncommit;\n`);
for(const [src,dest] of [['docs/sql/stage7-security-audit.sql','security-audit.sql'],['docs/sql/stage7-rollback-disable.sql','rollback-disable.sql'],['docs/sql/stage7-catalog-fingerprint.sql','catalog-fingerprint.sql'],['docs/stage7-isolated-supabase-validation.md','RUNBOOK.md'],['docs/stage7-local-validation-results.md','LOCAL_RESULTS.md']])copyFileSync(join(root,src),join(out,dest));
if(managed)writeFileSync(join(out,'security-audit.sql'),audit);
const files=['migration.sql','security-audit.sql','rollback-disable.sql','catalog-fingerprint.sql','RUNBOOK.md','LOCAL_RESULTS.md'];
if(managed){for(const [src,dest] of [['docs/stage7-managed-grants-results.md','MANAGED_GRANTS_RESULTS.md'],['docs/sql/stage7-private-claims.sql','private-claims.source.sql'],['scripts/stage7-validation-contract.mjs','worker-boundary.reference.mjs']]){if(existsSync(join(root,src))){copyFileSync(join(root,src),join(out,dest));files.push(dest);}}}
writeFileSync(join(out,'acceptance-results.template.json'),JSON.stringify({environment:'NOT_CONFIGURED',authentication:'NOT_RUN',cases:Object.fromEntries(ACCEPTANCE_CASES.map(k=>[k,'NOT_RUN']))},null,2)+'\n');files.push('acceptance-results.template.json');
const catalog=managed?'artifacts/stage7-managed-grants-expected-catalog.json':'artifacts/stage7-expected-catalog.json';
if(existsSync(join(root,catalog))){const expected=JSON.parse(read(catalog));if(expected.source_digest!==sourceDigest)throw Error('STALE_EXPECTED_DATABASE_CATALOG');copyFileSync(join(root,catalog),join(out,'expected-database-catalog.json'));files.push('expected-database-catalog.json');}
const modules=['lib/v0125/recovery-ownership.mjs','lib/v0124/certified-runtime.mjs','shadow/pipeline-v1/provider-operations.mjs','shadow/pipeline-v1/stage-recovery.mjs','shadow/pipeline-v1/local-review-checkpoint.mjs','shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs','shadow/pipeline-v1/pipeline.mjs','shadow/pipeline-v1/session-provider.mjs','shadow/pipeline-v1/session-provider-split-critical.mjs','shadow/project-blueprint-v1/provider.mjs','shadow/project-blueprint-v1/gate.mjs','shadow/session-graph-v1/gate.mjs','shadow/pipeline-v1/critical-audit.mjs','scripts/stage7-validation-contract.mjs'];
const edge=['index.ts','operation-contract.mjs','evidence-store.mjs','durable-response.mjs','provider-output.mjs','output-budget.mjs','blueprint-trace-store.mjs'].map(p=>'supabase/functions/plan-project-blueprint-v1-shadow/'+p);
const manifest={version:'STAGE7_ISOLATED_VALIDATION_V1',source_digest:sourceDigest,shadow_code_version:localReviewCodeVersion(),node_version:process.version,production_ref_denied:'dvcrwzxznuqongutnifn',generation_enabled:false,remote_validation:'NOT_RUN',sources:Object.fromEntries(sources.map(p=>[p,sha(readFileSync(join(root,p)))])),modules:Object.fromEntries([...modules,...edge].map(p=>[p,sha(readFileSync(join(root,p)))])),files:Object.fromEntries(files.map(p=>[p,sha(readFileSync(join(out,p)))]))};
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({package:relative(root,out),files:[...files,'manifest.json'],remote_operations:0}));
