// Private server scope, never an HTTP action. Reuses v18's driver/BEGIN/Auth claims.
import {createLabPostgresReviewCheckpoint} from '../shadow/pipeline-v1/lab-postgres-review-checkpoint.mjs';
import {createExperimentalPrivateResumer} from '../shadow/pipeline-v1/experimental-private-resume.mjs';
import {createIsolatedOwnershipBoundary} from './stage7-validation-contract.mjs';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const profiles=Object.freeze({
 legacy:Object.freeze({schema:'multiplan_recovery',owner:'multiplan_recovery_owner',executor:'multiplan_recovery_executor',login:'multiplan_stage7_lab_login',method:'asWorker'}),
 isolatedR4:Object.freeze({schema:'multiplan_recovery_isolated',owner:'multiplan_recovery_isolated_owner',executor:'multiplan_recovery_isolated_executor',login:'multiplan_stage7_isolated_login',method:'asIsolatedWorker'})
});
const rpcNames=new Set(['create_attempt','create_stage_attempt','acquire','renew','append_state','append_stage_state','read_state','release','read_bundle']);
function coordinatorStatements(sql,schema){
 if(typeof sql!=='string'||sql.length>17000000||sql.includes('--')||sql.includes('/*')||sql.includes('*/'))return null;
 const statements=sql.trim().replace(/;\s*$/,'').split(';');if(!statements.length||statements.some(x=>!x.trim()))return false;
 const rewritten=[];
 const valid=statements.every(raw=>{
  const s=raw.trim();if(!s.startsWith('SELECT '))return false;
  const sourceSchema='multiplan_recovery';
  const envelope=`SELECT json_build_object('lab_result',${sourceSchema}.`;
  let body;
  if(s.startsWith(envelope)){
   const match=new RegExp(`^SELECT json_build_object\\('lab_result',${sourceSchema}\\.([a-z_]+)\\(`).exec(s);if(!match||!rpcNames.has(match[1])||!s.endsWith('))'))return false;
   body=s.slice(match[0].length,-2);
  }else{
   const match=new RegExp(`^SELECT ${sourceSchema}\\.([a-z_]+)\\(`).exec(s);if(!match||!['create_attempt','create_stage_attempt','acquire','append_state','append_stage_state'].includes(match[1])||!s.endsWith(')'))return false;
   body=s.slice(match[0].length,-1);
  }
  // Coordinator arguments are constants, numbers, UUIDs or UTF-8 hex wrappers.
  // Disallow statement separators and SQL comments inside any argument.
  if(/[;\x00]/.test(body)||! /^[a-z0-9_,'():\s-]*$/i.test(body)||/\b(?:select|insert|update|delete|drop|alter|grant|revoke|copy|set|do|execute)\b/i.test(body))return false;
  let depth=0,quote=false;
  for(let i=0;i<body.length;i++){const c=body[i];if(c==="'"){if(quote&&body[i+1]==="'"){i++;continue;}quote=!quote;continue;}if(quote)continue;if(c==='(')depth++;else if(c===')'){depth--;if(depth<0)return false;}}
  if(quote||depth!==0)return false;
   rewritten.push(s.replace(/\bmultiplan_recovery\./g,`${schema}.`));return true;
 });
 return valid?rewritten:null;
}
export function createLabReservedResultReader({token,identity,fetchImpl=fetch}={}){
 // Server-only input comes from a reservation already verified against the
 // private bundle. The shared upstream credential alone never proves ownership.
 return async reservation=>{
  if(!token||!identity||!uuid(reservation?.owner)||!uuid(reservation.run_id)||!uuid(reservation.attempt_id)||reservation.project_ref!=='uttzuegoegquowakyfoh'||typeof reservation.request_id!=='string'||!(uuid(reservation.request_id)||/^sessiongraph-[a-z0-9-]{1,180}$/i.test(reservation.request_id)))return null;
  const response=await fetchImpl('https://uttzuegoegquowakyfoh.supabase.co/functions/v1/plan-project-blueprint-v1-shadow',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,'x-shadow-identity':identity},body:JSON.stringify({task:'EVIDENCE_READ',request_id:reservation.request_id,part:'result'}),signal:AbortSignal.timeout(20000)});
  if(!response.ok||response.status===202)return null;
  const result=await response.json();
  if(result?.http_status!==200||result.body?.code==='SHADOW_EXECUTION_FAILED'||result.body?.output?.input_hash!==reservation.input_hash)return null;
  return {...reservation,committed:true,result}; // Durable result endpoint, not an initial response.
 };
}
export function createAuthenticatedPrivateLabResumer({enabled=false,v18,env,fetchImpl=fetch,versions,executionOptions,drivers,protocol,readEvidence,profile='legacy'}={}){
 if(enabled!==true)return createExperimentalPrivateResumer();
 const selected=profiles[profile];if(!selected)throw Error('PRIVATE_WORKER_PROFILE_INVALID');
 const ref='uttzuegoegquowakyfoh',keys=JSON.parse(env.get('SUPABASE_PUBLISHABLE_KEYS')??'{}');
 const ownershipBoundary=createIsolatedOwnershipBoundary({target:{project_ref:ref,url:`https://${ref}.supabase.co`,database_host:`db.${ref}.supabase.co`,sslmode:'verify-full',authorized_isolated:true},publishableKey:keys.default,executorRole:selected.executor,fetchImpl:async(url,options)=>{
  if(new URL(url).pathname==='/auth/v1/user'){const actor=await v18.verifyTeacher(new Request(url,{headers:options.headers}));return actor?Response.json({id:actor}):Response.json({},{status:401});}
  return fetchImpl(url,options); // Same JWT owned run lookup through RLS.
 }});
 const reader=readEvidence??createLabReservedResultReader({token:env.get('MULTIPLAN_STAGE7_EVIDENCE_TOKEN'),identity:env.get('MULTIPLAN_STAGE7_EVIDENCE_IDENTITY'),fetchImpl});
 return createExperimentalPrivateResumer({enabled:true,ownershipBoundary,versions,executionOptions,openPrivateScope:createV18PrivateScopeFactory({v18,drivers,protocol,readEvidence:reader,profile})});
}
export function createV18PrivateScopeFactory({v18,drivers,protocol,readEvidence,expectedLoginRole,leaseSeconds=60,profile='legacy'}={}){
 const selected=profiles[profile];if(!selected)throw Error('PRIVATE_WORKER_PROFILE_INVALID');expectedLoginRole??=selected.login;
 return async identity=>{
  if(!uuid(identity?.owner)||!uuid(identity?.run_id)||!uuid(identity?.attempt_id)||identity.project_ref!=='uttzuegoegquowakyfoh'||identity.role!==selected.executor||typeof v18?.[selected.method]!=='function')throw Error('PRIVATE_VERIFIED_SCOPE_REQUIRED');
  // identity is the existing ownershipBoundary's verified, private server proof.
  // The caller must never expose this factory or accept its arguments over HTTP.
  const transport=async sql=>{
   const statements=coordinatorStatements(sql,selected.schema);
   if(!statements)throw Error('PRIVATE_SQL_NOT_ALLOWED');
   return v18[selected.method](identity.owner,async tx=>{
    const roles=await tx.unsafe(`SELECT current_user AS role,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,pg_has_role(session_user,'${selected.owner}','SET') AS can_set_owner FROM pg_roles WHERE rolname=session_user`);
    const role=roles[0];if(role?.role!==selected.executor||role.login!==expectedLoginRole||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','can_set_owner'].some(k=>role[k]!==false))throw Error('PRIVATE_RESTRICTED_ROLE_REQUIRED');
    let rows;
    for(const statement of statements){const query=tx.unsafe(statement);rows=await (typeof query.simple==='function'?query.simple():query);}
    const envelope=rows.length===1?(Object.hasOwn(rows[0],'lab_result')?rows[0]:rows[0].json_build_object):null;
    if(!envelope||!Object.hasOwn(envelope,'lab_result'))throw Error('PRIVATE_SQL_RESPONSE_INVALID');
    return envelope.lab_result; // postgres decodes the unaliased json_build_object column.
   }); // Resolves only after client.begin COMMIT. SQL exceptions retain fencing failures.
  };
  const store=createLabPostgresReviewCheckpoint({transport,runId:identity.run_id,attemptId:identity.attempt_id,labOnly:true,resume:true,stageMode:true,leaseSeconds});
  return {transport,store,drivers,protocol,readDurableResult:async op=>{
   if(typeof readEvidence!=='function')return null;
   const receipt=await readEvidence(Object.freeze({...identity,...op}));
   if(!receipt)return null;
   if(receipt.owner!==identity.owner||receipt.run_id!==identity.run_id||receipt.attempt_id!==identity.attempt_id)throw Error('PRIVATE_RECEIPT_OWNER_MISMATCH');
   return receipt; // Remaining ID/version/hash/content checks belong to the existing coordinator.
  }};
 };
}
