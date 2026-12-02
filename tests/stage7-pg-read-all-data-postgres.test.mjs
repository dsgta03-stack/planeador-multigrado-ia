// Real disposable PostgreSQL, complete schema supplied by the user; Auth is simulated.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {compareDatabaseCatalog} from '../scripts/stage7-validation-contract.mjs';
const enabled=process.env.MULTIPLAN_STAGE7_POSTGRES==='1';
const dir='artifacts/recovery-stage7-pg-read-20261123/',db='multiplan_recovery_test_managed_grants';
const sha=x=>createHash('sha256').update(x).digest('hex');
function sql(source,{database=db,user='stage7_installer'}={}){return new Promise((resolve,reject)=>{const p=spawn('artifacts/postgres-local-test-20261117/portable/pgsql/bin/psql.exe',['-X','-w','-qAt','-h','127.0.0.1','-p','55443','-U',user,'-d',database,'-v','ON_ERROR_STOP=1'],{windowsHide:true});let out='',err='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err+=b);p.on('error',reject);p.on('close',c=>c?reject(Error(err)):resolve(out.trim()));p.stdin.end(source);});}
const snapshot=`SELECT json_build_object(
 'columns',(select json_agg(json_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'comment',col_description(a.attrelid,a.attnum)) order by a.attnum) from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid='public.plan_runs'::regclass and a.attnum>0 and not a.attisdropped),
 'constraints',(select json_agg(pg_get_constraintdef(oid) order by conname) from pg_constraint where conrelid='public.plan_runs'::regclass),
 'indexes',(select json_agg(pg_get_indexdef(indexrelid) order by indexrelid::regclass::text) from pg_index where indrelid='public.plan_runs'::regclass),
 'triggers',(select json_agg(pg_get_triggerdef(oid) order by tgname) from pg_trigger where tgrelid='public.plan_runs'::regclass and not tgisinternal),
 'touch_function',encode(sha256(convert_to(pg_get_functiondef('public.touch_plan_run_updated_at()'::regprocedure),'UTF8')),'hex'),
 'teacher_policy',(select json_build_object('using',pg_get_expr(polqual,polrelid),'roles',polroles::text,'command',polcmd) from pg_policy where polrelid='public.plan_runs'::regclass and polname='Users can read their own plan runs'),
 'table_acl',(select relacl::text from pg_class where oid='public.plan_runs'::regclass),
 'rls',(select json_build_array(relrowsecurity,relforcerowsecurity) from pg_class where oid='public.plan_runs'::regclass));`;
test('patched migration with COMPLETE DDL and inherited pg_read_all_data',{skip:!enabled,timeout:90000},async t=>{
 const m=JSON.parse(readFileSync(dir+'manifest.json'));
 await t.test('exact final ZIP contents and DDL bytes are preserved',()=>{
  for(const [p,h] of Object.entries(m.files))assert.equal(sha(readFileSync(dir+p)),h,p);
  assert.equal(sha(readFileSync(dir+'plan_runs.full.source.sql')),'ffc4af45eff1690595e76f6cf18fd56332c62ff8012ec95ebbc3012eab41a9b5');
 });
 await t.test('simulate managed Auth privileges without GRANT OPTION',async()=>{
  await sql(`CREATE ROLE stage7_installer LOGIN NOSUPERUSER CREATEDB CREATEROLE; CREATE DATABASE ${db} OWNER stage7_installer; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;`,{database:'postgres',user:'postgres'});
  await sql('GRANT pg_read_all_data TO stage7_installer;',{user:'postgres'});
  assert.equal(await sql("SELECT pg_has_role(current_user,'pg_read_all_data','USAGE');"),'t');
  const bootstrap=readFileSync('tests/fixtures/stage7-managed-auth-bootstrap.sql','utf8').split('set role stage7_installer;')[0];
  await sql(bootstrap,{user:'postgres'});
  assert.equal(await sql("SELECT has_schema_privilege(current_user,'auth','USAGE') AND NOT has_schema_privilege(current_user,'auth','USAGE WITH GRANT OPTION') AND has_function_privilege(current_user,'auth.uid()','EXECUTE') AND NOT has_function_privilege(current_user,'auth.uid()','EXECUTE WITH GRANT OPTION') AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user);"),'t');
 });
 let before;
 await t.test('apply complete supplied DDL: 16 columns, 3 constraints, 5 indexes and trigger',async()=>{
  await sql(readFileSync(dir+'plan_runs.full.source.sql','utf8'));
  before=JSON.parse(await sql(snapshot));
  assert.equal(before.columns.length,16);assert.equal(before.constraints.length,3);assert.equal(before.indexes.length,5);assert.equal(before.triggers.length,1);assert.deepEqual(before.rls,[true,false]);
  writeFileSync(dir+'plan_runs.catalog.before.json',JSON.stringify(before,null,2)+'\n');
 });
 await t.test('only final ZIP migration applies atomically with non-superuser installer',async()=>{
  const migration=readFileSync(dir+'migration.sql','utf8');
  await assert.rejects(sql(migration),/ISOLATED_TARGET_REQUIRED/);
  assert.equal(await sql("SELECT to_regnamespace('multiplan_recovery') IS NULL;"),'t');
  const old=readFileSync('artifacts/recovery-stage7-integrated-20261122/migration.sql','utf8');
  const source=JSON.parse(readFileSync(dir+'source-manifest.before-patch.json'));
  assert.equal(sha(old),source.files['migration.sql']);
  const prefix="SET multiplan.validation.project_ref='uttzuegoegquowakyfoh'; SET multiplan.validation.authorized_isolated='YES';";
  await assert.rejects(sql(prefix+old),/TEMPORARY_INSTALLER_ACCESS_NOT_REMOVED/);
  assert.equal(await sql("SELECT to_regnamespace('multiplan_recovery') IS NULL;"),'t');
  await sql(prefix+migration);
 });

 await t.test('inherited effective USAGE is allowed while explicit installer ACL is absent',async()=>{
  assert.equal(await sql("SELECT has_schema_privilege(current_user,'multiplan_recovery','USAGE') AND NOT EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a WHERE n.nspname='multiplan_recovery' AND a.grantee=(SELECT oid FROM pg_roles WHERE rolname=session_user) AND a.privilege_type='USAGE');"),'t');
  await sql(readFileSync(dir+'security-audit.sql','utf8'));
 });
 await t.test('explicit leftover installer USAGE still rejects, cleanup removes the test grant',async()=>{
  await sql('GRANT USAGE ON SCHEMA multiplan_recovery TO stage7_installer;',{user:'postgres'});
  try{await assert.rejects(sql(readFileSync(dir+'security-audit.sql','utf8')),/TEMPORARY_INSTALLER_ACCESS_NOT_REMOVED/);}
  finally{await sql('REVOKE USAGE ON SCHEMA multiplan_recovery FROM stage7_installer;',{user:'postgres'});}
  await sql(readFileSync(dir+'security-audit.sql','utf8'));
 });
 await t.test('all original plan_runs definitions remain unchanged',async()=>{
  const after=JSON.parse(await sql(snapshot));assert.deepEqual(after,before);
  writeFileSync(dir+'plan_runs.catalog.after.json',JSON.stringify(after,null,2)+'\n');
 });
 await t.test('exact expected 13 functions, 4 recovery policies and 19 private constraints',async()=>{
  const observed=JSON.parse(await sql(readFileSync(dir+'catalog-fingerprint.sql','utf8')));
  const expected=JSON.parse(readFileSync(dir+'expected-database-catalog.json'));
  assert.equal(observed.functions.length,13);assert.equal(observed.policies.length,4);assert.equal(observed.constraints.length,19);
  assert.equal(compareDatabaseCatalog(expected,observed),true);
  writeFileSync(dir+'observed-database-catalog.json',JSON.stringify(observed,null,2)+'\n');
 });
 await t.test('private ACL/search_path/FORCE RLS audits and public grants remain correct',async()=>{
  await sql(readFileSync(dir+'security-audit.sql','utf8'));
  assert.equal(await sql("SELECT has_table_privilege('authenticated','public.plan_runs','SELECT') AND NOT has_table_privilege('authenticated','public.plan_runs','INSERT,UPDATE,DELETE') AND NOT has_table_privilege('anon','public.plan_runs','SELECT,INSERT,UPDATE,DELETE') AND has_table_privilege('service_role','public.plan_runs','SELECT,INSERT,UPDATE,DELETE') AND has_column_privilege('multiplan_recovery_owner','public.plan_runs','run_id','SELECT,REFERENCES') AND NOT has_column_privilege('multiplan_recovery_owner','public.plan_runs','input_json','SELECT');"),'t');
  await sql(readFileSync('tests/fixtures/stage7-managed-claims-checks.sql','utf8'),{user:'postgres'});
 });
 await t.test('real RLS: A/B own rows, orphan invisible, no identity or cross-owner rejected',async()=>{
  let fixture=readFileSync('tests/fixtures/stage7-managed-owner-checks.sql','utf8');
  fixture=fixture.replace(/insert into public\.plan_runs values[\s\S]*?;/,`insert into public.plan_runs(run_id,user_id,input_json,request_hash) values
   ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','{}','synthetic-A'),
   ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','{}','synthetic-B'),
   ('10000000-0000-4000-8000-000000000003',null,'{}','synthetic-orphan');`);
  await sql(fixture,{user:'postgres'});
 });
 await t.test('NOT NULL, status, defaults, timestamp trigger and ON DELETE SET NULL work',async()=>{
  await sql(`BEGIN;
   INSERT INTO auth.users VALUES('20000000-0000-4000-8000-000000000009');
   INSERT INTO public.plan_runs(run_id,user_id,input_json,request_hash,updated_at) VALUES('10000000-0000-4000-8000-000000000009','20000000-0000-4000-8000-000000000009','{}','synthetic-catalog','2000-01-01Z');
   DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.plan_runs WHERE run_id='10000000-0000-4000-8000-000000000009' AND status='PREPARED' AND engine_version='V2' AND retrieval_version='RAG-LEXICAL-CONTEXTUAL-V1') THEN RAISE EXCEPTION 'DEFAULTS_CHANGED'; END IF;
    BEGIN INSERT INTO public.plan_runs(request_hash) VALUES('synthetic'); RAISE EXCEPTION 'NULL_INPUT_ACCEPTED'; EXCEPTION WHEN not_null_violation THEN NULL; END;
    BEGIN INSERT INTO public.plan_runs(input_json) VALUES('{}'); RAISE EXCEPTION 'NULL_HASH_ACCEPTED'; EXCEPTION WHEN not_null_violation THEN NULL; END;
    BEGIN UPDATE public.plan_runs SET status='INVALID'; RAISE EXCEPTION 'STATUS_ACCEPTED'; EXCEPTION WHEN check_violation THEN NULL; END;
   END $$;
   UPDATE public.plan_runs SET status='GENERATING' WHERE run_id='10000000-0000-4000-8000-000000000009';
   DELETE FROM auth.users WHERE id='20000000-0000-4000-8000-000000000009';
   DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.plan_runs WHERE run_id='10000000-0000-4000-8000-000000000009' AND user_id IS NULL AND updated_at>'2026-01-01Z') THEN RAISE EXCEPTION 'TRIGGER_OR_FK_CHANGED'; END IF; END $$;
   ROLLBACK;`,{user:'postgres'});
 });
 await t.test('seed explicitly synthetic required fields for existing transactional regressions',async()=>{
  await sql(`INSERT INTO auth.users VALUES('20000000-0000-4000-8000-000000000001'),('20000000-0000-4000-8000-000000000002');
   INSERT INTO public.plan_runs(run_id,user_id,input_json,request_hash) VALUES('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','{}','stage7-local-only');
   CREATE TABLE public.unrelated_sentinel(value text); INSERT INTO public.unrelated_sentinel VALUES('preserve');`,{user:'postgres'});
 });
});
