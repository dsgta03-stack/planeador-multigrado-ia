import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createIsolatedInitializationServer} from '../scripts/initialization-test-isolated.mjs';
import {INITIALIZATION_TEST_UI} from '../lib/consolidation-r1/ui/initialization-test-ui.mjs';
import {createConsolidatedServer} from '../lib/consolidation-r1/server.mjs';
import {createInitializationTestRoute,syntheticInitializationInput} from '../lib/consolidation-r1/initialization-test-route.mjs';
import {initializePlanRun,initializationTestWindow} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
const id='30000000-0000-4000-8000-000000000001',owner='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002';
const auth='Bearer synthetic-not-a-token';
function fixture(){
 const state={rows:new Map(),inserts:0,reads:0,auth:0,remote:0,invalid:false,writeFail:false,user:owner,lose:false};
 const db={auth:{getUser:async()=>{state.auth++;return state.invalid?{error:{}}:{data:{user:{id:state.user}}};}},from:()=>{
  let row;const filters={};const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q;},limit:()=>q,maybeSingle:async()=>{state.reads++;const saved=state.rows.get(filters.run_id);return {data:saved?.user_id===filters.user_id?saved:null};},insert:r=>{row=r;return q;},single:async()=>{state.inserts++;if(state.writeFail)return {error:{code:'23502'}};if(state.rows.has(row.run_id))return {error:{code:'23505'}};state.rows.set(row.run_id,row);if(state.lose){state.lose=false;throw Error('synthetic lost response');}return {data:row};}};return q;
 }};
 const remote=async(url,init)=>{state.remote++;assert.equal(url,'https://dvcrwzxznuqongutnifn.supabase.co/functions/v1/initialize-plan-run-v1');assert.equal(init.method,'POST');const r=await initializePlanRun({db,authorization:init.headers.authorization,body:JSON.parse(init.body)});return new Response(JSON.stringify(r.body),{status:r.http_status});};
 const route=createInitializationTestRoute({env:{MULTIPLAN_INITIALIZATION_TEST_ENABLED:'1',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic'},readBody:async req=>JSON.stringify(req.body),bearer:req=>req.auth||'',json:(_,status,body)=>({status,body}),fetchImpl:remote});
 return {state,db,remote,send:(body={},authorization=auth)=>route({method:'POST',auth:authorization,body:{initialization_id:id,...body}},{}),route};
}
test('local disabled blocks before auth/body/network',async()=>{
 const fail=()=>{throw Error('unexpected side effect');};const route=createInitializationTestRoute({env:{},readBody:fail,bearer:fail,json:(_,status)=>status,fetchImpl:fail});assert.equal(await route({},{}),404);
});
test('missing JWT does not reach remote',async()=>{const f=fixture();assert.equal((await f.send({},'')).status,401);assert.equal(f.state.remote,0);});
test('201 then 200, same UUID and one INSERT',async()=>{const f=fixture();assert.equal((await f.send()).status,201);const r=await f.send();assert.equal(r.status,200);assert.equal(r.body.run_id,id);assert.equal(f.state.inserts,1);assert.deepEqual(f.state.rows.get(id).input_json,syntheticInitializationInput);});
test('same UUID different input conflicts without another INSERT',async()=>{const f=fixture();await f.send();const r=await initializePlanRun({db:f.db,authorization:auth,body:{mode:'NEW',initialization_id:id,input_json:{test_marker:'different'}}});assert.equal(r.http_status,409);assert.equal(f.state.inserts,1);});
test('response deliberately lost after success, retry recovers one row',async()=>{const f=fixture();assert.equal((await f.send({discard_response:true})).status,503);assert.equal((await f.send()).status,200);assert.equal(f.state.rows.size,1);assert.equal(f.state.inserts,1);});
test('ambiguous DB response recovers without second INSERT',async()=>{const f=fixture();f.state.lose=true;assert.equal((await f.send()).status,503);assert.equal((await f.send()).status,200);assert.equal(f.state.inserts,1);});
test('invalid JWT and failed persistence remain closed',async()=>{const f=fixture();f.state.invalid=true;assert.equal((await f.send()).status,401);assert.equal(f.state.reads,0);f.state.invalid=false;f.state.writeFail=true;assert.equal((await f.send()).status,503);assert.equal(f.state.rows.size,0);});
test('foreign row cannot be read or overwritten',async()=>{const f=fixture();await f.send();f.state.user=other;assert.equal((await f.send()).status,404);assert.equal(f.state.rows.get(id).user_id,owner);});
test('client cannot inject input, owner, endpoint or pipeline task',async()=>{const f=fixture();for(const key of ['input_json','user_id','endpoint','task'])assert.equal((await f.send({[key]:'forbidden'})).status,400);assert.equal(f.state.remote,0);});
test('server test window fails closed and expires automatically',()=>{const now=Date.now(),policy={owner,runId:id,starts:new Date(now-1000).toISOString(),expires:new Date(now+1000).toISOString()};assert.equal(initializationTestWindow(policy,now),true);for(const p of [{...policy,owner:''},{...policy,expires:new Date(now).toISOString()},{...policy,starts:new Date(now+100).toISOString()},{...policy,expires:new Date(now+600001).toISOString()}])assert.equal(initializationTestWindow(p,now),false);});
test('verified owner restriction happens before any plan_runs access',async()=>{const f=fixture();const admission={owner:other,runId:id,starts:new Date(Date.now()-1000).toISOString(),expires:new Date(Date.now()+60000).toISOString()};const r=await initializePlanRun({db:f.db,authorization:auth,body:{},admission});assert.equal(r.http_status,403);assert.equal(f.state.reads+f.state.inserts,0);});
test('actual HTTP route enabled/disabled, normal UI unchanged, zero model/pipeline requests',async()=>{
 for(const enabled of [false,true]){
  const f=fixture();const server=createConsolidatedServer({env:{MULTIPLAN_INITIALIZATION_TEST_ENABLED:enabled?'1':'0',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic'},fetchImpl:f.remote});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{const base=`http://127.0.0.1:${server.address().port}`;const page=await(await fetch(base)).text();assert.equal(page.includes('id="mp-initialization-test"'),enabled);const r=await fetch(base+'/api/initialization-persistence-test',{method:'POST',headers:{authorization:auth,'content-type':'application/json'},body:JSON.stringify({initialization_id:id})});assert.equal(r.status,enabled?201:404);assert.equal(f.state.remote,enabled?1:0);}finally{await new Promise(resolve=>server.close(resolve));}
 }
});
test('browser reuses UUID through retries, response loss and reload; stores no authentication',async()=>{
 const f=fixture(),storage=new Map();let generated=0;
 const load=()=>{const nodes=new Map();const document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);}};
 const context={document,sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},crypto:{randomUUID:()=>{generated++;return id;}},window:{MultiplanAuth:{getSession:()=>({})},fetch:async(path,init)=>{assert.equal(path,'/api/initialization-persistence-test');const r=await f.send(JSON.parse(init.body));return new Response(JSON.stringify(r.body),{status:r.status});}}};
 vm.runInNewContext(INITIALIZATION_TEST_UI.match(/<script>([\s\S]*)<\/script>/)[1],context);return nodes;};
 const nodes=load();await nodes.get('mp-init-discard').onclick();await nodes.get('mp-init-send').onclick();await load().get('mp-init-send').onclick();assert.equal(generated,1);assert.equal(storage.get('multiplan-initialization-test-v1'),id);assert.equal(storage.get('multiplan-initialization-test-v1.uncertain.'+id),'1');assert.equal(f.state.inserts,1);assert.equal(f.state.rows.size,1);
});
test('expiry during lookup prevents INSERT',async()=>{const f=fixture();let calls=0;const t=Date.now(),admission={owner,runId:id,starts:new Date(t-1000).toISOString(),expires:new Date(t+1000).toISOString()};const r=await initializePlanRun({db:f.db,authorization:auth,body:{mode:'NEW',initialization_id:id,input_json:syntheticInitializationInput},admission,now:()=>++calls===1?t:t+1000});assert.equal(r.http_status,403);assert.equal(f.state.inserts,0);});
test('mandatory server configuration rejects every missing field and non-v4 UUID',()=>{
 const now=Date.now(),policy={owner,runId:id,starts:new Date(now-1000).toISOString(),expires:new Date(now+1000).toISOString()};
 for(const key of Object.keys(policy))for(const value of [undefined,''])assert.equal(initializationTestWindow({...policy,[key]:value},now),false,key);
 assert.equal(initializationTestWindow({...policy,runId:'30000000-0000-1000-8000-000000000001'},now),false);
});
test('explicit canonical UTC dates only, max ten minutes and exclusive expiry',()=>{
 const now=Date.parse('2026-11-20T12:00:00Z'),policy={owner,runId:id,starts:'2026-11-20T12:00:00Z',expires:'2026-11-20T12:10:00Z'};
 assert.equal(initializationTestWindow(policy,now),true);assert.equal(initializationTestWindow(policy,now+600000),false);
 for(const key of ['starts','expires'])for(const value of [policy[key].slice(0,-1),policy[key].replace('Z','+00:00'),policy[key].replace('Z','z'),'2026-02-30T12:00:00Z','invalid'])assert.equal(initializationTestWindow({...policy,[key]:value},now),false);
 assert.equal(initializationTestWindow({...policy,expires:'2026-11-20T12:10:00.001Z'},now),false);
});
test('server-pinned UUID preserves 201/200/409 and rejects another UUID without DB access',async()=>{
 const f=fixture(),admission={owner,runId:id,starts:new Date(Date.now()-1000).toISOString(),expires:new Date(Date.now()+60000).toISOString()};
 const call=(run=id,input=syntheticInitializationInput)=>initializePlanRun({db:f.db,authorization:auth,body:{mode:'NEW',initialization_id:run,input_json:input,user_id:other},admission});
 assert.equal((await call()).http_status,201);assert.equal((await call()).http_status,200);assert.equal((await call(id,{changed:true})).http_status,409);
 const before=[f.state.reads,f.state.inserts];assert.equal((await call('30000000-0000-4000-8000-000000000002')).http_status,403);assert.deepEqual([f.state.reads,f.state.inserts],before);assert.equal(f.state.inserts,1);assert.equal(f.state.rows.get(id).user_id,owner);
});
test('isolated preparation harness blocks persistence and all generation paths',async()=>{
 const server=createIsolatedInitializationServer({env:{MULTIPLAN_INITIALIZATION_TEST_ENABLED:'1'}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const base=`http://127.0.0.1:${server.address().port}`;assert.equal((await fetch(base+'/health')).status,200);const page=await(await fetch(base)).text();assert.ok(page.includes('MultiplanAuth'));assert.ok(page.includes('mp-init-prepare'));
 for(const path of ['/api/initialization-persistence-test','/api/gemini-plan','/api/certified-plan','/api/v0125/unified-plan']){const r=await fetch(base+path,{method:'POST',headers:{authorization:auth},body:JSON.stringify({initialization_id:id})});assert.equal(r.status,path.includes('persistence-test')?423:404);}
 }finally{await new Promise(r=>server.close(r));}
});
test('prepare identifiers is explicit, has no fetch and reuses UUID without token access',()=>{
 const storage=new Map(),nodes=new Map();let generated=0;const session={user:{id:owner}};Object.defineProperty(session,'access_token',{get(){throw Error('token read');}});
 const context={document:{getElementById:id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);}},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},crypto:{randomUUID:()=>{generated++;return id;}},window:{MultiplanAuth:{getSession:()=>session},fetch:()=>{throw Error('unexpected request');}}};
 vm.runInNewContext(INITIALIZATION_TEST_UI.match(/<script>([\s\S]*)<\/script>/)[1],context);assert.equal(generated,0);assert.equal(storage.size,0);
 nodes.get('mp-init-prepare').onclick();nodes.get('mp-init-prepare').onclick();assert.equal(generated,1);assert.deepEqual([...storage.values()],[id]);assert.equal(JSON.parse(nodes.get('mp-init-result').textContent).teacher_uuid,owner);
});
test('fixed synthetic conflict probe returns 409 with original row unchanged',async()=>{const f=fixture();await f.send();const original=structuredClone(f.state.rows.get(id));assert.equal((await f.send({conflict_probe:true})).status,409);assert.deepEqual(f.state.rows.get(id),original);assert.equal(f.state.inserts,1);});
