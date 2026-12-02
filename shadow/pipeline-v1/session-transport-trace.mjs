// Transport diagnostics only. Never serialize payloads or arbitrary error text.
const names=new Set(['Error','TypeError','SyntaxError','AbortError','TimeoutError','ConnectTimeoutError','SocketError','AggregateError','HeadersTimeoutError','BodyTimeoutError']);
const codes=new Set(['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','EPIPE','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET','UND_ERR_ABORTED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID','ABORT_ERR']);
const pick=(allowed,value)=>value==null?null:allowed.has(value)?value:'REDACTED';
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value:null;
const requestId=value=>typeof value==='string'&&/^sessiongraph-(generate|repair|review)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value:null;
const status=value=>Number.isInteger(value)&&value>=100&&value<=599?value:null;
export function createSessionTransportTrace({task,request_id,attempt,logical_call,blueprint_id}={}){
 let phase='INITIAL_REQUEST',step='FETCH',poll=null,started=null,http=null,durable=null,provider=null;
 const emit=(event,error)=>{
  try{
   console.error('[SESSION_TRANSPORT_TRACE]',JSON.stringify({
    event,phase,step,evidence_part:phase==='EVIDENCE_READ'?'result':null,
    correlation_id:uuid(blueprint_id),blueprint_id:uuid(blueprint_id),
    task:pick(new Set(['GENERATE','REPAIR','REVIEW']),task),request_id:requestId(request_id),
    attempt:Number.isInteger(attempt)?attempt:null,logical_call:Number.isInteger(logical_call)?logical_call:null,
    poll_index:poll,timestamp:new Date().toISOString(),duration_ms:started===null?null:Math.max(0,Date.now()-started),
    http_status:http,durable_http_status:durable,provider_status:provider,
    error_name:pick(names,error?.name),cause_name:pick(names,error?.cause?.name),cause_code:pick(codes,error?.cause?.code),
    cause_errno:Number.isInteger(error?.cause?.errno)?error.cause.errno:pick(codes,error?.cause?.errno)
   }));
  }catch{/* A failed diagnostic must not affect provider outcomes. */}
 };
 const safe=fn=>(...args)=>{try{fn(...args)}catch{/* diagnostics only */}};
 return {
  start:safe((pollIndex=null)=>{phase=pollIndex===null?'INITIAL_REQUEST':'EVIDENCE_READ';poll=Number.isInteger(pollIndex)?pollIndex:null;step='FETCH';http=null;started=Date.now();emit('START');}),
  response:safe(response=>{http=status(response?.status);emit('HTTP_RESPONSE');}),
  step:safe(value=>{step=['FETCH','RESPONSE_JSON','POSTPROCESS','WAIT'].includes(value)?value:'POSTPROCESS';}),
  final:safe((value,isDurable=false)=>{durable=isDurable?status(value?.http_status):null;provider=status(isDurable?value?.body?.provider_status:value?.provider_status);step='POSTPROCESS';emit('FINAL_RESULT');}),
  error:safe(error=>emit('ERROR',error))
 };
}
