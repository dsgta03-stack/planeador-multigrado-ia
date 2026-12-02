// Opt-in PostgreSQL checks for the isolated Stage 7 schema candidate.
// Uses only the disposable local DB; no Supabase project or real credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createLabPostgresTransport} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';

const enabled=process.env.MULTIPLAN_STAGE7_ISOLATED_TEST==='1';
const psql='artifacts/postgres-local-test-20261117/portable/pgsql/bin/psql.exe';
const database='multiplan_stage7_isolated_candidate_r4_20261124';
const common=['-X','-w','-qAt','-h','127.0.0.1','-p','55443','-U','stage7_installer','-d',database,'-v','ON_ERROR_STOP=1'];
const query=sql=>execFileSync(psql,[...common,'-c',sql],{encoding:'utf8',windowsHide:true}).trim();
const attempt=sql=>spawnSync(psql,[...common,'-c',sql],{encoding:'utf8',windowsHide:true});
const actorA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',actorB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('Stage7 isolated schema: RLS, grants and owner roles',{skip:!enabled},()=>{
 const roles=JSON.parse(query(`select json_build_object('owner_login',o.rolcanlogin,'owner_super',o.rolsuper,'owner_bypass',o.rolbypassrls,'owner_createdb',o.rolcreatedb,'owner_createrole',o.rolcreaterole,'owner_inherit',o.rolinherit,'executor_login',e.rolcanlogin,'executor_super',e.rolsuper,'executor_bypass',e.rolbypassrls,'executor_createdb',e.rolcreatedb,'executor_createrole',e.rolcreaterole,'executor_inherit',e.rolinherit,'executor_select_attempts',has_table_privilege('multiplan_recovery_isolated_r4_local_executor','multiplan_recovery_isolated_r4_local.attempts','select'),'executor_select_plan_runs',has_table_privilege('multiplan_recovery_isolated_r4_local_executor','public.plan_runs','select'),'owner_still_settable_by_installer',pg_has_role('stage7_installer','multiplan_recovery_isolated_r4_local_owner','SET'),'owner_database_create',has_database_privilege('multiplan_recovery_isolated_r4_local_owner',current_database(),'CREATE'),'schema_owned_by_owner',(select nspowner=o.oid from pg_namespace where nspname='multiplan_recovery_isolated_r4_local'),'all_functions_owned_by_owner',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='multiplan_recovery_isolated_r4_local' and p.proowner<>o.oid)) from pg_roles o cross join pg_roles e where o.rolname='multiplan_recovery_isolated_r4_local_owner' and e.rolname='multiplan_recovery_isolated_r4_local_executor'`));
 assert.deepEqual(roles,{owner_login:false,owner_super:false,owner_bypass:false,owner_createdb:false,owner_createrole:false,owner_inherit:false,executor_login:false,executor_super:false,executor_bypass:false,executor_createdb:false,executor_createrole:false,executor_inherit:false,executor_select_attempts:false,executor_select_plan_runs:false,owner_still_settable_by_installer:false,owner_database_create:false,schema_owned_by_owner:true,all_functions_owned_by_owner:true});
 const forced=query(`select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='multiplan_recovery_isolated_r4_local' and c.relkind='r' and c.relrowsecurity and c.relforcerowsecurity`);
 assert.equal(forced,'5');
 assert.equal(query(`select count(*) from pg_policies where schemaname='multiplan_recovery_isolated_r4_local'`),'5');
});

test('Stage7 isolated schema: authenticated synthetic A/B RLS isolation',{skip:!enabled},()=>{
 const a=query(`begin; set local role stage7_lab_authenticated; select set_config('request.jwt.claim.sub','${actorA}',true); select count(*) filter(where user_id<>auth.uid()) from public.plan_runs; select count(*) filter(where run_id='11111111-1111-4111-8111-111111111111') from public.plan_runs; rollback;`).split(/\r?\n/).filter(x=>/^\d+$/.test(x));
 const b=query(`begin; set local role stage7_lab_authenticated; select set_config('request.jwt.claim.sub','${actorB}',true); select count(*) filter(where user_id<>auth.uid()) from public.plan_runs; select count(*) filter(where run_id='22222222-2222-4222-8222-222222222222') from public.plan_runs; rollback;`).split(/\r?\n/).filter(x=>/^\d+$/.test(x));
 assert.deepEqual(a,['0','1']);assert.deepEqual(b,['0','1']);
});

test('Stage7 isolated schema: executor cannot read private rows directly',{skip:!enabled},()=>{
 const result=attempt(`begin; set local role multiplan_recovery_isolated_r4_local_executor; select set_config('request.jwt.claim.sub','${actorA}',true); select count(*) from multiplan_recovery_isolated_r4_local.attempts; rollback;`);
 assert.notEqual(result.status,0);assert.match(result.stderr,/permission denied for table attempts/);
});

test('Stage7 isolated schema: lab adapter pins schema and transaction identity',{skip:!enabled},async()=>{
 const transport=createLabPostgresTransport({psql,database,port:55443,actor:actorA,loginRole:'stage7_installer',schema:'multiplan_recovery_isolated_r4_local',labOnly:true});
 assert.equal(await transport(`SELECT json_build_object('lab_result',current_setting('request.jwt.claim.sub',true));`),actorA);
 assert.equal(await transport(`SELECT json_build_object('lab_result',multiplan_recovery_isolated_r4_local.read_canonical_context('11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333'));`),null);
 await assert.rejects(transport(`SELECT json_build_object('lab_result',multiplan_recovery_isolated_r4_local.read_bundle('11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333'));`),/RECOVERY_FORBIDDEN/);
 assert.throws(()=>createLabPostgresTransport({psql,database,port:55443,actor:actorA,loginRole:'stage7_installer',schema:'multiplan_recovery_isolated_r4_local; drop schema public',labOnly:true}),/LOCAL_POSTGRES_LAB_REQUIRED/);
 assert.throws(()=>createLabPostgresTransport({psql,database:'multiplan_recovery_test_generic',port:55443,actor:actorA,loginRole:'stage7_installer',schema:'multiplan_recovery_isolated_r4_local',labOnly:true}),/LOCAL_POSTGRES_LAB_REQUIRED/);
});
