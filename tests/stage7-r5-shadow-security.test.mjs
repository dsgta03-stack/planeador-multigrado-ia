import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,webcrypto} from 'node:crypto';
import {createR5ShadowCoordinatorHeaders,R5_COORDINATOR_SHADOW_PATH} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';
import {createR5ShadowAuthenticatedFetch,R5_SHADOW_LAB_ENDPOINT} from '../shadow/pipeline-v1/r5-shadow-authenticated-fetch.mjs';
import {createSessionGraphDrivers} from '../shadow/pipeline-v1/session-provider.mjs';
import {callProvider} from '../shadow/project-blueprint-v1/provider.mjs';
import {createShadowHandler} from '../supabase/functions/plan-project-blueprint-v1-shadow/handler.mjs';

const LAB='https://uttzuegoegquowakyfoh.supabase.co';
const ownerA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',ownerB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const runA='11111111-1111-4111-8111-111111111111',runB='22222222-2222-4222-8222-222222222222';
const pub='sb_publishable_synthetic_lab_key',storage='sb_secret_synthetic_storage_key',providerKey='synthetic-provider-secret';
const tokenA='Bearer synthetic.teacher.A.jwt.token.12345678901234567890',tokenB='Bearer synthetic.teacher.B.jwt.token.12345678901234567890';
const tokenExpired='Bearer synthetic.teacher.expired.jwt.token.12345678901234567890';
const shadowCoordinatorKey=randomBytes(32).toString('base64url');
const sharedCoordinatorKey=randomBytes(32).toString('base64url');
const assertionKey=randomBytes(32).toString('base64url');
const ok=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});

function setup({bucketPublic=false,providerResponse=null,providerHandler=null,sleep=async()=>{}}={}){
 const objects=new Map(),jobs=[],providerCalls=[],requests=[],sleeps=[];
 const env=new Map([['SUPABASE_URL',LAB],['SUPABASE_PUBLISHABLE_KEYS',JSON.stringify({default:pub})],['SUPABASE_SECRET_KEYS',JSON.stringify({default:storage,other:'sb_secret_unaccepted_other'})],['MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64',sharedCoordinatorKey],['MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64',assertionKey],['MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64',shadowCoordinatorKey],['Multiplan',providerKey]]);
 let handler;
 const fetchImpl=async(input,init={})=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  if(url.href===R5_SHADOW_LAB_ENDPOINT){requests.push({url:url.href,init});return handler(new Request(url.href,init));}
  if(url.origin===LAB&&url.pathname==='/auth/v1/user'){
   const auth=new Headers(init.headers).get('authorization');
   if(auth===tokenA)return ok({id:ownerA,aud:'authenticated'});
   if(auth===tokenB)return ok({id:ownerB,aud:'authenticated'});
   if(auth===tokenExpired)return ok({message:'expired'},401);
   return ok({message:'invalid'},401);
  }
  if(url.origin===LAB&&url.pathname==='/rest/v1/plan_runs'){
   const auth=new Headers(init.headers).get('authorization'),actor=auth===tokenA?ownerA:auth===tokenB?ownerB:null,runId=url.searchParams.get('run_id')?.replace(/^eq\./,'');
   const rows=[{run_id:runA,user_id:ownerA},{run_id:runB,user_id:ownerB}].filter(row=>row.run_id===runId&&row.user_id===actor);
   return ok(rows);
  }
  if(url.origin===LAB&&url.pathname===`/storage/v1/bucket/multiplan-blueprint-shadow-evidence-v1`)return ok({id:'multiplan-blueprint-shadow-evidence-v1',public:bucketPublic});
  if(url.origin===LAB&&url.pathname.startsWith('/storage/v1/object/list/')){
   const payload=JSON.parse(init.body||'{}'),prefix=payload.prefix||'';
   const rows=[...objects.keys()].filter(key=>key.startsWith(prefix)).map(key=>({name:key.slice(key.lastIndexOf('/')+1)}));
   return ok(rows.slice(payload.offset||0,(payload.offset||0)+(payload.limit||100)));
  }
  if(url.origin===LAB&&url.pathname.startsWith('/storage/v1/object/authenticated/')){
   const key=url.pathname.split('/').slice(6).join('/'),raw=objects.get(key);
   return raw===undefined?ok({message:'missing'},404):ok(JSON.parse(raw));
  }
  if(url.origin===LAB&&url.pathname.startsWith('/storage/v1/object/')){
   const key=url.pathname.split('/').slice(5).join('/');
   if(objects.has(key))return ok({error:'Duplicate'},409);
   objects.set(key,String(init.body));return ok({Key:key},200);
  }
  throw Error('UNEXPECTED_FETCH_TARGET');
 };
 const providerFetch=async(url,init)=>{providerCalls.push(init);if(providerHandler)return providerHandler(url,init,providerCalls.length);return providerResponse??ok({candidates:[{content:{parts:[{text:JSON.stringify({status:'SYNTHETIC'})}]}}]});};
 handler=createShadowHandler({env:{get:key=>env.get(key)},fetchImpl,providerFetch,cryptoImpl:webcrypto,waitUntil:job=>jobs.push(job),sleep:async ms=>{sleeps.push(ms);return sleep(ms);}});
 return {env,objects,jobs,providerCalls,requests,sleeps,handler,fetchImpl,providerFetch};
}

function scopeFetch(s,{owner=ownerA,run=runA,authorization=tokenA}={}){
 return createR5ShadowAuthenticatedFetch({endpoint:R5_SHADOW_LAB_ENDPOINT,authorization,owner_id:owner,run_id:run,publishableKey:pub,shadowCoordinatorKey,fetchImpl:s.fetchImpl,cryptoImpl:webcrypto});
}
const generationBody=request_id=>({task:'GENERATE',prompt_version:'PROJECT_BLUEPRINT_SHADOW_V1_R2',model:'gemini-3.1-flash-lite',request_id,system:'synthetic system',prompt:{synthetic:true},input:{constraints:{},curriculum:{},methodology:{}},response_schema:{type:'object'},input_hash:'a'.repeat(64)});

test('R5 Shadow signatures have a distinct domain from canonical/checkpoint and PostgreSQL assertions',async()=>{
 const body=JSON.stringify({delivery:'coordinator',task:'EVIDENCE_READ',owner_id:ownerA,run_id:runA,request_id:randomUUID(),part:'result'});
 const headers=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,pathname:R5_COORDINATOR_SHADOW_PATH,nonce:randomUUID(),rawBody:body,cryptoImpl:webcrypto});
 assert.equal(Object.keys(headers).some(name=>name.includes('signature')),true);
 const wrongPath=new Request(`${LAB}/functions/v1/multiplan-stage7-worker-canonical-r5-lab`,{method:'POST',headers,body});
 const {verifyR5ShadowCoordinatorRequest}=await import('../supabase/functions/_shared/r5-coordinator-auth.mjs');
 assert.equal(await verifyR5ShadowCoordinatorRequest({request:wrongPath,rawBody:body,key:shadowCoordinatorKey,cryptoImpl:webcrypto}),null);
 const wrongDomainRequest=new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{...headers,'authorization':tokenA,apikey:pub},body});
 assert.equal(await verifyR5ShadowCoordinatorRequest({request:wrongDomainRequest,rawBody:body,key:sharedCoordinatorKey,cryptoImpl:webcrypto}),null);
 await assert.rejects(()=>createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,pathname:'/functions/v1/multiplan-stage7-worker-canonical-r5-lab',nonce:randomUUID(),rawBody:body,cryptoImpl:webcrypto}),/BINDING_INVALID/);
});

test('Shadow refuses accidental reuse of the shared R5 coordinator or PostgreSQL assertion key',async()=>{
 const s=setup(),body=JSON.stringify({task:'EVIDENCE_READ',request_id:randomUUID(),part:'result'}),send=scopeFetch(s);
 s.env.set('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64',sharedCoordinatorKey);
 const shared=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body});assert.equal(shared.status,503);
 s.env.set('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64',assertionKey);
 const assertion=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body});assert.equal(assertion.status,503);
 assert.equal(s.providerCalls.length,0);assert.equal(s.objects.size,0);
 const missingCoordinator=setup();missingCoordinator.env.delete('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64');
 assert.equal((await scopeFetch(missingCoordinator)(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body})).status,503);
 const missingAssertion=setup();missingAssertion.env.delete('MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64');
 assert.equal((await scopeFetch(missingAssertion)(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body})).status,503);
});

test('tokenless provider mode requires the branded LAB JWT/HMAC transport, not a caller-set boolean',async()=>{
 const genericFetch=async()=>{throw Error('MUST_NOT_FETCH');};
 assert.throws(()=>createSessionGraphDrivers({endpoint:R5_SHADOW_LAB_ENDPOINT,authenticatedTransport:true,fetchImpl:genericFetch}),/SESSION_PROVIDER_AUTH_TRANSPORT_REQUIRED/);
 const s=setup(),branded=scopeFetch(s);
 assert.doesNotThrow(()=>createSessionGraphDrivers({endpoint:R5_SHADOW_LAB_ENDPOINT,authenticatedTransport:true,fetchImpl:branded}));
 const previous=[process.env.MULTIPLAN_CERTIFIED_R2_ENABLED,process.env.MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED];
 process.env.MULTIPLAN_CERTIFIED_R2_ENABLED='1';process.env.MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED='1';
 try{
  await assert.rejects(()=>callProvider('GENERATE',{}, {endpoint:R5_SHADOW_LAB_ENDPOINT,authenticatedTransport:true,fetchImpl:genericFetch,executionMode:'CERTIFIED_R2'}),/R5_SHADOW_AUTH_TRANSPORT_REQUIRED/);
 }finally{
  if(previous[0]===undefined)delete process.env.MULTIPLAN_CERTIFIED_R2_ENABLED;else process.env.MULTIPLAN_CERTIFIED_R2_ENABLED=previous[0];
  if(previous[1]===undefined)delete process.env.MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED;else process.env.MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED=previous[1];
 }
});

test('unauthenticated, wrong API key, and invalid/expired teacher JWT are rejected without provider or storage writes',async()=>{
 const s=setup(),send=scopeFetch(s),body=JSON.stringify({task:'EVIDENCE_READ',request_id:randomUUID(),part:'result'});
 const good=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:`Bearer ${storage}`,apikey:storage,'x-shadow-identity':'forged','x-private-test':storage},body});assert.equal(good.status,202);assert.equal((await good.json()).status,'PENDING');
 const sentHeaders=new Headers(s.requests[0].init.headers);assert.equal(sentHeaders.get('authorization'),tokenA);assert.equal(sentHeaders.get('apikey'),pub);assert.equal(sentHeaders.get('x-shadow-identity'),null);assert.equal(sentHeaders.get('x-private-test'),null);
 const noSignature=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub},body}));assert.equal(noSignature.status,403);
 const rawJwtMissing=JSON.stringify({delivery:'coordinator',task:'EVIDENCE_READ',owner_id:ownerA,run_id:runA,request_id:randomUUID(),part:'result'});
 const signed=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,nonce:randomUUID(),rawBody:rawJwtMissing,cryptoImpl:webcrypto});
 const jwtMissing=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{apikey:pub,...signed},body:rawJwtMissing}));assert.equal(jwtMissing.status,401);
 const wrongJwt=scopeFetch(s,{authorization:'Bearer invalid.jwt.value.long.enough.for.validation'});
 const rejected=await wrongJwt(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body});assert.equal(rejected.status,404);
 const expiredJwt=scopeFetch(s,{authorization:tokenExpired});
 assert.equal((await expiredJwt(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body})).status,404);
 assert.equal(s.providerCalls.length,0);
 const badKey=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:'sb_secret_synthetic_unaccepted_other'},body}));
 assert.equal(badKey.status,401);
 const noCredentials=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body}));assert.equal(noCredentials.status,401);
});

test('teacher B cannot read or write A evidence even with an otherwise valid coordinator signature',async()=>{
 const s=setup(),request_id=randomUUID(),body=generationBody(request_id),a=scopeFetch(s);
 const accepted=await a(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(body)});assert.equal(accepted.status,202);await Promise.all(s.jobs);
 const outbound=s.requests[0].init,headers=new Headers(outbound.headers),signedBody=JSON.parse(outbound.body);
 assert.equal(headers.get('authorization'),tokenA);assert.equal(headers.get('apikey'),pub);
 assert.ok(headers.get('x-multiplan-r5-shadow-signature'));assert.equal(headers.get('x-shadow-identity'),null);
 assert.equal(headers.get('authorization').includes(storage),false);assert.equal(signedBody.owner_id,ownerA);assert.equal(signedBody.run_id,runA);
 const b=scopeFetch(s,{owner:ownerA,run:runA,authorization:tokenB});
 const denied=await b(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'result'})});
 assert.equal(denied.status,404);assert.equal((await denied.json()).code,'SHADOW_RUN_NOT_FOUND');
 assert.equal(s.providerCalls.length,1);
});

test('A can generate once, recover scoped evidence, and retry idempotently without a second provider call',async()=>{
 const s=setup(),send=scopeFetch(s),request_id=randomUUID(),body=JSON.stringify(generationBody(request_id));
 const first=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body});assert.equal(first.status,202);await Promise.all(s.jobs);
 const retry=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body});assert.equal(retry.status,202);
 assert.equal((await retry.json()).request_id,request_id);assert.equal(s.providerCalls.length,1);
 const result=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'result'})});
 assert.equal(result.status,200);assert.equal((await result.json()).http_status,200);
 const requestObjects=[...s.objects.keys()].filter(key=>key.includes(`${ownerA}/${runA}/${request_id}/request.json`));
 assert.equal(requestObjects.length,1);
});

test('concurrent exact retries with distinct fresh signatures create one durable request and one provider call',async()=>{
 const s=setup(),send=scopeFetch(s),request_id=randomUUID(),body=JSON.stringify(generationBody(request_id));
 const results=await Promise.all([send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body}),send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body})]);
 assert.deepEqual(results.map(r=>r.status),[202,202]);
 await Promise.all(s.jobs);
 assert.equal(s.providerCalls.length,1);
 assert.equal([...s.objects.keys()].filter(key=>key.endsWith(`/${request_id}/request.json`)).length,1);
});

test('trace evidence is run-scoped, immutable, and an incompatible same-key write cannot overwrite it',async()=>{
 const s=setup(),send=scopeFetch(s),blueprint_id='33333333-3333-4333-8333-333333333333',trace={trace_version:'BLUEPRINT_EVIDENCE_TRACE_V1',blueprint_id,blueprint_revision:1,run_id:runA,composition_id:null,synthetic_marker:'first'};
 const call=traceValue=>send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify({task:'BLUEPRINT_TRACE_WRITE',trace:traceValue})});
 assert.equal((await call(trace)).status,200);
 assert.equal((await call(trace)).status,200);
 const conflict=await call({...trace,synthetic_marker:'changed'});assert.equal(conflict.status,502);
 const read=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify({task:'BLUEPRINT_TRACE_READ',request_id:runA,blueprint_id})});
 assert.equal(read.status,200);const recovered=(await read.json()).traces;
 assert.equal(recovered.length,1);assert.equal(recovered[0].synthetic_marker,'first');
});

test('request id cannot be rebound to altered content and reused signed nonce is rejected atomically',async()=>{
 const s=setup(),send=scopeFetch(s),request_id=randomUUID(),firstBody=JSON.stringify(generationBody(request_id));
 assert.equal((await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:firstBody})).status,202);
 const altered=JSON.stringify({...generationBody(request_id),prompt:{synthetic:'changed'}});
 const conflict=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:altered});assert.equal(conflict.status,409);
 const readRequestId=randomUUID(),original=JSON.stringify({task:'EVIDENCE_READ',request_id:readRequestId,part:'result'}),scoped=JSON.parse(original);
 Object.assign(scoped,{delivery:'coordinator',owner_id:ownerA,run_id:runA});const raw=JSON.stringify(scoped);
 const signed=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,pathname:R5_COORDINATOR_SHADOW_PATH,nonce:randomUUID(),rawBody:raw,cryptoImpl:webcrypto});
 const request=()=>new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub,...signed},body:raw});
 const one=await s.handler(request());assert.equal(one.status,202);
 const replay=await s.handler(request());assert.equal(replay.status,409);assert.equal((await replay.json()).code,'SHADOW_ASSERTION_REPLAYED');
 const concurrentRaw=JSON.stringify({...scoped,request_id:randomUUID()}),concurrentHeaders=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,pathname:R5_COORDINATOR_SHADOW_PATH,nonce:randomUUID(),rawBody:concurrentRaw,cryptoImpl:webcrypto});
 const concurrentRequest=()=>new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub,...concurrentHeaders},body:concurrentRaw});
 const simultaneous=await Promise.all([s.handler(concurrentRequest()),s.handler(concurrentRequest())]);
 assert.deepEqual(simultaneous.map(r=>r.status).sort(),[202,409]);
});

test('invalid signature, altered body, wrong operation/audience, and expired assertion fail closed',async()=>{
 const s=setup(),raw=JSON.stringify({delivery:'coordinator',task:'EVIDENCE_READ',owner_id:ownerA,run_id:runA,request_id:randomUUID(),part:'result'}),headers=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,nonce:randomUUID(),rawBody:raw,cryptoImpl:webcrypto});
 const bad={...headers,'x-multiplan-r5-shadow-signature':'A'.repeat(43)};
 const badResponse=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub,...bad},body:raw}));assert.equal(badResponse.status,403);
 const valid=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,nonce:randomUUID(),rawBody:raw,cryptoImpl:webcrypto});
 const altered=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub,...valid},body:raw+' '}));assert.equal(altered.status,403);
 await assert.rejects(()=>createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,nonce:randomUUID(),rawBody:JSON.stringify({delivery:'coordinator',task:'EVIDENCE_SETUP',owner_id:ownerA,run_id:runA}),cryptoImpl:webcrypto}),/BINDING_INVALID/);
 const old=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,nonce:randomUUID(),rawBody:raw,timestamp:Math.floor(Date.now()/1000)-60,cryptoImpl:webcrypto});
 const expired=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub,...old},body:raw}));assert.equal(expired.status,403);
 const foreignAudience=await s.handler(new Request('https://other-lab.supabase.co/functions/v1/plan-project-blueprint-v1-shadow',{method:'POST',headers:{authorization:tokenA,apikey:pub,...valid},body:raw}));assert.equal(foreignAudience.status,403);
 const otherOperation=JSON.stringify({delivery:'coordinator',task:'BLUEPRINT_TRACE_READ',owner_id:ownerA,run_id:runA,request_id:randomUUID(),part:'result'});
 const operationBound=await s.handler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub,...valid},body:otherOperation}));assert.equal(operationBound.status,403);
});

test('private bucket is only checked; public/missing bucket is rejected without provisioning',async()=>{
 const s=setup({bucketPublic:true}),send=scopeFetch(s),body=JSON.stringify({task:'EVIDENCE_READ',request_id:randomUUID(),part:'result'});
 const response=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body});assert.equal(response.status,503);
 assert.equal((await response.json()).code,'SHADOW_EVIDENCE_STORAGE_UNAVAILABLE');
 assert.equal([...s.objects.keys()].length,0);
 assert.equal(s.requests.length,1);
});

test('Shadow returns only sanitized errors and its explicit JWT configuration remains enabled',async()=>{
 const s=setup({providerResponse:ok({error:{message:`${providerKey} ${storage} ${shadowCoordinatorKey} ${tokenA}`}},503)}),send=scopeFetch(s),request_id=randomUUID();
 const logs=[],oldError=console.error,oldWarn=console.warn;console.error=(...args)=>logs.push(args.join(' '));console.warn=(...args)=>logs.push(args.join(' '));
 let response;try{response=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(generationBody(request_id))});await Promise.all(s.jobs);}finally{console.error=oldError;console.warn=oldWarn;}
 const serialized=JSON.stringify(await response.json())+JSON.stringify([...s.objects.values()]);
 for(const secret of [providerKey,storage,shadowCoordinatorKey,tokenA])assert.equal(serialized.includes(secret),false);
 assert.deepEqual(logs,[]);
 const config=await import('node:fs/promises').then(fs=>fs.readFile(new URL('../supabase/config.toml',import.meta.url),'utf8'));
 assert.match(config,/\[functions\.plan-project-blueprint-v1-shadow\]\s+verify_jwt\s*=\s*true/);
});

test('successful provider output and durable evidence redact configured credentials recursively',async()=>{
 const s=setup(),send=scopeFetch(s),request_id=randomUUID();
 s.providerFetch=async()=>ok({candidates:[{content:{parts:[{text:JSON.stringify({safe:'ok',nested:{echo:providerKey},items:[tokenA,shadowCoordinatorKey]})}]}}]});
 // The handler captures its provider transport at construction; replace the
 // provider implementation through the test fixture before issuing a request.
 const safeHandler=createShadowHandler({env:{get:key=>s.env.get(key)},fetchImpl:s.fetchImpl,providerFetch:s.providerFetch,cryptoImpl:webcrypto,waitUntil:job=>s.jobs.push(job)});
 const raw=JSON.stringify({...generationBody(request_id),delivery:'coordinator',owner_id:ownerA,run_id:runA});
 const signature=await createR5ShadowCoordinatorHeaders({key:shadowCoordinatorKey,nonce:randomUUID(),rawBody:raw,cryptoImpl:webcrypto});
 const response=await safeHandler(new Request(R5_SHADOW_LAB_ENDPOINT,{method:'POST',headers:{authorization:tokenA,apikey:pub,...signature},body:raw}));
 assert.equal(response.status,202);
 await Promise.all(s.jobs);
 const resultPath=[...s.objects.keys()].find(key=>key.endsWith(`/${request_id}/result.json`));
 assert.ok(resultPath);
 const durable=s.objects.get(resultPath);
 for(const secret of [providerKey,tokenA,shadowCoordinatorKey,storage])assert.equal(durable.includes(secret),false);
 const parsed=JSON.parse(durable);
 assert.deepEqual(parsed.body.output,{safe:'ok',nested:{echo:'[REDACTED]'},items:['[REDACTED]','[REDACTED]']});
});

test('Shadow retries explicit pre-inference 503 UNAVAILABLE and 429 RESOURCE_EXHAUSTED inside the same request_id',async()=>{
 const s=setup({
  providerHandler:(_url,_init,call)=>{
   if(call===1)return ok({error:{code:503,status:'UNAVAILABLE',message:'High demand'}},503);
   if(call===2)return ok({error:{code:429,status:'RESOURCE_EXHAUSTED',message:'Rate limit'}},429);
   return ok({candidates:[{content:{parts:[{text:JSON.stringify({recovered:true})}]}}]});
  }
 });
 const send=scopeFetch(s),request_id=randomUUID();
 const accepted=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(generationBody(request_id))});
 assert.equal(accepted.status,202);
 await Promise.all(s.jobs);
 assert.equal(s.providerCalls.length,3);
 assert.deepEqual(s.sleeps,[2000,5000]);
 const result=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'result'})});
 const durable=await result.json();
 assert.equal(durable.http_status,200);
 assert.deepEqual(durable.body.output,{recovered:true});
 assert.equal([...s.objects.keys()].filter(key=>key.endsWith(`/${request_id}/request.json`)).length,1);
 assert.equal([...s.objects.keys()].filter(key=>key.endsWith(`/${request_id}/result.json`)).length,1);
});

test('Shadow never retries ambiguous 500/502/504, network errors, or responses with candidates',async()=>{
 for(const [status,payload] of [
  [500,{error:{code:500,status:'INTERNAL',message:'Internal error'}}],
  [502,{error:{code:502,status:'BAD_GATEWAY',message:'Bad gateway'}}],
  [504,{error:{code:504,status:'DEADLINE_EXCEEDED',message:'Timeout'}}],
  [503,{candidates:[{content:{parts:[{text:'{}'}]}}],error:{code:503,status:'UNAVAILABLE'}}],
 ]){
  const s=setup({providerHandler:()=>ok(payload,status)});
  const send=scopeFetch(s),request_id=randomUUID();
  assert.equal((await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(generationBody(request_id))})).status,202);
  await Promise.all(s.jobs);
  assert.equal(s.providerCalls.length,1,`status ${status} must not be retried`);
  assert.deepEqual(s.sleeps,[]);
 }
 const netErr=setup({providerHandler:()=>{throw Error('ECONNRESET');}});
 const sendNet=scopeFetch(netErr),netId=randomUUID();
 assert.equal((await sendNet(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(generationBody(netId))})).status,202);
 await Promise.all(netErr.jobs);
 assert.equal(netErr.providerCalls.length,1);
 const netResult=await (await sendNet(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify({task:'EVIDENCE_READ',request_id:netId,part:'result'})})).json();
 assert.equal(netResult.body.code,'SHADOW_EXECUTION_FAILED');
});

test('Shadow persists final 503 UNAVAILABLE cleanly after exhausting bounded retries',async()=>{
 const s=setup({providerHandler:()=>ok({error:{code:503,status:'UNAVAILABLE',message:'Still overloaded'}},503)});
 const send=scopeFetch(s),request_id=randomUUID();
 assert.equal((await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(generationBody(request_id))})).status,202);
 await Promise.all(s.jobs);
 assert.equal(s.providerCalls.length,5);
 assert.deepEqual(s.sleeps,[2000,5000,10000,15000]);
 const durable=await (await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify({task:'EVIDENCE_READ',request_id,part:'result'})})).json();
 assert.equal(durable.http_status,502);
 assert.equal(durable.body.provider_status,503);
 assert.equal(durable.body.code,'PROVIDER_ERROR');
});

test('Shadow coordinator accepts certified sessiongraph durable request_ids while rejecting arbitrary or traversal prefixes',async()=>{
 const s=setup(),send=scopeFetch(s);
 for(const prefix of ['sessiongraph-generate-','sessiongraph-repair-','sessiongraph-review-','sessiongraph-review-worked-','sessiongraph-review-methodology-','sessiongraph-review-functional-']){
  const request_id=`${prefix}${randomUUID()}`;
  const res=await send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(generationBody(request_id))});
  assert.equal(res.status,202,`expected 202 for ${prefix}`);
 }
 await Promise.all(s.jobs);
 assert.equal(s.providerCalls.length,6);
 for(const badId of ['sessiongraph-../evil',`sessiongraph-unknown-${randomUUID()}`,'not-a-uuid','']){
  await assert.rejects(()=>send(R5_SHADOW_LAB_ENDPOINT,{method:'POST',body:JSON.stringify(generationBody(badId))}),/R5_SHADOW_COORDINATOR_BINDING_INVALID/);
 }
});
