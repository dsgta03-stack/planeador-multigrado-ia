import postgres from 'npm:postgres@3.4.3';
import {createV18Primitives} from './v18-primitives.mjs';
import {createStage7CheckpointHarness} from './checkpoint-core.mjs';
import {R5_COORDINATOR_CHECKPOINT_PATH,verifyR5CoordinatorRequest} from '../_shared/r5-coordinator-auth.mjs';
import {assertR5WindowScope,persistentLabR5Mode} from '../_shared/r5-window-scope.mjs';
const REF='uttzuegoegquowakyfoh',API=`https://${REF}.supabase.co`;
const env={get:(key:string)=>Deno.env.get(key)};
function validWindow(){
 const start=env.get('MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT')??'',end=env.get('MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT')??'';
 const iso=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/;
 const s=Date.parse(start),e=Date.parse(end);
 return iso.test(start)&&iso.test(end)&&Number.isFinite(s)&&Number.isFinite(e)&&e>s&&e-s<=600000&&Date.now()>=s&&Date.now()<e;
}
Deno.serve(async request=>{
 const persistent=persistentLabR5Mode(env);
 if(env.get('MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED')!=='1'||(!persistent&&!validWindow()))return Response.json({code:'LAB_CHECKPOINT_HARNESS_DISABLED'},{status:404,headers:{'cache-control':'no-store'}});
 try{
  if(env.get('SUPABASE_URL')!==API)return Response.json({code:'LAB_CONFIGURATION_REQUIRED'},{status:503});
  const keySet=JSON.parse(env.get('SUPABASE_PUBLISHABLE_KEYS')??'{}'),raw=env.get('MULTIPLAN_STAGE7_CHECKPOINT_SEEDS_JSON');
  const seeds=raw?JSON.parse(raw):[];if(!Array.isArray(seeds)||seeds.length>2)return Response.json({code:'LAB_SEED_UNAVAILABLE'},{status:503});
  const v18=createV18Primitives({env,fetchImpl:fetch,postgres});
  const handler=createStage7CheckpointHarness({enabled:true,assertAdmission:(identity: {owner:string;run_id:string})=>assertR5WindowScope(env,identity),window:persistent?{enabled:'1',persistent:true}:{enabled:'1',startsAt:env.get('MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT'),expiresAt:env.get('MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT')},ackLossProbeEnabled:env.get('MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')==='1',target:{project_ref:REF},publishableKey:keySet.default,fetchImpl:fetch,onSafeFailure:(code:string)=>console.warn('R5_CHECKPOINT_HARNESS_FAILURE',code),verifyCoordinatorRequest:({request,rawBody})=>verifyR5CoordinatorRequest({request,rawBody,key:env.get('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64'),expectedPath:R5_COORDINATOR_CHECKPOINT_PATH,onSafeFailure:code=>console.warn(code)}),loadSeed:async(identity,attempt)=>seeds.find(s=>s.owner===identity.owner&&s.run_id===identity.run_id&&s.attempt_id===attempt)??null,database:{project_ref:REF,transaction:(identity,fn,attemptId,scopes,nonce)=>v18.asIsolatedWorker(identity.owner,identity.run_id,attemptId,scopes,tx=>fn({query:(sql,parameters)=>tx.unsafe(sql,parameters)}),nonce)}} as any);
  return await handler(request);
 }catch{return Response.json({code:'LAB_CONFIGURATION_REQUIRED'},{status:503,headers:{'cache-control':'no-store'}});}
});
