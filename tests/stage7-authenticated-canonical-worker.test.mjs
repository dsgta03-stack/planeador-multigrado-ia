// Mock Auth and SQL contract tests only; NOT deployed v18 or real JWT evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createAuthenticatedCanonicalLabWorker} from '../scripts/stage7-authenticated-canonical-worker.mjs';
import {fixture} from './fixtures/stage-recovery-synthetic.mjs';
import {canonical,hash} from '../shadow/project-blueprint-v1/contracts.mjs';
const A='20000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002',run='30000000-0000-4000-8000-000000000001',attempt='40000000-0000-4000-8000-000000000001';
const ref='uttzuegoegquowakyfoh',versions={canonical_store:'POSTGRES_CANONICAL_V1',driver_contract:'SYNTHETIC_WORKER_TEST'},codeVersion='a'.repeat(64);
function setup(owner=A){
 let row=null,actor=owner,authStatus=200,lost=false,roleBad=false,bundle=null,failCommit=false;
 const sources=structuredClone(fixture().src),events=[],claims=[];let queue=Promise.resolve();
 const db={project_ref:ref,transaction(fn){const promise=queue.then(async()=>{events.push('BEGIN');const prior=row;try{const result=await fn({query:async(sql,args)=>{
  events.push(sql.startsWith('SELECT json_build_object')?'RPC':sql.startsWith('SET')?'ROLE':'QUERY');
  if(sql.startsWith('SET LOCAL'))return [];
  if(sql.includes('FROM pg_roles'))return [{role:'multiplan_recovery_executor',login:'lab_worker_login',rolsuper:roleBad,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,can_set_owner:false}];
  if(sql.includes('set_config')){claims.push(JSON.parse(args[1]));return [];}
  if(sql.includes('.put_canonical_context(')){
   const values=[...sql.matchAll(/decode\('([a-f0-9]+)'/g)].map(x=>Buffer.from(x[1],'hex').toString());const next={payload:values[0],payload_sha256:values[1]};
   if(row&&row.payload!==next.payload)throw Error('CANONICAL_CONTEXT_IMMUTABLE');row=next;return [{lab_result:row}];
  }
  if(sql.includes('.read_canonical_context('))return [{lab_result:row}];
  if(sql.includes('.read_bundle('))return [{lab_result:structuredClone(bundle)}];
  throw Error('UNEXPECTED_SQL');
 }});if(failCommit)throw Error('SYNTHETIC_COMMIT_FAILED');events.push('COMMIT');if(lost){lost=false;throw Object.assign(Error('lost'),{committed:true});}return result;}catch(e){if(!e.committed){row=prior;events.push('ROLLBACK');}throw e;}});queue=promise.catch(()=>{});return promise;}};
 const options={enabled:true,target:{project_ref:ref,url:`https://${ref}.supabase.co`,database_host:`db.${ref}.supabase.co`,sslmode:'verify-full',authorized_isolated:true},publishableKey:'sb_publishable_mock',versions,codeVersion,expectedLoginRole:'lab_worker_login',database:db,loadOriginalSources:async()=>sources,fetchImpl:async url=>{events.push('AUTH');if(authStatus!==200)return Response.json({},{status:authStatus});return url.includes('/auth/v1/user')?Response.json({id:actor}):Response.json(actor===owner?[{run_id:run,user_id:owner}]:[]);}};
 const handler=createAuthenticatedCanonicalLabWorker(options);
 const request=(operation='put_canonical_context',extra={},withAuth=true)=>new Request('https://local.invalid/lab',{method:'POST',headers:withAuth?{authorization:'Bearer MOCK_SESSION_NOT_A_JWT'}:{},body:JSON.stringify({operation,run_id:run,attempt_id:attempt,...extra})});
 const call=async(...args)=>{const response=await handler(request(...args));events.push('HTTP_'+response.status);return {status:response.status,body:await response.json()};};
 const makeBundle=(state='UNKNOWN')=>{
  const context=JSON.parse(row.payload),id='sessiongraph-review-methodology-synthetic',input_hash='b'.repeat(64);
  const bindings={owner:A,run_id:run,attempt_id:attempt,canonical_context_hash:hash(context),sources_hash:hash(sources),versions,code_version:codeVersion};
  const d={version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings,sources,stages:{},review_state:{data:{families:{METHODOLOGY:{request_id:id,input_hash,status:'PENDING'}}}},provider_operations:{[id]:{request_id:id,operation_id:id,family:'METHODOLOGY',input_hash,state}},final:null};
  const payload=JSON.stringify({data:d,digest:hash(d)});
  bundle={bundle_version:'RECOVERY_BUNDLE_V1',owner_id:A,run_id:run,attempt_id:attempt,canonical:row,checkpoint:{payload,payload_sha256:createHash('sha256').update(payload).digest('hex'),revision:1,bindings,versions:{checkpoint_version:d.version,code_version:codeVersion,canonical_versions:versions}},operations:[{attempt_id:attempt,request_id:id,input_hash,family:'METHODOLOGY',code_version:codeVersion,registered_revision:1}]};return bundle;
 };
 return {options,events,claims,sources,handler,request,call,makeBundle,getRow:()=>row,setActor:x=>actor=x,setAuthStatus:x=>authStatus=x,setRoleBad:()=>roleBad=true,setLost:()=>lost=true,setFailCommit:()=>failCommit=true};
}
test('disabled handler does not read Auth or DB',async()=>{const s=setup(),h=createAuthenticatedCanonicalLabWorker({...s.options,enabled:false});assert.equal((await h(s.request())).status,404);assert.deepEqual(s.events,[]);});
test('valid Auth and owned run write exact original sources and wait for COMMIT',async()=>{const s=setup(),r=await s.call();assert.equal(r.status,200);assert.deepEqual(JSON.parse(s.getRow().payload).sources,s.sources);assert.deepEqual(s.claims,[{sub:A}]);assert.ok(s.events.indexOf('COMMIT')<s.events.indexOf('HTTP_200'));assert.equal(r.body.publication_authorized,false);assert.ok(!JSON.stringify(r.body).includes('pda_official'));});
test('browser owner, sources and generation actions are rejected without SQL',async()=>{for(const extra of [{owner:B},{user_id:B},{sources:{}},{operation:'GENERATE'},{operation:'publish_checkpoint'}]){const s=setup();assert.equal((await s.call('put_canonical_context',extra)).status,400);assert.ok(s.events.every(e=>e.startsWith('HTTP_')));}});
test('missing, invalid and expired JWT never reach SQL',async()=>{for(const status of [401,403]){const s=setup();s.setAuthStatus(status);assert.equal((await s.call()).status,status);assert.ok(!s.events.includes('BEGIN'));}const s=setup();assert.equal((await s.call('put_canonical_context',{},false)).status,401);assert.deepEqual(s.events,['HTTP_401']);});
test('teacher B cannot access teacher A run',async()=>{const s=setup();await s.call();s.setActor(B);const n=s.events.filter(x=>x==='BEGIN').length;assert.equal((await s.call('read_canonical_context')).status,404);assert.equal(s.events.filter(x=>x==='BEGIN').length,n);});
test('teacher B can persist and read its own server-owned context',async()=>{const s=setup(B);assert.equal((await s.call()).status,200);assert.equal((await s.call('read_canonical_context')).status,200);assert.equal(JSON.parse(s.getRow().payload).owner,B);assert.ok(s.claims.every(c=>c.sub===B));});
test('unsafe database role rolls back before claims and RPC',async()=>{const s=setup();s.setRoleBad();assert.equal((await s.call()).body.code,'LAB_RESTRICTED_ROLE_REQUIRED');assert.deepEqual(s.claims,[]);assert.ok(!s.events.includes('RPC'));assert.equal(s.getRow(),null);});
test('two concurrent initial writes share immutable result; different server context conflicts',async()=>{const s=setup(),rs=await Promise.all([s.call(),s.call()]);assert.ok(rs.every(x=>x.status===200));assert.equal(rs[0].body.context_hash,rs[1].body.context_hash);s.sources.methodology.methodology_decision_id='50000000-0000-4000-8000-000000000001';assert.equal((await s.call()).body.code,'CANONICAL_CONTEXT_IMMUTABLE');});
test('missing original sources cannot be rebuilt from request or checkpoint',async()=>{const s=setup(),h=createAuthenticatedCanonicalLabWorker({...s.options,loadOriginalSources:async()=>null});assert.equal((await h(s.request())).status,409);assert.equal(s.getRow(),null);});
test('read canonical validates hashes and versions without publishing',async()=>{const s=setup();await s.call();assert.equal((await s.call('read_canonical_context')).status,200);s.getRow().payload+=' ';assert.equal((await s.call('read_canonical_context')).status,409);});
test('UNKNOWN and SENT/PENDING bundles stay blocked and never authorize execution',async()=>{for(const state of ['UNKNOWN','SENT','RESERVED']){const s=setup();await s.call();s.makeBundle(state);const r=await s.call('read_bundle');assert.equal(r.body.code,'LAB_EVIDENCE_BLOCKED');assert.equal(r.body.unresolved[0].state,state);for(const key of ['recovery_authorized','generation_authorized','publication_authorized'])assert.equal(r.body[key],false);}});
test('bundle version mismatch rejects',async()=>{const s=setup();await s.call();s.makeBundle().checkpoint.versions.canonical_versions={canonical_store:'wrong'};assert.equal((await s.call('read_bundle')).status,409);});
test('revision zero does not invent a checkpoint or authorize recovery',async()=>{const s=setup();const h=createAuthenticatedCanonicalLabWorker({...s.options,database:{project_ref:ref,transaction:async()=>{throw Error('RECOVERY_CHECKPOINT_NOT_PERSISTED');}}});const r=await h(s.request('read_bundle'));assert.equal(r.status,409);assert.deepEqual(await r.json(),{code:'RECOVERY_CHECKPOINT_NOT_PERSISTED'});});
test('lost response after COMMIT is read back with same IDs; failed COMMIT is not success',async()=>{const s=setup();s.setLost();assert.equal((await s.call()).status,503);const saved=s.getRow().payload;const r=await s.call('read_canonical_context');assert.equal(r.status,200);assert.equal(r.body.attempt_id,attempt);assert.equal(s.getRow().payload,saved);const b=setup();b.setFailCommit();assert.equal((await b.call()).status,503);assert.equal(b.getRow(),null);});
test('production target rejected before Auth; secrets never enter output or logs',async()=>{const s=setup(),h=createAuthenticatedCanonicalLabWorker({...s.options,target:{...s.options.target,project_ref:'dvcrwzxznuqongutnifn'}});const r=await h(s.request());assert.equal(r.status,503);assert.deepEqual(s.events,[]);assert.ok(!(await r.text()).includes('MOCK_SESSION'));});
test('arbitrary errors are redacted and no secrets are logged',async()=>{const s=setup(),logs=[],old=console.error;console.error=(...x)=>logs.push(x);try{const h=createAuthenticatedCanonicalLabWorker({...s.options,database:{project_ref:ref,transaction:async()=>{throw Error('SECRET_CANARY_FROM_DRIVER');}}});const r=await h(s.request());assert.equal(r.status,503);assert.ok(!(await r.text()).includes('SECRET_CANARY'));assert.deepEqual(logs,[]);}finally{console.error=old;}});
