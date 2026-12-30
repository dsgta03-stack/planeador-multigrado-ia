import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {CANONICAL_CLIENT_BRIDGE_UI} from '../lib/consolidation-r1/ui/canonical-client-bridge-ui.mjs';
import {buildConsolidatedUi,CONSOLIDATED_UI_HTML} from '../lib/consolidation-r1/ui/assembled-ui.mjs';
import {createUnifiedPreviewServerRoute} from '../lib/v0125/unified-preview-server-route.mjs';
import {initializePlanRun} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
import {createConsolidatedServer} from '../lib/consolidation-r1/server.mjs';
const user='20000000-0000-4000-8000-000000000001',foreign='20000000-0000-4000-8000-000000000002';
const jwt='Bearer SYNTHETIC_USER_TOKEN',key='sb_publishable_synthetic';
function browser({enabled=true,persistent=false,direct=false,storage=new Map(),transport=async()=>new Response('{}',{status:503}),storageFails=false,windowAuthorization=null}={}){
 const controls=[],calls=[],probes=[],windowControls=[];
 const context=vm.createContext({TextEncoder,Uint8Array,Headers,crypto:webcrypto,
  sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>{if(storageFails)throw Error('synthetic storage failure');storage.set(k,v);}},
  state:{grades:[1,2,3,4,5,6],selected:{p5:{pda_id:'p5',grade:5},p6:{pda_id:'p6',grade:6}},students:{}},
  document:{currentScript:{getAttribute:name=>enabled&&(name==='data-plan-run-preflight'||direct&&name==='data-direct-lab'||persistent&&name==='data-r5-persistent-lab')?'1':null},querySelector:()=>null,getElementById:id=>id==='rebuild'?{parentElement:{appendChild:x=>controls.push(x)}}:id==='contextCard'?{prepend:panel=>windowControls.push(...panel.children)}:{value:'synthetic'},createElement:()=>({children:[],append(...nodes){this.children.push(...nodes);},setAttribute(){}})},
  window:{fetch:async(url,init)=>{
   if(url==='/api/r5/window-probe'){
    probes.push({url,init});
    return new Response(JSON.stringify(windowAuthorization||{code:'R5_WINDOW_NOT_ACTIVE',active:false}),{status:200});
   }
   calls.push({url,init});return transport(url,init);
  }}
 });
 vm.runInContext(CANONICAL_CLIENT_BRIDGE_UI.replace(/<script[^>]*>|<\/script>/g,''),context);
 const send=(extra={})=>{context.requestBody={grados:[1,2,3,4,5,6],contexto:'Synthetic classroom context',...extra};return vm.runInContext(`window.fetch('/api/gemini-plan',{method:'POST',body:JSON.stringify(requestBody)})`,context);};
 return {context,storage,controls,calls,probes,windowControls,send,newAttempt:()=>vm.runInContext('window.MultiplanPlanRunInitialization.newAttempt()',context),diagnostics:()=>JSON.parse(vm.runInContext('JSON.stringify(window.MultiplanPlanRunInitialization.diagnostics())',context))};
}

test('the existing-run control verifies the window without generating and only initializes its owned UUID',async()=>{
 const run='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const b=browser({windowAuthorization:{code:'R5_WINDOW_AUTHORIZED',initialization_id:run,existing_run:true},transport:async()=>Response.json({status:'CREATED',run_id:run},{status:201})});
 const [verify,prepare,status]=b.windowControls;
 assert.equal(prepare.hidden,true);
 await verify.onclick();assert.equal(b.calls.length,0);assert.equal(prepare.hidden,false);
 await prepare.onclick();assert.equal(b.calls.length,1);
 assert.equal(b.calls[0].url,'/api/r5/attempt-initialization');
 assert.deepEqual(JSON.parse(b.calls[0].init.body),{run_id:run,request_id:run});
 assert.match(status.textContent,/Checkpoint inicial confirmado/);
});
test('persistent mode needs fresh admission and keeps the same UUID after an ambiguous block',async()=>{
 const denied=browser({persistent:true});
 assert.equal(denied.context.window.MultiplanR5WindowAuthorization.status().authorized,false);
 await assert.rejects(denied.send(),/ADMISSION_UNCONFIRMED/);
 assert.equal(denied.calls.length,0);
 const b=browser({persistent:true,windowAuthorization:{code:'R5_PERSISTENT_LAB_ACTIVE',active:true,persistent:true},
  transport:async()=>Response.json({code:'R5_RECOVERY_BLOCKED'},{status:409})});
 await b.send();await b.send();
 assert.equal(b.probes.length,2);
 const id=b.calls[0].init.headers.get('x-multiplan-initialization-id');
 const second=JSON.parse(b.calls[1].init.body);
 assert.equal(second.plan_run_mode,'RESUME');
 assert.equal(second.run_id,id);
});

test('direct LAB uses its own UUID across ambiguous replies and still requires fresh admission',async()=>{
 const storage=new Map();
 const b=browser({persistent:true,direct:true,storage,windowAuthorization:{code:'R5_PERSISTENT_LAB_ACTIVE',active:true,persistent:true}});
 await b.send();await b.send();
 assert.equal(b.probes.length,2);
 const ids=b.calls.map(c=>c.init.headers.get('x-multiplan-initialization-id'));
 assert.ok(ids[0]);assert.equal(ids[0],ids[1]);
 assert.equal(JSON.parse(b.calls[1].init.body).plan_run_mode,undefined);
 assert.equal(storage.has('multiplan.planRunInitialization.v1'),false);
 assert.equal(storage.has('multiplan.directLab.v1'),true);
 const denied=browser({persistent:true,direct:true,storage});
 await assert.rejects(denied.send(),/ADMISSION_UNCONFIRMED/);
 assert.equal(denied.calls.length,0);
});
function service(){
 const s={rows:new Map(),authValid:true,writeFails:false,loseAfterCommit:false,pipeline:0,inserts:0,dispatches:0,headers:[]};
 const db={auth:{getUser:async token=>{assert.equal(token,jwt.slice(7));return s.authValid?{data:{user:{id:user}}}:{error:{status:401}};}},from:()=>{
  const filters={};let inserted;
  const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q;},limit:()=>q,maybeSingle:async()=>{const r=s.rows.get(filters.run_id);return {data:r&&r.user_id===filters.user_id?r:null};},insert:row=>{inserted=row;return q;},single:async()=>{s.inserts++;if(s.writeFails)return {error:{code:'23502'}};if(s.rows.has(inserted.run_id))return {error:{code:'23505'}};s.rows.set(inserted.run_id,inserted);if(s.loseAfterCommit){s.loseAfterCommit=false;throw Error('synthetic lost response');}return {data:inserted};}};return q;
 }};
 const handler=createUnifiedPreviewServerRoute({env:{MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1',SUPABASE_PUBLISHABLE_KEY:key},readBody:async req=>req.raw,bearer:req=>req.headers.authorization,json:(res,status,body)=>Object.assign(res,{status,body}),
  fetchImpl:async(url,init)=>{s.dispatches++;if(init.method==='GET'&&url.endsWith('/auth/v1/user'))return new Response(JSON.stringify({id:user}),{status:200});if(init.method==='GET'&&url.includes('/rest/v1/plan_runs?')){const u=new URL(url),runId=(u.searchParams.get('run_id')||'').replace(/^eq\./,'');const row=s.rows.get(runId);return new Response(JSON.stringify(row&&row.user_id===user?[{run_id:row.run_id,user_id:row.user_id}]:[]),{status:200});}const r=await initializePlanRun({db,authorization:init.headers.authorization,body:JSON.parse(init.body)});return new Response(JSON.stringify(r.body),{status:r.http_status});},
  runtimeFactory:()=>{s.pipeline++;return async()=>{};},curriculumLookupFactory:()=>async()=>{},routeFactory:()=>async()=>({http_status:503,body:{status:'UNAVAILABLE',code:'SYNTHETIC_STOP_NO_GENERATION',renderable:false,plan:null,canonical_plan_hash:null}})});
 const transport=async(url,init)=>{const h=Object.fromEntries(new Headers(init.headers));h.authorization=jwt;s.headers.push(h);const res={};await handler({method:'POST',headers:h,raw:init.body},res);return new Response(JSON.stringify(res.body),{status:res.status});};
 return {s,transport};
}
test('server UI flag selects opt-in markup; default assembly is unchanged',()=>{
 assert.equal(buildConsolidatedUi(),CONSOLIDATED_UI_HTML);
 assert.ok(!CONSOLIDATED_UI_HTML.includes('data-plan-run-preflight="1"'));
 assert.ok(buildConsolidatedUi({planRunPreflightExperimental:true}).includes('data-plan-run-preflight="1"'));
});
test('real local GET UI receives only the opt-in marker, no upstream calls',async()=>{
 const server=createConsolidatedServer({env:{MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL:'1'},fetchImpl:async()=>{assert.fail('upstream forbidden');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const r=await fetch(`http://127.0.0.1:${server.address().port}/`);assert.equal(r.status,200);assert.ok((await r.text()).includes('data-plan-run-preflight="1"'));}
 finally{await new Promise(resolve=>server.close(resolve));}
});
test('flag OFF: no UUID/header/storage/control and same request/response behavior',async()=>{
 const response=new Response('{}',{status:409});const b=browser({enabled:false,storageFails:true,transport:async()=>response});assert.equal(await b.send(),response);assert.equal(b.controls.length,0);assert.equal(b.storage.size,0);assert.equal(new Headers(b.calls[0].init.headers).has('x-multiplan-initialization-id'),false);
});
test('active authorized window UUID is adopted before generation and never replaced by a client UUID',async()=>{
 const authorized='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sent=[];
 const b=browser({windowAuthorization:{code:'R5_WINDOW_AUTHORIZED',active:true,initialization_id:authorized,expires_at:'2026-12-03T12:08:00.000Z'},transport:async(_url,init)=>{sent.push(init);return new Response('{}',{status:200});}});
 await b.send();
 assert.equal(b.probes.length,1);
 assert.equal(b.probes[0].init.body,'{}');
 assert.equal(new Headers(sent[0].headers).get('x-multiplan-initialization-id'),authorized);
 assert.equal(b.diagnostics().active,authorized);
 assert.equal(JSON.parse(sent[0].body).plan_run_mode,undefined);
});
test('failed authenticated window probe blocks generation before dispatch or UUID persistence',async()=>{
 const b=browser({windowAuthorization:{code:'R5_WINDOW_TEACHER_IDENTITY_MISMATCH',active:false},transport:async()=>{assert.fail('generation must not dispatch');}});
 await assert.rejects(b.send(),/TEACHER_IDENTITY_MISMATCH/);
 assert.equal(b.calls.length,0);
 assert.equal(b.storage.size,0);
 assert.equal(b.probes.length,1);
});
test('full simulated NEW then retry: one owned row, stable browser UUID, no repeated pipeline',async()=>{
 const x=service(),b=browser({transport:x.transport});await b.send();const id=x.s.headers[0]['x-multiplan-initialization-id'];assert.equal(x.s.rows.get(id).user_id,user);assert.equal(x.s.pipeline,1);
 const retry=await b.send();assert.equal(retry.status,409);assert.equal(x.s.headers[1]['x-multiplan-initialization-id'],id);assert.equal(x.s.inserts,1);assert.equal(x.s.pipeline,1);
 assert.equal(b.diagnostics().attempts[0].state,'ERROR_RESPONSE');assert.equal(b.controls.length,1);
 const persisted=[...b.storage.values()].join('');assert.equal(persisted.includes(jwt),false);assert.equal(persisted.includes('Synthetic classroom'),false);assert.equal(persisted.includes(user),false);
});
test('ambiguous persisted creation: reload keeps UUID and initialized row, zero provider starts',async()=>{
 const x=service();x.s.loseAfterCommit=true;const b=browser({transport:x.transport});assert.equal((await b.send()).status,503);const id=b.diagnostics().active;
 const afterReload=browser({transport:x.transport,storage:b.storage});assert.equal((await afterReload.send()).status,409);assert.equal(afterReload.diagnostics().active,id);assert.equal(x.s.rows.size,1);assert.equal(x.s.inserts,1);assert.equal(x.s.pipeline,0);
 assert.equal(afterReload.diagnostics().attempts[0].state,'INITIALIZED_PIPELINE_NOT_CONFIRMED');
});
test('browser fetch failure conserves UUID; no automatic retry',async()=>{
 const b=browser({transport:async()=>{throw Error('synthetic network failure');}});await assert.rejects(b.send());const id=b.diagnostics().active;await assert.rejects(b.send());assert.equal(b.calls.length,2);assert.equal(b.diagnostics().active,id);assert.equal(b.diagnostics().attempts[0].state,'UNCONFIRMED');
});
test('explicit preflight-disabled response retries NEW with the same authorization-bound UUID',async()=>{
 const modes=[],ids=[];let call=0;
 const b=browser({transport:async(_url,init)=>{
  const body=JSON.parse(init.body);modes.push(body.plan_run_mode??'NEW');ids.push(new Headers(init.headers).get('x-multiplan-initialization-id'));
  call++;return call===1?new Response(JSON.stringify({code:'PLAN_RUN_PREFLIGHT_DISABLED'}),{status:503}):new Response(JSON.stringify({code:'PLAN_RUN_INITIALIZED'}),{status:201});
 }});
 assert.equal((await b.send()).status,503);const id=b.diagnostics().active;
 assert.equal(b.diagnostics().attempts[0].last_code,'PLAN_RUN_PREFLIGHT_DISABLED');
 assert.equal((await b.send()).status,201);assert.deepEqual(modes,['NEW','NEW']);assert.deepEqual(ids,[id,id]);
 assert.equal(b.diagnostics().attempts[0].state,'RESPONSE_RECEIVED');
});
test('explicit canonical worker contract rejection retries the same R5 initialization idempotently',async()=>{
 const modes=[],ids=[];let call=0;
 const b=browser({transport:async(_url,init)=>{modes.push(JSON.parse(init.body).plan_run_mode??'NEW');ids.push(new Headers(init.headers).get('x-multiplan-initialization-id'));return ++call===1?new Response(JSON.stringify({code:'R5_PRIVATE_BUNDLE_CONTRACT_REJECTED'}),{status:502}):new Response(JSON.stringify({code:'R5_RECOVERY_PENDING_EVIDENCE'}),{status:409});}});
 assert.equal((await b.send()).status,502);const id=b.diagnostics().active;
 assert.equal(b.diagnostics().attempts[0].last_code,'R5_PRIVATE_BUNDLE_CONTRACT_REJECTED');
 assert.equal((await b.send()).status,409);assert.deepEqual(modes,['NEW','NEW']);assert.deepEqual(ids,[id,id]);
});
test('legacy generic HTTP error without an allowlisted code fails closed to RESUME',async()=>{
 const modes=[];let call=0;const storage=new Map();
 const b=browser({storage,transport:async(_url,init)=>{modes.push(JSON.parse(init.body).plan_run_mode??'NEW');return ++call===1?new Response(JSON.stringify({code:'UPSTREAM_UNAVAILABLE'}),{status:503}):new Response(JSON.stringify({code:'PLAN_RUN_RESUME_NOT_CONNECTED'}),{status:409});}});
 assert.equal((await b.send()).status,503);const [key,value]=[...storage.entries()][0],legacy=JSON.parse(value);delete legacy.attempts[0].last_code;legacy.attempts[0].state='ERROR_RESPONSE';legacy.attempts[0].http_status=503;storage.set(key,JSON.stringify(legacy));
 assert.equal((await b.send()).status,409);assert.deepEqual(modes,['NEW','RESUME']);
});
test('ambiguous transport outcome stays RESUME because pipeline progress is unknown',async()=>{
 const modes=[],ids=[];let call=0;
 const b=browser({transport:async(_url,init)=>{const body=JSON.parse(init.body);modes.push(body.plan_run_mode??'NEW');ids.push(new Headers(init.headers).get('x-multiplan-initialization-id'));if(++call===1)throw Error('synthetic lost response');return new Response(JSON.stringify({code:'RECOVERY_OWNED_RUN_NOT_FOUND'}),{status:404});}});
 await assert.rejects(b.send());const id=b.diagnostics().active;assert.equal(b.diagnostics().attempts[0].state,'UNCONFIRMED');
 assert.equal((await b.send()).status,404);assert.deepEqual(modes,['NEW','RESUME']);assert.deepEqual(ids,[id,id]);
});
test('foreign attempt UUID is not an ownership credential',async()=>{
 const x=service(),b=browser({transport:x.transport});await b.send();const id=b.diagnostics().active;x.s.rows.get(id).user_id=foreign;const r=await b.send();assert.equal(r.status,404);assert.equal(x.s.rows.get(id).user_id,foreign);assert.equal(x.s.pipeline,1);
});
test('invalid JWT: zero INSERT and zero pipeline starts; key remains available',async()=>{
 const x=service();x.s.authValid=false;const b=browser({transport:x.transport});assert.equal((await b.send()).status,401);assert.equal(x.s.inserts,0);assert.equal(x.s.pipeline,0);assert.ok(b.diagnostics().active);
});
test('persistence failure: no pipeline, explicit retry retains UUID',async()=>{
 const x=service();x.s.writeFails=true;const b=browser({transport:x.transport});assert.equal((await b.send()).status,503);const id=b.diagnostics().active;x.s.writeFails=false;await b.send();assert.equal(b.diagnostics().active,id);assert.equal(x.s.rows.size,1);assert.equal(x.s.pipeline,1);
});
test('new-attempt button changes UUID only on next send and preserves prior diagnostics',async()=>{
 const b=browser();await b.send();const id=b.diagnostics().active;b.controls[0].onclick();assert.equal(b.calls.length,1);await b.send();assert.notEqual(b.diagnostics().active,id);assert.equal(b.diagnostics().attempts.length,2);
});
test('changed input creates a distinct attempt; blocked storage prevents any send',async()=>{
 const b=browser();await b.send();const id=b.diagnostics().active;await b.send({contexto:'another synthetic problem'});assert.notEqual(b.diagnostics().active,id);
 const blocked=browser({storageFails:true});await assert.rejects(blocked.send(),/BROWSER_STATE_UNAVAILABLE/);assert.equal(blocked.calls.length,0);
});
