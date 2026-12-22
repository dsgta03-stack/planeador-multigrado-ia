// Isolated LAB handler core. No entrypoint/deploy/config changes or AI imports.
import {createIsolatedOwnershipBoundary} from './ownership-boundary.mjs';
import {canonical,hash,assertContract,constraintsHash,snapshotHash,sourceBinding} from './contracts.mjs';
import {createLabPostgresCanonicalContext,readLabPostgresRecoveryBundle} from './canonical-store.mjs';
const LAB='uttzuegoegquowakyfoh';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const runUuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const fail=code=>{throw Error(code);};
const reply=(status,code,extra={})=>Response.json({code,...extra},{status,headers:{'cache-control':'no-store'}});
const actions=new Set(['put_canonical_context','read_canonical_context','read_bundle']);
const EXECUTOR='multiplan_recovery_canonical_executor';
const sqlUuid=String.raw`[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}`;
const sqlEncodedText=String.raw`convert_from\(decode\('[0-9a-f]*','hex'\),'UTF8'\)`;
const allowedLabOperationSql=new RegExp(String.raw`^SELECT multiplan_recovery_isolated\.(?:(?:read_canonical_context|read_bundle)\('${sqlUuid}','${sqlUuid}'\)|put_canonical_context\('${sqlUuid}','${sqlUuid}',${sqlEncodedText},${sqlEncodedText},${sqlEncodedText}\)) AS lab_result;$`);
export function isAllowedLabOperationQuery(sql){return typeof sql==='string'&&allowedLabOperationSql.test(sql);}
function validateContext(c,identity,versions,codeVersion){
 if(!c||c.context_version!=='CANONICAL_RECOVERY_CONTEXT_V1'||c.owner!==identity.owner||c.run_id!==identity.run_id||c.context_id!==hash({owner:identity.owner,run_id:identity.run_id})||canonical(c.versions)!==canonical(versions)||c.code_version!==codeVersion)fail('CANONICAL_CONTEXT_BINDING_MISMATCH');
 if(!c.sources||Object.keys(c.sources).sort().join(',')!=='constraints,curriculum,methodology')fail('CANONICAL_CONTEXT_CORRUPT');
 for(const [schema,key]of [['TeacherConstraintsV1','constraints'],['CurriculumSnapshotV1','curriculum'],['MethodologyDecisionV1','methodology']])assertContract(schema,c.sources[key]);
 if(c.sources_hash!==hash(c.sources)||c.sources.constraints.constraints_hash!==constraintsHash(c.sources.constraints)||c.sources.curriculum.snapshot_hash!==snapshotHash(c.sources.curriculum)||hash(c.source_bindings)!==hash(sourceBinding(c.sources)))fail('CANONICAL_CONTEXT_CORRUPT');
 return c;
}
export function createAuthenticatedCanonicalLabWorker({enabled=false,target,publishableKey,fetchImpl,database,loadOriginalSources,versions,codeVersion,expectedLoginRole,verifyCoordinatorRequest,assertAdmission,onSafeFailure=()=>{}}={}){
 // These are SERVER dependencies, never request/body fields. No privileged URL
 // or token is accepted through HTTP. The DB driver must resolve after COMMIT.
 let boundary;
 return async request=>{
  if(enabled!==true)return reply(404,'LAB_CANONICAL_WORKER_DISABLED');
  try{
   if(target?.project_ref!==LAB||database?.project_ref!==LAB||versions?.canonical_store!=='POSTGRES_CANONICAL_V1'||!/^[a-f0-9]{64}$/.test(codeVersion??'')||!expectedLoginRole||typeof database?.transaction!=='function')fail('LAB_CONFIGURATION_REQUIRED');
   boundary??=createIsolatedOwnershipBoundary({target,publishableKey,fetchImpl,executorRole:EXECUTOR});
   if(request.method!=='POST')return reply(405,'LAB_METHOD_NOT_ALLOWED');
   if(Number(request.headers.get('content-length')??0)>8_500_000)return reply(413,'LAB_REQUEST_INVALID');
   const raw=await request.text();if(raw.length>8_500_000)return reply(413,'LAB_REQUEST_INVALID');
   let body;try{body=JSON.parse(raw);}catch{return reply(400,'LAB_REQUEST_INVALID');}
   if(!body||Array.isArray(body)||Object.keys(body).some(k=>!['operation','run_id','attempt_id','delivery','context'].includes(k))||!actions.has(body.operation)||!runUuid(body.run_id)||!uuid(body.attempt_id)||body.delivery!==undefined&&body.delivery!=='coordinator'||body.context!==undefined&&(body.operation!=='put_canonical_context'||body.delivery!=='coordinator'))return reply(400,'LAB_REQUEST_INVALID');
   const privateDelivery=body.delivery==='coordinator';
   let coordinatorProof=null;
   if(privateDelivery){
    if(typeof verifyCoordinatorRequest!=='function')return reply(403,'LAB_COORDINATOR_AUTH_REQUIRED');
    coordinatorProof=await verifyCoordinatorRequest({request,rawBody:raw});
    if(!coordinatorProof?.nonce)return reply(403,'LAB_COORDINATOR_AUTH_REQUIRED');
   } else if(body.context!==undefined) return reply(403,'LAB_COORDINATOR_AUTH_REQUIRED');
   const proof=await boundary.verify({authorization:request.headers.get('authorization'),run_id:body.run_id});
   const operationScopes={put_canonical_context:['put_canonical_context','read_canonical_context'],read_canonical_context:['read_canonical_context'],read_bundle:['read_canonical_context','read_bundle']};
   const result=await boundary.transaction(proof,async identity=>{
    await assertAdmission?.(identity,body.operation,privateDelivery);
    return database.transaction(async tx=>{
    // SET LOCAL ROLE and the signed assertion are established by the
    // transaction adapter before this callback; no client GUC is identity.
    // No arbitrary SQL action; statements remain fixed allowlisted RPCs.
    const [role]=await tx.query(`SELECT current_user AS effective_role,session_user AS login,
      l.rolsuper AS login_super,l.rolbypassrls AS login_bypass,l.rolcreatedb AS login_createdb,
      l.rolcanlogin AS login_canlogin,l.rolcreaterole AS login_createrole,l.rolreplication AS login_replication,l.rolinherit AS login_inherit,
      e.rolsuper AS executor_super,e.rolbypassrls AS executor_bypass,e.rolcreatedb AS executor_createdb,
      e.rolcanlogin AS executor_canlogin,e.rolcreaterole AS executor_createrole,e.rolreplication AS executor_replication,
      pg_has_role(session_user,'multiplan_recovery_isolated_owner','SET') AS can_set_owner,
      pg_has_role(session_user,'multiplan_recovery_isolated_executor','SET') AS can_set_broad_executor,
      pg_has_role(session_user,'multiplan_recovery_checkpoint_executor','SET') AS can_set_checkpoint_executor,
      pg_has_role(current_user,'multiplan_recovery_isolated_owner','SET') AS executor_can_set_owner,
      pg_has_role(current_user,'multiplan_recovery_isolated_executor','SET') AS executor_can_set_broad_executor,
      pg_has_role(current_user,'multiplan_recovery_checkpoint_executor','SET') AS executor_can_set_checkpoint_executor,
      has_function_privilege(current_user,'multiplan_recovery_isolated.put_canonical_context(uuid,uuid,text,text,text)','EXECUTE') AS can_put,
      has_function_privilege(current_user,'multiplan_recovery_isolated.read_canonical_context(uuid,uuid)','EXECUTE') AS can_read_context,
      has_function_privilege(current_user,'multiplan_recovery_isolated.read_bundle(uuid,uuid)','EXECUTE') AS can_read_bundle,
      has_function_privilege(current_user,'multiplan_recovery_isolated.create_stage_attempt(uuid,uuid,jsonb,jsonb,jsonb)','EXECUTE') AS can_create_stage,
      has_function_privilege(current_user,'multiplan_recovery_isolated.acquire(uuid,uuid,bigint,jsonb,jsonb,integer)','EXECUTE') AS can_acquire,
      has_function_privilege(current_user,'multiplan_recovery_isolated.append_stage_state(uuid,uuid,bigint,bigint,text,text)','EXECUTE') AS can_append_stage,
      has_function_privilege(current_user,'multiplan_recovery_isolated.read_state(uuid)','EXECUTE') AS can_read_state,
      has_table_privilege(current_user,'multiplan_recovery_isolated.attempts','SELECT') AS table_read,
      has_table_privilege(current_user,'multiplan_recovery_isolated.attempts','INSERT') AS table_insert,
      has_table_privilege(current_user,'multiplan_recovery_isolated.checkpoints','UPDATE') AS checkpoint_update,
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='multiplan_recovery_isolated' AND c.relkind IN ('r','p')
        AND (has_table_privilege(current_user,c.oid,'SELECT') OR has_table_privilege(current_user,c.oid,'INSERT')
          OR has_table_privilege(current_user,c.oid,'UPDATE') OR has_table_privilege(current_user,c.oid,'DELETE')))::integer AS direct_table_privilege_count,
      (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='multiplan_recovery_isolated' AND has_function_privilege(current_user,p.oid,'EXECUTE'))::integer AS callable_isolated_function_count,
      current_setting('multiplan.r5.identity_assertion',true) IS NOT NULL AS identity_assertion_present
      FROM pg_roles l JOIN pg_roles e ON e.rolname=current_user WHERE l.rolname=session_user`,[]);
    if(role?.effective_role!==EXECUTOR||role.login!==expectedLoginRole||['postgres','service_role','multiplan_recovery_isolated_owner','multiplan_recovery_isolated_executor'].includes(role.login)||
      ['login_super','login_bypass','login_createdb','login_createrole','login_replication','login_inherit','executor_super','executor_bypass','executor_createdb','executor_createrole','executor_replication','executor_canlogin','can_set_owner','can_set_broad_executor','can_set_checkpoint_executor','executor_can_set_owner','executor_can_set_broad_executor','executor_can_set_checkpoint_executor','can_create_stage','can_acquire','can_append_stage','can_read_state','table_read','table_insert','checkpoint_update'].some(k=>role[k]!==false)||role.login_canlogin!==true||role.direct_table_privilege_count!==0||role.callable_isolated_function_count!==3||role.identity_assertion_present!==true||
      ['can_put','can_read_context','can_read_bundle'].some(k=>role[k]!==true))fail('LAB_RESTRICTED_ROLE_REQUIRED');
    const transport=async sql=>{
     if(!isAllowedLabOperationQuery(sql))fail('LAB_OPERATION_NOT_ALLOWED');
     const rows=await tx.query(sql,[]);if(!Array.isArray(rows)||rows.length!==1||!Object.hasOwn(rows[0],'lab_result'))fail('LAB_DATABASE_RESPONSE_INVALID');return rows[0].lab_result;
    };
    const scope={transport,runId:identity.run_id,attemptId:body.attempt_id,labOnly:true};
    let c,bundle;
    if(body.operation==='put_canonical_context'){
     // No curricular sources or owner declarations are accepted from browser.
     // Resolver supplies the ORIGINAL authorized server context, never rebuilds
     // it from checkpoint copies. Missing original context is a hard error.
     if(privateDelivery){
      c=validateContext(body.context,identity,versions,codeVersion);
     }else{
      if(typeof loadOriginalSources!=='function')fail('ORIGINAL_SOURCES_UNAVAILABLE');
      const sources=await loadOriginalSources(Object.freeze({...identity,attempt_id:body.attempt_id}));if(!sources)fail('ORIGINAL_SOURCES_UNAVAILABLE');
      c=validateContext({context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner:identity.owner,run_id:identity.run_id}),owner:identity.owner,run_id:identity.run_id,versions,code_version:codeVersion,sources,sources_hash:hash(sources),source_bindings:sourceBinding(sources)},identity,versions,codeVersion);
     }
     await createLabPostgresCanonicalContext(scope).exclusive(async io=>{await io.write(c);const saved=await io.read();if(saved?.digest!==hash(c))fail('CANONICAL_CONTEXT_CORRUPT');});
    }else if(body.operation==='read_canonical_context'){
     const saved=await createLabPostgresCanonicalContext(scope).exclusive(io=>io.read());if(!saved)fail('CANONICAL_CONTEXT_NOT_PERSISTED');c=validateContext(saved.data,identity,versions,codeVersion);
    }else{
     const savedContext=await createLabPostgresCanonicalContext(scope).exclusive(io=>io.read());
     if(!savedContext)fail('RECOVERY_ATTEMPT_NOT_FOUND');
     try{
      bundle=await readLabPostgresRecoveryBundle(scope);
     }catch(bundleError){
      if(bundleError?.code==='42501'&&bundleError?.message==='RECOVERY_FORBIDDEN')fail('RECOVERY_ATTEMPT_NOT_FOUND');
      throw bundleError;
     }
     c=validateContext(bundle.context.data,identity,versions,codeVersion);
    }
    const unresolved=bundle?Object.values(bundle.checkpoint.data.provider_operations??{}).filter(o=>!['COMPLETED','FAILED'].includes(o.state)).map(o=>({request_id:o.request_id,state:o.state})):[];
    const incomplete=bundle?['WORKED','METHODOLOGY','FUNCTIONAL'].some(f=>bundle.checkpoint.data.review_state?.data?.families?.[f]?.status!=='COMPLETED')||Object.values(bundle.checkpoint.data.stages).some(r=>r.operation!=='COMPLETED'):false;
    // Full private artifacts stay server-side. This diagnostic endpoint never
    // grants generation, dispatch, publication or pedagogical approval.
    return {operation:body.operation,owner_id:identity.owner,run_id:identity.run_id,attempt_id:body.attempt_id,context_hash:hash(c),sources_hash:c.sources_hash,...(bundle?{revision:bundle.revision,unresolved,review_incomplete:incomplete}:{}),recovery_authorized:false,generation_authorized:false,publication_authorized:false,...(privateDelivery&&bundle?{private_bundle:bundle.source_bundle}:{}),...(privateDelivery&&body.operation==='read_canonical_context'?{private_context:c}:{})};
   },identity,body.attempt_id,operationScopes[body.operation],coordinatorProof?.nonce); }); // The same nonce is durably consumed by PostgreSQL, preventing replay of this signed private read.
   if(privateDelivery)return reply(200,'LAB_PRIVATE_BUNDLE',result);
   return reply(200,result.unresolved?.length||result.review_incomplete?'LAB_EVIDENCE_BLOCKED':'LAB_EVIDENCE_VERIFIED',result);
  }catch(e){
   const codes={LAB_CANONICAL_WORKER_DISABLED:404,RECOVERY_AUTH_REQUIRED:401,RECOVERY_ACCESS_DENIED:403,RECOVERY_OWNED_RUN_NOT_FOUND:404,RECOVERY_FORBIDDEN:403,CANONICAL_CONTEXT_NOT_PERSISTED:404,RECOVERY_ATTEMPT_NOT_FOUND:404,RECOVERY_CHECKPOINT_NOT_PERSISTED:409,CANONICAL_CONTEXT_CORRUPT:409,CANONICAL_CONTEXT_IMMUTABLE:409,CANONICAL_CONTEXT_BINDING_MISMATCH:409,RECOVERY_VERSION_OR_BINDING_MISMATCH:409,CHECKPOINT_DIGEST_MISMATCH:409,PROVIDER_RESERVATION_CONFLICT:409,LAB_RESTRICTED_ROLE_REQUIRED:503,LAB_CONFIGURATION_REQUIRED:503,ORIGINAL_SOURCES_UNAVAILABLE:409};
   const pgSqlState=e?.code==='P0001'||e?.code==='42501';
   const code=pgSqlState&&typeof e?.message==='string'&&Object.hasOwn(codes,e.message)?e.message:e?.code==='42501'?'RECOVERY_FORBIDDEN':(e?.code??e?.message);
   try{onSafeFailure(typeof code==='string'&&/^[A-Z0-9_]{1,96}$/.test(code)?code:'UNCLASSIFIED');}catch{}
   return Object.hasOwn(codes,code)?reply(codes[code],code):reply(503,'LAB_OPERATION_UNCONFIRMED');
  }
 };
}
