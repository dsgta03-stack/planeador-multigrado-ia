export const R5_ATTEMPT_INITIALIZATION_PATH='/api/r5/attempt-initialization';
export const R5_ATTEMPT_INITIALIZATION_FLAG='MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const UUID_V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

const ERROR_STATUS=new Map([
  ['R5_INITIALIZATION_REQUEST_INVALID',400],
  ['R5_INITIALIZATION_ID_REQUIRED',400],
  ['R5_INITIALIZATION_AUTH_REQUIRED',401],
  ['RECOVERY_AUTH_REQUIRED',401],
  ['RECOVERY_ACCESS_DENIED',404],
  ['RECOVERY_OWNED_RUN_NOT_FOUND',404],
  ['RECOVERY_AUTH_LOOKUP_UNAVAILABLE',503],
  ['RECOVERY_AUTH_RESPONSE_INVALID',503],
  ['R5_INITIALIZATION_AUTH_SCOPE_REQUIRED',401],
  ['R5_INITIALIZATION_ACCESS_DENIED',404],
  ['R5_INITIALIZATION_RUN_NOT_FOUND',404],
  ['R5_INITIALIZATION_OWNER_PROOF_INVALID',404],
  ['R5_LOCAL_RLS_OWNERSHIP_DENIED',404],
  ['R5_INITIALIZATION_VERSION_CONFLICT',409],
  ['R5_INITIALIZATION_REQUEST_CONFLICT',409],
  ['R5_INITIALIZATION_INPUT_HASH_MISMATCH',409],
  ['R5_INITIALIZATION_INPUT_HASH_CONFLICT',409],
  ['R5_INITIALIZATION_REQUEST_HASH_INVALID',409],
  ['R5_INITIALIZATION_SOURCE_CONTENT_CHANGED',409],
  ['R5_INITIALIZATION_SOURCE_HASH_CONFLICT',409],
  ['R5_INITIALIZATION_SOURCE_CONTRACT',409],
  ['R5_INITIALIZATION_CONTEXT_BINDING_CONFLICT',409],
  ['R5_INITIALIZATION_CHECKPOINT_BINDING_CONFLICT',409],
  ['R5_INITIALIZATION_ATTEMPT_ID_CONFLICT',409],
  ['R5_INITIALIZATION_ATTEMPT_ALREADY_EXISTS',409],
  ['CANONICAL_CONTEXT_IMMUTABLE',409],
  ['R5_INITIALIZATION_RUN_RESPONSE_INVALID',503],
  ['R5_INITIALIZATION_INPUT_UNAVAILABLE',422],
  ['R5_INITIALIZATION_RUN_LOOKUP_UNAVAILABLE',503],
  ['R5_INITIALIZATION_SOURCE_BUILD_FAILED',503],
  ['R5_INITIALIZATION_CONFIGURATION_REQUIRED',503],
  ['R5_INITIALIZATION_WRITE_UNCONFIRMED',503],
  ['R5_PRIVATE_BUNDLE_TRANSPORT_FAILED',503],
  ['R5_PRIVATE_BUNDLE_HTTP_REJECTED',503],
  ['LAB_COORDINATOR_AUTH_REQUIRED',403],
  ['RECOVERY_FORBIDDEN',403],
  ['R5_PRIVATE_BUNDLE_CONTRACT_REJECTED',502],
  ['R5_PRIVATE_CHECKPOINT_TRANSPORT_FAILED',503],
  ['R5_PRIVATE_CHECKPOINT_REJECTED',503],
  ['R5_INITIALIZATION_DISABLED',404],
]);

function safeErrorCode(error){
  const candidate=typeof error?.code==='string'?error.code:typeof error?.message==='string'?error.message:'';
  return ERROR_STATUS.has(candidate)?candidate:'R5_INITIALIZATION_FAILED';
}

function receiptOnly(result){
  const fields=['status','run_id','attempt_id','request_id','graph_id','request_hash','sources_hash','context_sha256','checkpoint_sha256','revision','provider_operation_count','missing_teacher_fields'];
  return Object.fromEntries(fields.filter(key=>result?.[key]!==undefined).map(key=>[key,result[key]]));
}

/** Narrow HTTP adapter for the existing server-owned Stage 7 initializer. */
export function createR5AttemptInitializationRoute({env=process.env,readBody,bearer,json,initializer}={}){
  if(typeof readBody!=='function'||typeof bearer!=='function'||typeof json!=='function')throw Error('R5_HTTP_ROUTE_CONFIGURATION_REQUIRED');
  return async function r5AttemptInitializationRoute(req,res){
    if(env[R5_ATTEMPT_INITIALIZATION_FLAG]!=='1')return json(res,404,{code:'R5_INITIALIZATION_DISABLED'});
    if(req.method!=='POST')return json(res,405,{code:'METHOD_NOT_ALLOWED'},{allow:'POST'});
    let body;
    try{
      const raw=await readBody(req,4096);
      body=JSON.parse(raw||'{}');
    }catch(error){
      const tooLarge=error?.message==='PAYLOAD_TOO_LARGE';
      return json(res,tooLarge?413:400,{code:tooLarge?'PAYLOAD_TOO_LARGE':'R5_INITIALIZATION_REQUEST_INVALID'});
    }
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!=='request_id,run_id'||!UUID.test(body.run_id??'')||!UUID_V4.test(body.request_id??''))
      return json(res,400,{code:'R5_INITIALIZATION_REQUEST_INVALID'});
    const authorization=bearer(req);
    if(!authorization)return json(res,401,{code:'R5_INITIALIZATION_AUTH_REQUIRED'});
    if(typeof initializer!=='function')return json(res,503,{code:'R5_INITIALIZER_UNAVAILABLE'});
    try{
      const result=await initializer({authorization,run_id:body.run_id,request_id:body.request_id});
      const payload=receiptOnly(result);
      if(payload.status==='CREATED')return json(res,201,payload);
      if(payload.status==='EXISTING')return json(res,200,payload);
      if(payload.status==='NEEDS_TEACHER_INPUT')return json(res,422,payload);
      return json(res,503,{code:'R5_INITIALIZATION_RESULT_UNCONFIRMED'});
    }catch(error){
      const code=safeErrorCode(error);
      return json(res,ERROR_STATUS.get(code)??500,{code});
    }
  };
}
