// Diagnostic state only. No request/response payloads or arbitrary exception text.
const names=new Set(['Error','TypeError','SyntaxError','AbortError','TimeoutError','ConnectTimeoutError','SocketError','AggregateError','HeadersTimeoutError','BodyTimeoutError']);
const codes=new Set(['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','EPIPE','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET','UND_ERR_ABORTED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID','ERR_SSL_WRONG_VERSION_NUMBER','ABORT_ERR']);
const pick=(set,value)=>value==null?null:set.has(value)?value:'REDACTED';
const id=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value:null;
const status=value=>Number.isInteger(value)&&value>=100&&value<=599?value:null;
export function createTransportTrace({task,request_id,attempt,correlation_id,composition_id,revision}={}){
 let phase='INITIAL_REQUEST',step='FETCH',part=null,poll=null,started=null,http=null,durable=null,provider=null;
 const emit=(event,error)=>{
  try{
   const cause=error?.cause;
   console.error('[BLUEPRINT_TRANSPORT_TRACE]',JSON.stringify({
    event,phase,step,evidence_part:part,correlation_id:id(correlation_id),composition_id:id(composition_id),
    revision:[1,2].includes(revision)?revision:null,task:pick(new Set(['GENERATE','REPAIR','REVIEW']),task),
    request_id:id(request_id),attempt:Number.isInteger(attempt)?attempt:null,poll_index:poll,
    timestamp:new Date().toISOString(),duration_ms:started===null?null:Math.max(0,Date.now()-started),
    http_status:http,durable_http_status:durable,provider_status:provider,
    error_name:pick(names,error?.name),cause_name:pick(names,cause?.name),cause_code:pick(codes,cause?.code),
    cause_errno:Number.isInteger(cause?.errno)?cause.errno:pick(codes,cause?.errno)
   }));
  }catch{/* A failed logger must never change provider behavior. */}
 };
 const safe=fn=>(...args)=>{try{fn(...args)}catch{/* diagnostics only */}};
 return {
  start:safe((evidencePart=null,pollIndex=null)=>{
   phase=evidencePart===null?'INITIAL_REQUEST':'EVIDENCE_READ';
   part=['result','received','parsed'].includes(evidencePart)?evidencePart:null;
   poll=Number.isInteger(pollIndex)?pollIndex:null;step='FETCH';http=null;started=Date.now();emit('START');
  }),
  response:safe(response=>{http=status(response?.status);emit('HTTP_RESPONSE');}),
  step:safe(value=>{step=['FETCH','RESPONSE_JSON','POSTPROCESS','WAIT'].includes(value)?value:'POSTPROCESS';}),
  final:safe((value,isDurable=false)=>{
   durable=isDurable?status(value?.http_status):null;
   provider=status(isDurable?value?.body?.provider_status:value?.provider_status);
   step='POSTPROCESS';emit('FINAL_RESULT');
  }),
  error:safe(error=>emit('ERROR',error))
 };
}
