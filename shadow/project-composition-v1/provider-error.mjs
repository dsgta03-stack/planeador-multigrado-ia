// Only structured, bounded metadata may cross the provider/runtime boundary.
const codes=new Set(['PROVIDER_ERROR','PROVIDER_INVALID_JSON','PROVIDER_KEY_UNAVAILABLE','SHADOW_PROVIDER_ERROR','SHADOW_EXECUTION_FAILED','SHADOW_SECRET_KEY_REQUIRED','METHOD_NOT_ALLOWED','PAYLOAD_TOO_LARGE','INVALID_SHADOW_OPERATION','INVALID_INPUT','INVALID_PROMPT']);
export const safeCompositionProviderCode=value=>codes.has(value)?value:'PROJECT_COMPOSITION_PROVIDER_ERROR';
export function compositionErrorMetadata(value){
 const out={};
 for(const key of ['provider_status','http_status','durable_http_status'])if(Number.isInteger(value?.[key])&&value[key]>=100&&value[key]<=599)out[key]=value[key];
 if(typeof value?.request_id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.request_id))out.request_id=value.request_id;
 if(['INITIAL_REQUEST','EVIDENCE_READ','LOCAL_VALIDATION'].includes(value?.phase))out.phase=value.phase;
 if(['DURABLE_PROVIDER','HTTP_UPSTREAM','TRANSPORT','POLLING','PARSING','PROTOCOL','LOCAL_VALIDATION'].includes(value?.error_kind))out.error_kind=value.error_kind;
 if(codes.has(value?.original_code))out.original_code=value.original_code;
 const networkCodes=new Set(['UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID']);
 const causeCode=value?.cause_code??value?.cause?.code??value?.code;
 if(networkCodes.has(causeCode))out.cause_code=causeCode;
 if(['TypeError','SyntaxError','AbortError','TimeoutError'].includes(value?.error_name??value?.name))out.error_name=value.error_name??value.name;
 return out;
}
