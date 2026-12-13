import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {sources} from '../shadow/project-blueprint-v1/fixtures/build.mjs';
import {canonical,hash,sourceBinding} from '../shadow/project-blueprint-v1/contracts.mjs';
import {createR5PrivateBundleTransport,createR5PrivateResumeScopeFactory,R5_PRIVATE_BUNDLE_ENDPOINT} from '../shadow/pipeline-v1/r5-private-bundle-transport.mjs';
import {verifyR5CoordinatorRequest} from '../supabase/functions/_shared/r5-coordinator-auth.mjs';
import {validateLabPostgresRecoveryBundle} from '../shadow/pipeline-v1/lab-postgres-canonical-context.mjs';

const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',run='11111111-1111-4111-8111-111111111111',attempt='22222222-2222-4222-8222-222222222222';
const key=randomBytes(32).toString('base64url'),authorization=`Bearer ${'synthetic-teacher-session-'.repeat(3)}`;
const versions={canonical_store:'POSTGRES_CANONICAL_V1',fixture:'R5_PRIVATE_BUNDLE_TEST_V1'},codeVersion='a'.repeat(64),src=sources({grades:[1,2,3,4,5,6],selectedGrades:[5,6],method:'abp'});
const context={context_version:'CANONICAL_RECOVERY_CONTEXT_V1',context_id:hash({owner,run_id:run}),owner,run_id:run,versions,code_version:codeVersion,sources:src,sources_hash:hash(src),source_bindings:sourceBinding(src)};
const bindings={owner,run_id:run,attempt_id:attempt,canonical_context_hash:hash(context),sources_hash:hash(src),versions,code_version:codeVersion};
const data={bindings,sources:src,stages:{},review_state:{data:{families:{}}},provider_operations:{}};
const checkpoint={data,digest:hash(data)},serialized=canonical(checkpoint);
const rawSha=text=>createHash('sha256').update(text).digest('hex');
const bundle={bundle_version:'RECOVERY_BUNDLE_V1',owner_id:owner,run_id:run,attempt_id:attempt,revision:4,
 canonical:{payload:canonical(context),payload_sha256:hash(context)},
 checkpoint:{payload:serialized,payload_sha256:rawSha(serialized),digest:checkpoint.digest,bindings,versions:{checkpoint_version:'PIPELINE_STAGE_CHECKPOINT_V1',code_version:codeVersion,canonical_versions:versions},revision:4},operations:[]};

test('private bundle transport signs a bounded server request and returns only a complete validated bundle',async()=>{
 const transport=createR5PrivateBundleTransport({coordinatorKey:key,fetchImpl:async(url,init)=>{
  const request=new Request(url,init),raw=await request.clone().text();
  const proof=await verifyR5CoordinatorRequest({request,rawBody:raw,key});
  assert.ok(proof?.nonce);assert.equal(request.headers.get('authorization'),authorization);
  assert.deepEqual(JSON.parse(raw),{operation:'read_bundle',run_id:run,attempt_id:attempt,delivery:'coordinator'});
  return Response.json({code:'LAB_PRIVATE_BUNDLE',private_bundle:bundle},{headers:{'cache-control':'no-store'}});
 }});
 const received=await transport.readBundle({authorization,run_id:run,attempt_id:attempt,owner});
 const validated=validateLabPostgresRecoveryBundle(received,run,attempt);
 assert.equal(received.bundle_version,'RECOVERY_BUNDLE_V1');assert.equal(validated.context.digest,hash(context));assert.equal(validated.checkpoint.digest,checkpoint.digest);assert.equal(validated.revision,4);
});

test('canonical context write sends actual context only inside the signed coordinator delivery and verifies receipt hashes',async()=>{
 let captured;
 const transport=createR5PrivateBundleTransport({coordinatorKey:key,fetchImpl:async(url,init)=>{
  const request=new Request(url,init),raw=await request.clone().text();
  const proof=await verifyR5CoordinatorRequest({request,rawBody:raw,key});
  assert.ok(proof?.nonce);assert.equal(request.headers.get('authorization'),authorization);
  captured=JSON.parse(raw);
  assert.deepEqual(Object.keys(captured).sort(),['attempt_id','context','delivery','operation','run_id']);
  assert.deepEqual(captured,{operation:'put_canonical_context',run_id:run,attempt_id:attempt,delivery:'coordinator',context});
  return Response.json({code:'LAB_PRIVATE_BUNDLE',operation:'put_canonical_context',owner_id:owner,run_id:run,attempt_id:attempt,context_hash:hash(context),sources_hash:context.sources_hash},{headers:{'cache-control':'no-store'}});
 }});
 const receipt=await transport.putCanonicalContext({authorization,owner,run_id:run,attempt_id:attempt,context});
 assert.deepEqual(captured,{operation:'put_canonical_context',run_id:run,attempt_id:attempt,delivery:'coordinator',context});
 assert.equal(receipt.context_hash,hash(context));assert.equal(receipt.sources_hash,context.sources_hash);
});

test('canonical worker request-contract rejection is preserved as a safe diagnostic',async()=>{
 const transport=createR5PrivateBundleTransport({coordinatorKey:key,fetchImpl:async()=>Response.json({code:'LAB_REQUEST_INVALID'},{status:400})});
 await assert.rejects(transport.putCanonicalContext({authorization,owner,run_id:run,attempt_id:attempt,context}),error=>error.code==='R5_PRIVATE_BUNDLE_CONTRACT_REJECTED'&&error.status===400);
});

test('private bundle transport fails closed on wrong target, invalid response, missing auth, or metadata-only response',async()=>{
 assert.throws(()=>createR5PrivateBundleTransport({endpoint:'https://production.invalid/functions/v1/multiplan-stage7-worker-canonical-r5-lab',coordinatorKey:key}),/R5_PRIVATE_TRANSPORT_CONFIGURATION_INVALID/);
 const noStore=createR5PrivateBundleTransport({coordinatorKey:key,fetchImpl:async()=>Response.json({code:'LAB_PRIVATE_BUNDLE',private_bundle:bundle})});
 await assert.rejects(noStore.readBundle({authorization,run_id:run,attempt_id:attempt,owner}),/R5_PRIVATE_BUNDLE_CACHE_POLICY_INVALID/);
 const metadata=createR5PrivateBundleTransport({coordinatorKey:key,fetchImpl:async()=>Response.json({code:'LAB_PRIVATE_BUNDLE',private_bundle:{run_id:run,attempt_id:attempt,owner_id:owner}} ,{headers:{'cache-control':'no-store'}})});
 await assert.rejects(metadata.readBundle({authorization,run_id:run,attempt_id:attempt,owner}),/RECOVERY_BUNDLE_INVALID/);
 await assert.rejects(metadata.readBundle({run_id:run,attempt_id:attempt,owner}),/R5_PRIVATE_TRANSPORT_SCOPE_REQUIRED/);
});

test('private scope factory wires transport into the existing coordinator without returning bundle to a public route',async()=>{
 let receivedIdentity;
 const readBundle=async()=>bundle;
 const openCheckpointScope=async identity=>{receivedIdentity=identity;return {transport:async()=>{},store:{exclusive:async fn=>fn({read:async()=>null})},drivers:{}};};
 const factory=createR5PrivateResumeScopeFactory({bundleTransport:{readBundle},openCheckpointScope});
 const scope=await factory({owner,run_id:run,attempt_id:attempt,authorization});
 const verified=await scope.readBundle({owner,run_id:run,attempt_id:attempt,authorization,run_id:run,attempt_id:attempt});
 assert.equal(receivedIdentity.authorization,authorization);assert.equal(validateLabPostgresRecoveryBundle(verified,run,attempt).checkpoint.digest,checkpoint.digest);assert.equal(scope.publicResult,undefined);
});
