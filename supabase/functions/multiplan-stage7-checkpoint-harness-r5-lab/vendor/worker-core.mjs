// Isolated LAB handler core. No entrypoint/deploy/config changes or AI imports.
import {createIsolatedOwnershipBoundary} from './ownership-boundary.mjs';
import {canonical,hash,assertContract,constraintsHash,snapshotHash,sourceBinding} from './contracts.mjs';
import {createLabPostgresCanonicalContext,readLabPostgresRecoveryBundle} from './canonical-store.mjs';
const LAB='uttzuegoegquowakyfoh';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const fail=code=>{throw Error(code);};
const reply=(status,code,extra={})=>Response.json({code,...extra},{status,headers:{'cache-control':'no-store'}});
const actions=new Set(['put_canonical_context','read_canonical_context','read_bundle']);
const sqlUuid=String.raw`[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}`;
const sqlEncodedText=String.raw`convert_from\(decode\('[0-9a-f]*','hex'\),'UTF8'\)`;
const allowedLabOperationSql=new RegExp(String.raw`^SELECT json_build_object\('lab_result',multiplan_recovery_isolated\.(?:(?:read_canonical_context|read_bundle)\('${sqlUuid}','${sqlUuid}'\)|put_canonical_context\('${sqlUuid}','${sqlUuid}',${sqlEncodedText},${sqlEncodedText},${sqlEncodedText}\))\);$`);
export function isAllowedLabOperationQuery(sql){return typeof sql==='string'&&allowedLabOperationSql.test(sql);}
function validateContext(c,identity,versions,codeVersion){
 if(!c||c.context_version!=='CANONICAL_RECOVERY_CONTEXT_V1'||c.owner!==identity.owner||c.run_id!==identity.run_id||c.context_id!==hash({owner:identity.owner,run_id:identity.run_id})||canonical(c.versions)!==canonical(versions)||c.code_version!==codeVersion)fail('CANONICAL_CONTEXT_BINDING_MISMATCH');
 if(!c.sources||Object.keys(c.sources).sort().join(',')!=='constraints,curriculum,methodology')fail('CANONICAL_CONTEXT_CORRUPT');
 for(const [schema,key]of [['TeacherConstraintsV1','constraints'],['CurriculumSnapshotV1','curriculum'],['MethodologyDecisionV1','methodology']])assertContract(schema,c.sources[key]);
 if(c.sources_hash!==hash(c.sources)||c.sources.constraints.constraints_hash!==constraintsHash(c.sources.constraints)||c.sources.curriculum.snapshot_hash!==snapshotHash(c.sources.curriculum)||hash(c.source_bindings)!==hash(sourceBinding(c.sources)))fail('CANONICAL_CONTEXT_CORRUPT');
 return c;
}
export function createAuthenticatedCanonicalLabWorker({enabled=false,target,publishableKey,fetchImpl,database,loadOriginalSources,versions,codeVersion,expectedLoginRole}={}){
 // These are SERVER dependencies, never request/body fields. No privileged URL
 // or token is accepted through HTTP. The DB driver must resolve after COMMIT.
 let boundary;
 return async request=>{
  if(enabled!==true)return reply(404,'LAB_CANONICAL_WORKER_DISABLED');
  try{
   if(target?.project_ref!==LAB||database?.project_ref!==LAB||versions?.canonical_store!=='POSTGRES_CANONICAL_V1'||!/^[a-f0-9]{64}$/.test(codeVersion??'')||!expectedLoginRole||typeof database?.transaction!=='function')fail('LAB_CONFIGURATION_REQUIRED');
   boundary??=createIsolatedOwnershipBoundary({target,publishableKey,fetchImpl,executorRole:'multiplan_recovery_isolated_executor'});
   if(request.method!=='POST')return reply(405,'LAB_METHOD_NOT_ALLOWED');
   if(Number(request.headers.get('content-length')??0)>4096)return reply(413,'LAB_REQUEST_INVALID');
   const raw=await request.text();if(raw.length>4096)return reply(413,'LAB_REQUEST_INVALID');
   let body;try{body=JSON.parse(raw);}catch{return reply(400,'LAB_REQUEST_INVALID');}
   if(!body||Array.isArray(body)||Object.keys(body).some(k=>!['operation','run_id','attempt_id'].includes(k))||!actions.has(body.operation)||!uuid(body.run_id)||!uuid(body.attempt_id))return reply(400,'LAB_REQUEST_INVALID');
   const proof=await boundary.verify({authorization:request.headers.get('authorization'),run_id:body.run_id});
   const result=await boundary.transaction(proof,identity=>database.transaction(async tx=>{
    // No arbitrary SQL action; all statements are server constants or emitted by
    // existing, UUID-validating/hex-encoding canonical adapters.
    await tx.query('SET LOCAL ROLE multiplan_recovery_isolated_executor',[]);
    const [role]=await tx.query("SELECT current_user AS role,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,pg_has_role(session_user,'multiplan_recovery_isolated_owner','SET') AS can_set_owner FROM pg_roles WHERE rolname=session_user",[]);
    if(role?.role!=='multiplan_recovery_isolated_executor'||role.login!==expectedLoginRole||['postgres','service_role','multiplan_recovery_isolated_owner'].includes(role.login)||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','can_set_owner'].some(k=>role[k]!==false))fail('LAB_RESTRICTED_ROLE_REQUIRED');
    // Do not translate the HTTP identity into caller-controlled JWT GUCs.
    // The database adapter signs a transaction-bound R5 assertion after the
    // Auth/RLS ownership boundary has verified this identity.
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
     if(typeof loadOriginalSources!=='function')fail('ORIGINAL_SOURCES_UNAVAILABLE');
     const sources=await loadOriginalSources(Object.freeze({...identity,attempt_id:body.attempt_id}));if(!sources)fail('ORIGINAL_SOURCES_UNAVAILABLE');
     c=validateContext({context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner:identity.owner,run_id:identity.run_id}),owner:identity.owner,run_id:identity.run_id,versions,code_version:codeVersion,sources,sources_hash:hash(sources),source_bindings:sourceBinding(sources)},identity,versions,codeVersion);
     await createLabPostgresCanonicalContext(scope).exclusive(async io=>{await io.write(c);const saved=await io.read();if(saved?.digest!==hash(c))fail('CANONICAL_CONTEXT_CORRUPT');});
    }else if(body.operation==='read_canonical_context'){
     const saved=await createLabPostgresCanonicalContext(scope).exclusive(io=>io.read());if(!saved)fail('CANONICAL_CONTEXT_NOT_PERSISTED');c=validateContext(saved.data,identity,versions,codeVersion);
    }else{
     bundle=await readLabPostgresRecoveryBundle(scope);c=validateContext(bundle.context.data,identity,versions,codeVersion);
    }
    const unresolved=bundle?Object.values(bundle.checkpoint.data.provider_operations??{}).filter(o=>!['COMPLETED','FAILED'].includes(o.state)).map(o=>({request_id:o.request_id,state:o.state})):[];
    const incomplete=bundle?['WORKED','METHODOLOGY','FUNCTIONAL'].some(f=>bundle.checkpoint.data.review_state?.data?.families?.[f]?.status!=='COMPLETED')||Object.values(bundle.checkpoint.data.stages).some(r=>r.operation!=='COMPLETED'):false;
    // Full private artifacts stay server-side. This diagnostic endpoint never
    // grants generation, dispatch, publication or pedagogical approval.
    return {operation:body.operation,run_id:identity.run_id,attempt_id:body.attempt_id,context_hash:hash(c),sources_hash:c.sources_hash,...(bundle?{revision:bundle.revision,unresolved,review_incomplete:incomplete}:{}),recovery_authorized:false,generation_authorized:false,publication_authorized:false};
   },identity)); // HTTP success only after the concrete driver acknowledges COMMIT.
   return reply(200,result.unresolved?.length||result.review_incomplete?'LAB_EVIDENCE_BLOCKED':'LAB_EVIDENCE_VERIFIED',result);
  }catch(e){
   const code=e?.code??e?.message;
   const codes={RECOVERY_AUTH_REQUIRED:401,RECOVERY_ACCESS_DENIED:403,RECOVERY_OWNED_RUN_NOT_FOUND:404,RECOVERY_FORBIDDEN:403,CANONICAL_CONTEXT_NOT_PERSISTED:404,RECOVERY_CHECKPOINT_NOT_PERSISTED:409,CANONICAL_CONTEXT_CORRUPT:409,CANONICAL_CONTEXT_IMMUTABLE:409,CANONICAL_CONTEXT_BINDING_MISMATCH:409,RECOVERY_VERSION_OR_BINDING_MISMATCH:409,CHECKPOINT_DIGEST_MISMATCH:409,PROVIDER_RESERVATION_CONFLICT:409,LAB_RESTRICTED_ROLE_REQUIRED:503,LAB_CONFIGURATION_REQUIRED:503,ORIGINAL_SOURCES_UNAVAILABLE:409};
   return Object.hasOwn(codes,code)?reply(codes[code],code):reply(503,'LAB_OPERATION_UNCONFIRMED');
  }
 };
}
