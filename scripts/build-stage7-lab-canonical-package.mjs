// Offline assembly only. Never connects to a database or installs permissions.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ACCEPTANCE_CASES} from './stage7-validation-contract.mjs';
const sources=['docs/sql/recovery-canonical-context-v1.proposed.sql','docs/sql/recovery-read-bundle-v1.proposed.sql'];
const sha=x=>createHash('sha256').update(x).digest('hex');
const body=p=>readFileSync(p,'utf8').replace(/^begin;\s*$/m,'').replace(/^set local role multiplan_recovery_owner;\s*$/m,'').replace(/^reset role;\s*$/m,'').replace(/^commit;\s*$/m,'');
const guard=`begin;
do $$ begin
 if to_regnamespace('multiplan_recovery') is null then raise exception 'STAGE7_SCHEMA_REQUIRED'; end if;
 if not pg_has_role(current_user,'multiplan_recovery_owner','SET') then
 raise exception 'AUTHORIZED_SCHEMA_OWNER_INSTALLER_REQUIRED'; end if;
 if (select nspowner from pg_namespace where nspname='multiplan_recovery') <> 'multiplan_recovery_owner'::regrole then raise exception 'SCHEMA_OWNER_MISMATCH'; end if;
 if to_regprocedure('multiplan_recovery.verified_actor_uid()') is null
 or to_regprocedure('multiplan_recovery.create_stage_attempt(uuid,uuid,jsonb,jsonb,jsonb)') is null
 or to_regprocedure('multiplan_recovery.append_stage_state(uuid,uuid,bigint,bigint,text,text)') is null
 or to_regprocedure('multiplan_recovery.acquire(uuid,uuid,bigint,jsonb,jsonb,integer)') is null
 or to_regprocedure('multiplan_recovery.renew(uuid,uuid,bigint,bigint,integer)') is null
 or to_regprocedure('multiplan_recovery.release(uuid,uuid,bigint,bigint)') is null
 then raise exception 'STAGE7_CONTRACT_REQUIRED'; end if;
 if exists(select 1 from unnest(array['attempts','checkpoints','operations']) t(name)
 left join pg_class c on c.oid=to_regclass('multiplan_recovery.'||t.name)
 where c.oid is null or not c.relrowsecurity or not c.relforcerowsecurity
 or c.relowner<>'multiplan_recovery_owner'::regrole) then raise exception 'STAGE7_FORCED_RLS_REQUIRED'; end if;
 if to_regclass('multiplan_recovery.canonical_contexts') is not null
 or to_regprocedure('multiplan_recovery.read_bundle(uuid,uuid)') is not null
 then raise exception 'ADDITIVE_OBJECTS_ALREADY_EXIST_REVIEW_REQUIRED'; end if;
end $$;
set local role multiplan_recovery_owner;
`;
const directory='artifacts/recovery-stage7-lab-canonical-20261124';mkdirSync(directory,{recursive:true});
const migration=guard+sources.map(body).join('\n')+'\nreset role;\ncommit;\n';
writeFileSync(directory+'/migration.sql',migration);
copyFileSync('docs/sql/stage7-lab-canonical-catalog-readonly.sql',directory+'/catalog-readonly.sql');
copyFileSync('docs/stage7-lab-canonical-installation-preparation.md',directory+'/RUNBOOK.md');
const cases=[...ACCEPTANCE_CASES,'CANONICAL_IMMUTABLE_CREATE','CANONICAL_ATOMIC_BUNDLE','CANONICAL_MISSING_NO_RECONSTRUCTION','BUNDLE_RUN_ATTEMPT_OWNER_MATCH','BUNDLE_PENDING_UNKNOWN_BLOCKED','BUNDLE_CORRUPT_HASH_DENIED','COMMIT_RESPONSE_LOST_SAME_ID'];
writeFileSync(directory+'/auth-acceptance.template.json',JSON.stringify({project_ref:'uttzuegoegquowakyfoh',worker_version_expected:18,worker_source_sha256:null,remote_catalog_sha256:null,authorized_installer_verified:false,real_auth_results:Object.fromEntries(cases.map(k=>[k,'NOT_RUN'])),production_recovery_enabled:false},null,2));
const packaged=['migration.sql','catalog-readonly.sql','RUNBOOK.md','auth-acceptance.template.json'];
writeFileSync(directory+'/manifest.json',JSON.stringify({scope:'PREPARED_ONLY_NOT_REMOTE_INSTALLED',sources:Object.fromEntries(sources.map(p=>[p,sha(readFileSync(p))])),migration_sha256:sha(migration),files:Object.fromEntries(packaged.map(p=>[p,sha(readFileSync(directory+'/'+p))]))},null,2));
console.log(JSON.stringify({directory,migration_sha256:sha(migration)}));
