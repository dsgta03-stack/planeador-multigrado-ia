import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {authInjection} from '../lib/consolidation-r1/ui/auth-ui.mjs';
import {createInitializationTestRoute} from '../lib/consolidation-r1/initialization-test-route.mjs';
const id='b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7';
function browser({expiry=true,refreshFails=false,newTokenExpired=false,permission=false,network=false,localExpired=false}={}){
 const count={user:0,refresh:0,persist:0,headers:[]};
 const initial={access_token:'synthetic-old',refresh_token:'synthetic-refresh',expires_at:Math.floor(Date.now()/1000)+(localExpired?-1:3600),user:{id:'synthetic-user'}};
 const storage=new Map([['multiplan.auth.v1',JSON.stringify(initial)]]);
 const node={style:{},addEventListener(){}};
 const context=vm.createContext({Headers,URLSearchParams,Date,console:{log(){throw Error('unexpected log');},error(){throw Error('unexpected log');}},location:{hash:'',origin:'http://offline.invalid',pathname:'/',search:''},history:{replaceState(){}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{getElementById:()=>node},window:{fetch:async(url,init)=>{
  if(url==='/api/initialization-persistence-test'){count.persist++;count.headers.push(init.headers.get('authorization'));return new Response('{}');}
  if(url.endsWith('/auth/v1/user')){count.user++;if(network)throw Error('synthetic offline');const old=init.headers.authorization==='Bearer synthetic-old';return permission?new Response(JSON.stringify({message:'not allowed',code:'forbidden'}),{status:403}):(expiry&&old||newTokenExpired)?new Response(JSON.stringify({message:'JWT expired',code:'jwt_expired'}),{status:403}):new Response(JSON.stringify({id:'synthetic-user'}));}
  if(url.includes('/auth/v1/token')){count.refresh++;return refreshFails?new Response('{}',{status:400}):new Response(JSON.stringify({...initial,access_token:'synthetic-new',expires_at:Math.floor(Date.now()/1000)+3600}));}
  throw Error('unexpected endpoint');
 }}});
 vm.runInContext(authInjection().replace(/<script>|<\/script>/g,''),context);
 return {count,settle:async()=>{for(let i=0;i<20;i++)await Promise.resolve();},send:()=>context.window.fetch('/api/initialization-persistence-test',{method:'POST',body:JSON.stringify({initialization_id:id})})};
}
test('expired JWT403: one refresh, subsequent user validation, refreshed authorization',async()=>{const b=browser();await b.send();assert.equal(b.count.refresh,1);assert.ok(b.count.user>=2);assert.equal(b.count.persist,1);assert.deepEqual(b.count.headers,['Bearer synthetic-new']);});
test('refresh failure blocks initialization locally',async()=>{const b=browser({refreshFails:true});await assert.rejects(b.send());assert.equal(b.count.refresh,1);assert.equal(b.count.persist,0);});
test('permission403 does not refresh or initialize',async()=>{const b=browser({permission:true});await assert.rejects(b.send());assert.equal(b.count.refresh,0);assert.equal(b.count.persist,0);});
test('renewed token still rejected: no refresh loop or initialization',async()=>{const b=browser({newTokenExpired:true});await assert.rejects(b.send());assert.equal(b.count.refresh,1);assert.equal(b.count.persist,0);});
test('Auth network unavailable blocks initialization without refresh',async()=>{const b=browser({network:true});await assert.rejects(b.send());assert.equal(b.count.refresh,0);assert.equal(b.count.persist,0);});
test('local expiry and concurrent validation do not duplicate refresh',async()=>{const b=browser({localExpired:true});await Promise.all([b.send(),b.send()]);assert.equal(b.count.refresh,1);assert.equal(b.count.persist,2);});
test('page startup may validate Auth but never automatically initialize',async()=>{const b=browser();await b.settle();assert.equal(b.count.persist,0);});

function route(fetchImpl,logger){return createInitializationTestRoute({env:{MULTIPLAN_INITIALIZATION_TEST_ENABLED:'1',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_SYNTHETIC_SECRET'},readBody:async()=>JSON.stringify({initialization_id:id}),bearer:()=> 'Bearer SYNTHETIC_PRIVATE_TOKEN',json:(_,status,body)=>({status,body}),fetchImpl,logger});}
for(const code of ['ENOTFOUND','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UND_ERR_CONNECT_TIMEOUT'])test(`safe FETCH trace for ${code}`,async()=>{
 const logs=[];let calls=0;const error=Object.assign(new TypeError('SYNTHETIC_PRIVATE_MESSAGE'),{cause:{name:'Error',code},stack:'SYNTHETIC_PRIVATE_STACK'});
 const r=await route(async(_url,init)=>{calls++;assert.equal(init.signal instanceof AbortSignal,true);throw error;},(...args)=>logs.push(args))({method:'POST'},{});
 assert.equal(r.status,503);assert.equal(calls,1);assert.equal(logs[0][1].phase,'FETCH');assert.equal(logs[0][1].http_status,null);assert.equal(logs[0][1].cause_code,code);assert.ok(!JSON.stringify(logs).includes('SYNTHETIC_PRIVATE'));assert.ok(!JSON.stringify(logs).includes('sb_publishable'));assert.ok(!JSON.stringify(logs).includes(id));
});
test('TimeoutError safe code/name without arbitrary messages',async()=>{const logs=[];await route(async()=>{throw new DOMException('SYNTHETIC_PRIVATE','TimeoutError');},(...args)=>logs.push(args))({method:'POST'},{});assert.equal(logs[0][1].error_name,'TimeoutError');assert.ok(!JSON.stringify(logs).includes('SYNTHETIC_PRIVATE'));});
test('HTTP502 received then invalid JSON distinguished from FETCH',async()=>{const logs=[];const r=await route(async()=>new Response('<html>SYNTHETIC_PRIVATE</html>',{status:502}),(...args)=>logs.push(args))({method:'POST'},{});assert.equal(r.status,503);assert.equal(logs[0][1].phase,'RESPONSE_JSON');assert.equal(logs[0][1].http_status,502);assert.equal(logs[0][1].error_name,'SyntaxError');assert.ok(Number.isFinite(Date.parse(logs[0][1].timestamp)));assert.ok(logs[0][1].duration_ms>=0);assert.ok(!JSON.stringify(logs).includes('SYNTHETIC_PRIVATE'));});
test('unknown names/codes are redacted and logger failures preserve503',async()=>{const logs=[];const error={name:'SYNTHETIC_PRIVATE',code:'SYNTHETIC_PRIVATE',cause:{name:'SYNTHETIC_PRIVATE',code:'SYNTHETIC_PRIVATE'}};const r=await route(async()=>{throw error;},(...args)=>logs.push(args))({method:'POST'},{});assert.equal(r.status,503);assert.equal(logs[0][1].error_name,'REDACTED');assert.ok(!JSON.stringify(logs).includes('SYNTHETIC_PRIVATE'));const bad=await route(async()=>{throw error;},()=>{throw Error('logger failed');})({method:'POST'},{});assert.deepEqual(bad,r);});
test('OS outbound denial records AggregateError/EACCES safely without retry',async()=>{
 const logs=[];let calls=0;const cause=Object.assign(new AggregateError([Error('SYNTHETIC_PRIVATE')],'SYNTHETIC_PRIVATE'),{code:'EACCES'});
 const result=await route(async()=>{calls++;throw new TypeError('SYNTHETIC_PRIVATE',{cause});},(...args)=>logs.push(args))({method:'POST'},{});
 assert.equal(result.status,503);assert.equal(calls,1);assert.equal(logs[0][1].phase,'FETCH');assert.equal(logs[0][1].cause_name,'AggregateError');assert.equal(logs[0][1].cause_code,'EACCES');assert.equal(logs[0][1].http_status,null);assert.ok(!JSON.stringify(logs).includes('SYNTHETIC_PRIVATE'));
});
