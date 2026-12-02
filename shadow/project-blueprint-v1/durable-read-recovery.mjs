// Read-only recovery after durable acceptance. Each recovery consumes an
// existing polling slot, never a new logical provider operation.
const transientCodes=new Set(['ECONNRESET','ETIMEDOUT','EAI_AGAIN','EPIPE','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET']);
export function isTransientDurableReadError(error){
 return error?.name!=='SyntaxError'&&(error?.name==='TimeoutError'||transientCodes.has(error?.cause?.code??error?.code));
}
export function createDurableReadRecovery({maxPolls,intervalMs,timeoutMs,now=Date.now}){
 const deadline=now()+maxPolls*(intervalMs+timeoutMs);
 let recovered=0;
 return (error,pollIndex)=>{
  const transient=isTransientDurableReadError(error);
  if(!transient||recovered>=2||pollIndex+1>=maxPolls||now()+intervalMs+timeoutMs>deadline)return false;
  recovered++;
  return true;
 };
}
