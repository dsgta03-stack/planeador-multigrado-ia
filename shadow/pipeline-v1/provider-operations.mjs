// Opt-in context of the existing checkpoint. No HTTP activation or new store.
import {AsyncLocalStorage} from 'node:async_hooks';
import {hash} from '../project-blueprint-v1/contracts.mjs';
const scope=new AsyncLocalStorage();
const wrappedFetches=new WeakSet();
const copy=x=>structuredClone(x);
export const PROVIDER_OPERATION_VERSION='PROVIDER_OPERATION_V1';
export function withProviderOperations(context,fn){
 const budget=scope.getStore()?.budget;
 return scope.run(budget?{...context,budget}:context,fn);
}

export function withProviderExecutionBudget(limits,fn){
 if(scope.getStore()?.budget)return fn();
 const requireLimit=value=>Number.isSafeInteger(value)&&value>0;
 if(![limits.maxCalls,limits.maxElapsedMs,limits.maxReservedTokens].every(requireLimit)||
  (limits.maxCostMicros!==undefined&&![limits.maxCostMicros,limits.maxPricePerMillionMicros].every(requireLimit)))
  throw Error('PROVIDER_BUDGET_CONFIGURATION_INVALID');
 const budget={...limits,starts:Date.now(),sends:0,reservedTokens:0};
 return scope.run({...scope.getStore(),budget},fn);
}

function chargeNewSend(context,body,wire){
 const budget=context.budget;
 if(!budget||!['PROJECT_COMPOSITION','GENERATE','REVIEW','REPAIR'].includes(body.task))return;
 const durableSends=Object.values(context.state?.provider_operations??{}).filter(op=>op.state!=='RESERVED').length;
 // Conservative request envelope. The actual token counter is reported by the provider, not guessed.
 const outputAllowance=body.output_diagnostic===true?65536:22000;
 const reserved=budget.reservedTokens+Buffer.byteLength(wire,'utf8')+outputAllowance;
 const reason=Date.now()-budget.starts>=budget.maxElapsedMs?'TIME':
  Math.max(budget.sends,durableSends)>=budget.maxCalls?'CALLS':
  reserved>budget.maxReservedTokens?'TOKEN_RESERVATION':
  budget.maxCostMicros!==undefined&&Math.ceil(reserved*budget.maxPricePerMillionMicros/1_000_000)>budget.maxCostMicros?'COST_RESERVATION':null;
 if(reason)throw Object.assign(Error('PROVIDER_BUDGET_EXHAUSTED'),{code:'PROVIDER_BUDGET_EXHAUSTED',reason});
 budget.reservedTokens=reserved;
 budget.sends++;
}
export async function reserveProviderOperation(id,body,family,version,{definitiveRetry=false}={}){
 const c=scope.getStore();if(!c?.state)return id;
 if(!id)throw Error('DURABLE_PROVIDER_REQUEST_ID_REQUIRED');
 // Bind exactly the JSON representation sent on the wire (undefined omitted).
 const {request_id:ignored,...request}=JSON.parse(JSON.stringify(body));
 const request_hash=hash({family,version,request});
 const entries=c.state.provider_operations??={};
 const existing=Object.values(entries).findLast(r=>r.request_hash===request_hash);
 const authorized=existing&&c.manualRetryOf?.includes(existing.operation_id);
 const manual=existing&&(authorized||!c.recoverOnly&&definitiveRetry&&existing.state==='FAILED');
 if(manual&&existing.state!=='FAILED')throw Error('UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY');
 if(existing&&!manual){if(existing.version!==version||existing.family!==family)throw Error('PROVIDER_OPERATION_BINDING_MISMATCH');return existing.operation_id;}
 // A durable PENDING stage plus absence of any SENT/UNKNOWN operation is
 // proof that the certified adapter had not reached its network-send boundary:
 // every outbound call first commits a provider reservation. The recovery
 // coordinator may therefore create that first reservation while replaying
 // the stage. Existing RESERVED rows keep their original request_id; SENT or
 // UNKNOWN rows are reconciled before this context is entered.
 if(c.recoverOnly&&!authorized&&!c.allowNewReservationDuringRecovery)throw Error('PROVIDER_OPERATION_MISSING_NO_RESEND');
 entries[id]={operation_id:id,request_id:id,family,version,contract:PROVIDER_OPERATION_VERSION,request_hash,input_hash:body.input_hash??hash(request),state:'RESERVED',result:null,result_hash:null,provider_id:null,...(manual?{supersedes:existing.operation_id}:{})};
 await c.save(); // Must resolve only after the store COMMIT.
 return id;
}
export function durableOperationFetch(fetchImpl){
 if(wrappedFetches.has(fetchImpl))return fetchImpl;
 const wrapped=async function fetchWithReservation(url,options){
  const c=scope.getStore();if(!c)return fetchImpl(url,options);
  const wire=options?.body;
  if(typeof wire!=='string'&&!c.state)return fetchImpl(url,options);
  const body=JSON.parse(wire);
  if(!c.state){
   chargeNewSend(c,body,wire);
   return fetchImpl(url,options);
  }
  const id=body.request_id,r=c.state.provider_operations?.[id];
  if(!r)throw Error('PROVIDER_OPERATION_NOT_RESERVED');
  const poll=body.task==='EVIDENCE_READ';
  if(poll&&body.part!=='result')return fetchImpl(url,options);
  if(!poll){
   if(r.state!=='RESERVED'){
    // Internal continuation envelope only; it does NOT establish remote acceptance.
    // The existing adapter will consult result using this SAME ID, never GENERATE.
    return Response.json({status:'ACCEPTED',request_id:id},{status:202});
   }
   chargeNewSend(c,body,wire);
   r.state='SENT';await c.save();await c.guard?.();
  }else if(r.result){
   if(r.result_hash!==hash(r.result))throw Error('PROVIDER_RESULT_DIGEST_MISMATCH');
   return Response.json(copy(r.result));
  }
  let response;
  try{await c.guard?.();response=await fetchImpl(url,options);}catch(error){
   if(!['COMPLETED','FAILED'].includes(r.state)){r.state='UNKNOWN';await c.save();}
   throw error;
  }
  return new Proxy(response,{get(target,key){
   if(key==='json')return async()=>{
    let value;
    try{value=await target.json();}catch(error){r.state='UNKNOWN';await c.save();throw error;}
    if(!poll){
     if(response.status!==202||value?.request_id!==id){r.state='UNKNOWN';await c.save();}
    }else if(response.ok&&response.status!==202){
     if(!Number.isInteger(value?.http_status)||!value.body||typeof value.body!=='object'){
      r.state='UNKNOWN';await c.save();throw Error('PROVIDER_DURABLE_RESULT_INVALID');
     }
     r.result=copy(value);r.result_hash=hash(value);
     r.provider_id=typeof value.body.responseId==='string'?value.body.responseId:typeof value.body.provider_response_id==='string'?value.body.provider_response_id:null;
     // A durable error from the gateway's catch can represent an uncertain AI send.
     r.state=value.body.code==='SHADOW_EXECUTION_FAILED'?'UNKNOWN':value.http_status>=200&&value.http_status<300?'COMPLETED':'FAILED';
     await c.save(); // Full result before the adapter/parser or any stage checkpoint.
    }
    return value;
   };
   const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
 };wrappedFetches.add(wrapped);return wrapped;
}
