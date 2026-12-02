// Exact r4 migration and live-owner race checks against the disposable PG 17 cluster.
// Set MULTIPLAN_STAGE7_R4_PG_TEST=1 to run. No remote Supabase calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {promisify} from 'node:util';

const enabled=process.env.MULTIPLAN_STAGE7_R4_PG_TEST==='1';
const psql='artifacts/postgres-local-test-20261117/portable/pgsql/bin/psql.exe';
const candidateDir=process.env.MULTIPLAN_STAGE7_R4_CANDIDATE??'artifacts/stage7-isolated-schema-candidate-20261124-r4-final5';
const port=Number(process.env.MULTIPLAN_STAGE7_R4_PG_PORT??55449),database=process.env.MULTIPLAN_STAGE7_R4_PG_DATABASE??'stage7_r4_final5_literal',schema='multiplan_recovery_isolated';
const adminPort=Number(process.env.MULTIPLAN_STAGE7_R4_ADMIN_PG_PORT??55448),adminDatabase=process.env.MULTIPLAN_STAGE7_R4_ADMIN_PG_DATABASE??'multiplan_stage7_r4_final_literal';
const manifestPath=`${candidateDir}/manifest.json`;
const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
const migration=readFileSync(`${candidateDir}/migration.sql`);
const sha=b=>createHash('sha256').update(b).digest('hex');
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const runA='11111111-1111-4111-8111-111111111111',runB='22222222-2222-4222-8222-222222222222',runC='33333333-3333-4333-8333-333333333333';
const attemptA='77777777-7777-4777-8777-777777777777',attemptB='88888888-8888-4888-8888-888888888888';
const localEnv={...process.env};for(const k of Object.keys(localEnv))if(k.toUpperCase().startsWith('PG'))delete localEnv[k];
function psqlRun(sql,{user='postgres',db=database,port:targetPort=port,timeout=20000}={}){
 const r=spawnSync(psql,['-X','-w','-qAt','-h','127.0.0.1','-p',String(targetPort),'-U',user,'-d',db,'-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8',windowsHide:true,env:localEnv,timeout});
 if(r.error)throw r.error;if(r.status!==0)throw Error((r.stderr||'PSQL_FAILED').slice(-1800));return r.stdout.trim();
}
function asWorker(actor,sql,{user='stage7_r4_worker'}={}){
 return psqlRun(`BEGIN; SET LOCAL ROLE ${schema}_executor; SELECT set_config('request.jwt.claim.sub','${actor}',true); SELECT set_config('request.jwt.claims','{"sub":"${actor}"}',true); ${sql}; COMMIT;`,{user});
}
const hexText=s=>`convert_from(decode('${Buffer.from(s).toString('hex')}','hex'),'UTF8')`;
function putSql(run,attempt,owner,sourcesRaw){
 const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture:'r4-live-owner-test-v1'};
 const payload={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',owner,run_id:run,versions,code_version:'a'.repeat(64),sources:JSON.parse(sourcesRaw),sources_hash:sha(sourcesRaw)};
 const raw=JSON.stringify(payload);
 return `${schema}.put_canonical_context('${run}'::uuid,'${attempt}'::uuid,${hexText(raw)},'${sha(raw)}',${hexText(sourcesRaw)})`;
}

test('r4 candidate manifest matches exact literal migration',{skip:!enabled},()=>{
 assert.equal(sha(migration),manifest.sql_sha256);
 for(const [source,digest]of Object.entries(manifest.sources))assert.equal(sha(readFileSync(source)),digest,source);
 assert.equal(manifest.schema,schema);assert.equal(manifest.owner_role,`${schema}_owner`);assert.equal(manifest.executor_role,`${schema}_executor`);
 assert.equal(psqlRun(`SELECT current_setting('server_version_num')::int >= 170000 AND current_setting('server_version_num')::int < 180000`),'t');
 assert.equal(psqlRun(`SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid='public.plan_runs'::regclass`),'t','test fixture must reproduce LAB: RLS enabled, FORCE disabled');
 assert.equal(psqlRun(`SELECT to_regnamespace('${schema}') IS NOT NULL AND obj_description('${schema}'::regnamespace,'pg_namespace')='MULTIPLAN_STAGE7_ISOLATED:${manifest.project_ref}:${manifest.source_digest}'`),'t');
});

test('installer/admin-option facts and restricted executor attributes',{skip:!enabled},()=>{
 const values=psqlRun(`SELECT json_build_object('installer_createrole',(SELECT rolcreaterole FROM pg_roles WHERE rolname='stage7_installer'),'installer_admin_option',(SELECT m.admin_option FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles u ON u.oid=m.member WHERE r.rolname='${schema}_executor' AND u.rolname='stage7_installer'),'installer_can_set_owner',pg_has_role('stage7_installer','${schema}_owner','SET'),'installer_can_create_owner',(SELECT has_database_privilege('${schema}_owner',current_database(),'CREATE')),'executor_login',(SELECT rolcanlogin FROM pg_roles WHERE rolname='${schema}_executor'),'executor_bypass',(SELECT rolbypassrls FROM pg_roles WHERE rolname='${schema}_executor'),'executor_createdb',(SELECT rolcreatedb FROM pg_roles WHERE rolname='${schema}_executor'),'executor_createrole',(SELECT rolcreaterole FROM pg_roles WHERE rolname='${schema}_executor'),'force_rls',(SELECT count(*)=5 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='${schema}' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity))`,{port:adminPort,db:adminDatabase});
 const parsed=JSON.parse(values);
 assert.deepEqual(parsed,{installer_createrole:true,installer_admin_option:true,installer_can_set_owner:false,installer_can_create_owner:false,executor_login:false,executor_bypass:false,executor_createdb:false,executor_createrole:false,force_rls:true});
 assert.equal(psqlRun(`SELECT NOT has_schema_privilege('stage7_installer','${schema}','USAGE') AND NOT has_schema_privilege('stage7_installer','${schema}','CREATE')`,{port:adminPort,db:adminDatabase}),'t');
});

test('plan_runs RLS remains effective for authenticated A and B without FORCE RLS',{skip:!enabled},()=>{
 const own=actor=>psqlRun(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${actor}',true); SELECT count(*) FROM public.plan_runs WHERE run_id='${runA}'; COMMIT;`);
 assert.equal(own(A).split('\n').at(-1),'1');
 assert.equal(own(B).split('\n').at(-1),'0');
 assert.equal(psqlRun(`SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid='public.plan_runs'::regclass`),'t');
});

test('live-owner SECURITY DEFINER has a fixed path and no public/authenticated execute',{skip:!enabled},()=>{
 const q=psqlRun(`SELECT json_build_object('definer',p.prosecdef,'safe_path',p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'],'owner_execute',has_function_privilege('${schema}_owner',p.oid,'EXECUTE'),'executor_execute',has_function_privilege('${schema}_executor',p.oid,'EXECUTE'),'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),'public_execute',EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE x.grantee=0 AND x.privilege_type='EXECUTE')) FROM pg_proc p WHERE p.oid='${schema}.assert_live_plan_run_owner(uuid)'::regprocedure`);
 assert.deepEqual(JSON.parse(q),{definer:true,safe_path:true,owner_execute:true,executor_execute:true,anon_execute:false,authenticated_execute:false,public_execute:false});
 assert.doesNotMatch(migration.toString('utf8').replace(/^--.*$/gm,''),/ALTER\s+TABLE\s+public\.plan_runs|CREATE\s+TRIGGER[^;]*public\.plan_runs|GRANT[^;]*public\.plan_runs/i);
});

test('owner A can bind/read; B cannot; changed owner cannot use stale binding',{skip:!enabled},()=>{
 psqlRun(`DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stage7_r4_worker') THEN CREATE ROLE stage7_r4_worker LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT; END IF; END $$; GRANT ${schema}_executor TO stage7_r4_worker WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;`);
 assert.equal(psqlRun(`SELECT (SELECT set_option AND NOT inherit_option AND NOT admin_option FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles u ON u.oid=m.member WHERE r.rolname='${schema}_executor' AND u.rolname='stage7_r4_worker') AND NOT has_table_privilege('stage7_r4_worker','${schema}.attempts','SELECT') AND NOT has_table_privilege('stage7_r4_worker','public.plan_runs','SELECT') AND NOT has_table_privilege('stage7_r4_worker','public.plan_runs','UPDATE')`),'t');
 psqlRun(`UPDATE public.plan_runs SET user_id='${A}' WHERE run_id='${runA}'`);
 const sources=JSON.stringify({constraints:{fixture:'synthetic'},curriculum:{fixture:'synthetic'},methodology:{fixture:'synthetic'}});
 asWorker(A,`SELECT ${putSql(runA,attemptA,A,sources)}`);
 const own=asWorker(A,`SELECT json_build_object('lab_result',${schema}.read_canonical_context('${runA}'::uuid,'${attemptA}'::uuid))`);
 assert.match(own,/payload_sha256/);
 assert.throws(()=>asWorker(B,`SELECT ${schema}.read_canonical_context('${runA}'::uuid,'${attemptA}'::uuid)`),/RECOVERY_FORBIDDEN/);
 assert.throws(()=>asWorker(B,`SELECT ${putSql(runA,attemptB,B,sources)}`),/RECOVERY_FORBIDDEN/);
 psqlRun(`UPDATE public.plan_runs SET user_id='${B}' WHERE run_id='${runA}'`);
 assert.throws(()=>asWorker(A,`SELECT ${schema}.read_canonical_context('${runA}'::uuid,'${attemptA}'::uuid)`),/RECOVERY_FORBIDDEN/);
 assert.throws(()=>asWorker(B,`SELECT ${schema}.read_canonical_context('${runA}'::uuid,'${attemptA}'::uuid)`),/RECOVERY_FORBIDDEN/);
});

test('live owner FOR SHARE lock serializes concurrent administrator transfer',{skip:!enabled,timeout:15000},async()=>{
 psqlRun(`INSERT INTO public.plan_runs(run_id,user_id) VALUES('${runB}','${B}') ON CONFLICT(run_id) DO UPDATE SET user_id=EXCLUDED.user_id`);
 const command=(sql)=>new Promise((resolve,reject)=>{const child=spawn(psql,['-X','-w','-qAt','-h','127.0.0.1','-p',String(port),'-U','stage7_r4_worker','-d',database,'-v','ON_ERROR_STOP=1','-c',sql],{windowsHide:true,env:localEnv});let err='';child.stderr.on('data',b=>err+=b);child.on('error',reject);child.on('close',code=>code===0?resolve():reject(Error(err.slice(-1200))));});
 const begin=Date.now();
 const holding=command(`BEGIN; SET LOCAL ROLE ${schema}_executor; SELECT set_config('request.jwt.claim.sub','${B}',true); SELECT ${schema}.assert_live_plan_run_owner('${runB}'::uuid); SELECT pg_sleep(2); COMMIT;`);
 await new Promise(r=>setTimeout(r,250));
 psqlRun(`UPDATE public.plan_runs SET user_id='${A}' WHERE run_id='${runB}'`,{timeout:10000});
 await holding;
 assert.ok(Date.now()-begin>=1700,'owner update must wait for row lock held through transaction');
 assert.throws(()=>asWorker(B,`SELECT ${schema}.assert_live_plan_run_owner('${runB}'::uuid)`),/RECOVERY_FORBIDDEN/);
});

test('deleted run and direct executor table access fail closed',{skip:!enabled},()=>{
 psqlRun(`INSERT INTO public.plan_runs(run_id,user_id) VALUES('${runC}','${A}') ON CONFLICT(run_id) DO UPDATE SET user_id=EXCLUDED.user_id`);
 asWorker(A,`SELECT ${schema}.assert_live_plan_run_owner('${runC}'::uuid)`);
 psqlRun(`DELETE FROM public.plan_runs WHERE run_id='${runC}'`);
 assert.throws(()=>asWorker(A,`SELECT ${schema}.assert_live_plan_run_owner('${runC}'::uuid)`),/RECOVERY_FORBIDDEN/);
 assert.throws(()=>asWorker(A,`SELECT count(*) FROM ${schema}.canonical_contexts`),/permission denied|denegado/i);
});
