import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixture} from './fixtures/stage-recovery-synthetic.mjs';
import {canonical,hash,sourceBinding} from '../artifacts/recovery-stage7-isolated-r4-canonical-worker-final3/vendor/contracts.mjs';
import {createLabPostgresCanonicalContext,readLabPostgresRecoveryBundle} from '../artifacts/recovery-stage7-isolated-r4-canonical-worker-final3/vendor/canonical-store.mjs';
import {createAuthenticatedCanonicalLabWorker,isAllowedLabOperationQuery} from '../artifacts/recovery-stage7-isolated-r4-canonical-worker-final3/vendor/worker-core.mjs';

const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const run='11111111-1111-4111-8111-111111111111';
const attempt='22222222-2222-4222-8222-222222222222';
const ref='uttzuegoegquowakyfoh';
const versions={canonical_store:'POSTGRES_CANONICAL_V1'};
const codeVersion='a'.repeat(64);
const requestId='sessiongraph-review-methodology-synthetic';
const inputHash='b'.repeat(64);
const sha=value=>createHash('sha256').update(value).digest('hex');
const uuidSql="'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'";

function setup(){
 const sources=structuredClone(fixture().src),queries=[],roles=[],claims=[],dbErrors=[];
 let saved=null;
 const target={project_ref:ref,url:`https://${ref}.supabase.co`,database_host:`db.${ref}.supabase.co`,sslmode:'verify-full',authorized_isolated:true};
 const bundle=()=>{
  const context=JSON.parse(saved.payload);
  const bindings={owner,run_id:run,attempt_id:attempt,canonical_context_hash:hash(context),sources_hash:hash(sources),versions,code_version:codeVersion};
  const state={version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings,sources,stages:{},review_state:{data:{families:{METHODOLOGY:{request_id:requestId,input_hash:inputHash,status:'PENDING'}}}},provider_operations:{[requestId]:{request_id:requestId,operation_id:requestId,family:'METHODOLOGY',input_hash:inputHash,state:'PENDING'}}};
  const checkpoint={data:state,digest:hash(state)},payload=canonical(checkpoint);
  return {bundle_version:'RECOVERY_BUNDLE_V1',owner_id:owner,run_id:run,attempt_id:attempt,canonical:saved,checkpoint:{payload,payload_sha256:sha(payload),revision:1,bindings,versions:{checkpoint_version:state.version,code_version:codeVersion,canonical_versions:versions}},operations:[{attempt_id:attempt,request_id:requestId,input_hash:inputHash,family:'METHODOLOGY',code_version:codeVersion,registered_revision:1}]};
 };
 const database={project_ref:ref,transaction:async(fn,identity)=>{try{return await fn({query:async(sql,args=[])=>{
  if(sql.startsWith('SET LOCAL ROLE')){roles.push(sql);return [];}
  if(sql.includes('FROM pg_roles'))return [{role:'multiplan_recovery_isolated_executor',login:'multiplan_stage7_isolated_login',rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,can_set_owner:false}];
  if(sql.includes('set_config')){claims.push(args);return [];}
  if(sql.startsWith('SELECT json_build_object')){
   queries.push(sql);
   if(!isAllowedLabOperationQuery(sql))throw Error('LAB_OPERATION_NOT_ALLOWED');
   if(sql.includes('.put_canonical_context(')){
    const encoded=[...sql.matchAll(/decode\('([a-f0-9]+)'/g)].map(m=>Buffer.from(m[1],'hex').toString('utf8'));
    saved={payload:encoded[0],payload_sha256:encoded[1]};
    return [{lab_result:saved}];
   }
   if(sql.includes('.read_canonical_context('))return [{lab_result:saved}];
   if(sql.includes('.read_bundle('))return [{lab_result:bundle()}];
  }
  throw Error('UNEXPECTED_SQL');
 }})}catch(error){dbErrors.push(error?.message??String(error));throw error;}}};
 const fetchImpl=async url=>{
  const path=new URL(url).pathname;
  if(path==='/auth/v1/user')return Response.json({id:owner});
  if(path==='/rest/v1/plan_runs')return Response.json([{run_id:run,user_id:owner}]);
  throw Error('UNEXPECTED_AUTH_ENDPOINT');
 };
 const handler=createAuthenticatedCanonicalLabWorker({enabled:true,target,publishableKey:'sb_publishable_mock',fetchImpl,database,loadOriginalSources:async identity=>identity.owner===owner&&identity.run_id===run&&identity.attempt_id===attempt?sources:null,versions,codeVersion,expectedLoginRole:'multiplan_stage7_isolated_login'});
 const call=async operation=>(async()=>{const r=await handler(new Request('https://worker.local/',{method:'POST',headers:{authorization:'Bearer synthetic-session-token'},body:JSON.stringify({operation,run_id:run,attempt_id:attempt})}));return {status:r.status,body:await r.json()};})();
 return {call,queries,roles,claims,dbErrors,get saved(){return saved;}};
}

test('closed SQL allowlist accepts exactly the three isolated RPC forms and rejects legacy/arbitrary SQL',async()=>{
 const calls=[
  `SELECT json_build_object('lab_result',multiplan_recovery_isolated.read_canonical_context(${uuidSql}));`,
  `SELECT json_build_object('lab_result',multiplan_recovery_isolated.read_bundle(${uuidSql}));`,
  `SELECT json_build_object('lab_result',multiplan_recovery_isolated.put_canonical_context('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',convert_from(decode('abcd','hex'),'UTF8'),convert_from(decode('${'b'.repeat(64)}','hex'),'UTF8'),convert_from(decode('ef01','hex'),'UTF8')));`
 ];
 for(const sql of calls)assert.equal(isAllowedLabOperationQuery(sql),true,sql);
 for(const sql of [
  calls[0].replace('multiplan_recovery_isolated.','multiplan_recovery.'),
  calls[1]+' SELECT 1;',
  "SELECT 1;",
  calls[1].replace('read_bundle','unlisted_rpc'),
  calls[1].replace("'22222222-2222-4222-8222-222222222222'));","'22222222-2222-4222-8222-222222222222')); DROP TABLE plan_runs; --")
 ])assert.equal(isAllowedLabOperationQuery(sql),false,sql);
 const generated=[],synthetic={sources:{test:'synthetic-only'}};
 const transport=async sql=>{generated.push(sql);return {payload:canonical(synthetic),payload_sha256:hash(synthetic)};};
 const scope={transport,runId:run,attemptId:attempt,labOnly:true};
 await createLabPostgresCanonicalContext(scope).exclusive(io=>io.write(synthetic));
 const readScope={...scope,transport:async sql=>{generated.push(sql);return null;}};
 await createLabPostgresCanonicalContext(readScope).exclusive(io=>io.read());
 await assert.rejects(readLabPostgresRecoveryBundle(readScope),/RECOVERY_BUNDLE_INVALID/);
 assert.equal(generated.length,3);
 assert.ok(generated.every(isAllowedLabOperationQuery),JSON.stringify(generated));
});

test('enabled route persists and reads canonical context only through isolated-schema RPC',async()=>{
 const s=setup();
 const put=await s.call('put_canonical_context');
 assert.equal(put.status,200,JSON.stringify({body:put.body,queries:s.queries,roles:s.roles,claims:s.claims,dbErrors:s.dbErrors}));
 assert.ok(s.saved);
 const read=await s.call('read_canonical_context');
 assert.equal(read.status,200,JSON.stringify(read.body));
 assert.equal(read.body.context_hash,put.body.context_hash);
 assert.ok(s.queries.every(isAllowedLabOperationQuery));
 assert.ok(s.queries.some(q=>q.includes('.put_canonical_context(')));
 assert.ok(s.queries.some(q=>q.includes('.read_canonical_context(')));
 assert.ok(s.roles.every(q=>q==='SET LOCAL ROLE multiplan_recovery_isolated_executor'));
 assert.ok(s.claims.every(([sub,claimsJson])=>sub===owner&&JSON.parse(claimsJson).sub===owner));
});

test('enabled read_bundle reaches only isolated RPC and keeps PENDING blocked',async()=>{
 const s=setup();assert.equal((await s.call('put_canonical_context')).status,200);
 const result=await s.call('read_bundle');
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(result.body.code,'LAB_EVIDENCE_BLOCKED');
 assert.deepEqual(result.body.unresolved,[{request_id:requestId,state:'PENDING'}]);
 assert.equal(result.body.recovery_authorized,false);
 assert.ok(s.queries.at(-1).includes('multiplan_recovery_isolated.read_bundle('));
 assert.ok(s.queries.every(isAllowedLabOperationQuery));
});
