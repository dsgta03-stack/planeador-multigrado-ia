// LAB-only state harness. No SQL from the request, no provider call, no gate PASS.
import {Buffer} from 'node:buffer';
import {createHash,randomUUID} from 'node:crypto';
import {canonical,hash,assertContract,constraintsHash,snapshotHash,sourceBinding} from './vendor/contracts.mjs';
import {verifyLabRunOwner} from './auth-owner.mjs';
const LAB='uttzuegoegquowakyfoh',LOGIN='multiplan_stage7_checkpoint_login',ROLE='multiplan_recovery_checkpoint_executor';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const UUID_V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ALLOWED=new Set(['create_stage_attempt','acquire','append_stage_state','read_state','read_stage_attempt']);
const reply=(status,code,data={})=>Response.json({code,...data},{status,headers:{'cache-control':'no-store'}});
const fail=code=>{throw Object.assign(Error(code),{code});};
const textSql=s=>`convert_from(decode('${Buffer.from(s,'utf8').toString('hex')}','hex'),'UTF8')`;
const jsonSql=v=>`${textSql(canonical(v))}::jsonb`;
const rawSha=s=>createHash('sha256').update(s,'utf8').digest('hex');
function rpc(name,args){if(!ALLOWED.has(name))fail('LAB_RPC_NOT_ALLOWED');return `SELECT json_build_object('lab_result',multiplan_recovery_isolated.${name}(${args.join(',')}));`;}
function result(rows){
 if(!Array.isArray(rows)||rows.length!==1||!rows[0]||typeof rows[0]!=='object')fail('LAB_DATABASE_RESPONSE_INVALID');
 const row=rows[0];
 // PostgreSQL names SELECT json_build_object(...) as "json_build_object".
 // Test adapters historically returned the inner alias directly, so accept
 // both exact driver shapes while rejecting any ambiguous/multi-column row.
 if(Object.hasOwn(row,'lab_result'))return row.lab_result;
 if(Object.keys(row).length===1&&row.json_build_object&&typeof row.json_build_object==='object'&&Object.hasOwn(row.json_build_object,'lab_result'))return row.json_build_object.lab_result;
 fail('LAB_DATABASE_RESPONSE_INVALID');
}
function validSeed(seed,identity,attempt){
 if(!seed||seed.owner!==identity.owner||seed.run_id!==identity.run_id||seed.attempt_id!==attempt||!seed.sources||!seed.bindings||!seed.versions)fail('LAB_SEED_UNAVAILABLE');
 if(seed.bindings.owner!==identity.owner||seed.bindings.run_id!==identity.run_id||seed.bindings.attempt_id!==attempt||seed.bindings.sources_hash!==hash(seed.sources)||! /^[a-f0-9]{64}$/.test(seed.bindings.canonical_context_hash??'')||seed.bindings.versions?.canonical_store!=='POSTGRES_CANONICAL_V1'||seed.versions.checkpoint_version!=='PIPELINE_STAGE_CHECKPOINT_V1'||seed.versions.code_version!==seed.bindings.code_version||hash(seed.versions.canonical_versions)!==hash(seed.bindings.versions)||! /^[a-f0-9]{64}$/.test(seed.bindings.code_version??''))fail('LAB_SEED_BINDING_INVALID');
 const reviewId=/^sessiongraph-review-methodology-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
 if(!reviewId.test(seed.request_id??'')||!reviewId.test(seed.alternate_request_id??'')||seed.request_id===seed.alternate_request_id||! /^[a-f0-9]{64}$/.test(seed.input_hash??'')||! /^[a-f0-9]{64}$/.test(seed.request_hash??'')||seed.bindings.critical_input_hash!==seed.input_hash)fail('LAB_SEED_BINDING_INVALID');
 return seed;
}
function deterministicUuid(value){
 const bytes=Buffer.from(createHash('sha256').update(canonical(value),'utf8').digest().subarray(0,16));
 bytes[6]=(bytes[6]&0x0f)|0x50;bytes[8]=(bytes[8]&0x3f)|0x80;
 const h=bytes.toString('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function dynamicOperation(identity,attempt,checkpoint){
 const descriptor={contract:'R5_DYNAMIC_CONTINUATION_V1',family:'METHODOLOGY',run_id:identity.run_id,attempt_id:attempt,graph_id:checkpoint.graph_id,sources_hash:hash(checkpoint.sources),bindings_hash:hash(checkpoint.bindings),versions_hash:hash(checkpoint.bindings.versions)};
 const inputHash=hash(descriptor),requestId=deterministicUuid({descriptor,initialization_request_id:checkpoint.initialization.request_id});
 return {descriptor,input_hash:inputHash,request_id:requestId,request_hash:hash({contract:'R5_CHECKPOINT_RESERVATION_ONLY_V1',request_id:requestId,input_hash:inputHash,descriptor}),alternate_request_id:deterministicUuid({request_id:requestId,attempt_id:attempt,supersedes_probe:true}),version:'R5_DYNAMIC_RESERVATION_ONLY_V1'};
}
function durableDynamicSeed(identity,attempt,meta,state){
 if(!meta||meta.owner_id!==identity.owner||meta.run_id!==identity.run_id||meta.attempt_id!==attempt)fail('LAB_ATTEMPT_BINDING_CONFLICT');
 if(!state?.payload||rawSha(state.payload)!==state.payload_sha256)fail('CHECKPOINT_DIGEST_MISMATCH');
 let envelope,checkpoint;try{envelope=JSON.parse(state.payload);checkpoint=envelope?.data;}catch{fail('CHECKPOINT_INVALID');}
 if(!checkpoint||envelope.digest!==hash(checkpoint)||checkpoint.version!=='PIPELINE_STAGE_CHECKPOINT_V1'||!checkpoint.bindings||!checkpoint.sources||!checkpoint.initialization)fail('LAB_DYNAMIC_ATTEMPT_REQUIRED');
 const allowedCheckpointKeys=['bindings','final','graph_id','initialization','provider_operations','review_state','sources','stages','version'];
 if(Object.keys(checkpoint).some(k=>!allowedCheckpointKeys.includes(k)))fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
 const b=checkpoint.bindings,init=checkpoint.initialization,outerVersions={checkpoint_version:checkpoint.version,code_version:b.code_version,canonical_versions:b.versions};
 const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(b.owner!==identity.owner||b.run_id!==identity.run_id||b.attempt_id!==attempt||meta.bindings==null||hash(meta.bindings)!==hash(b)||hash(meta.versions)!==hash(outerVersions)||meta.sources_hash!==hash(checkpoint.sources)||b.sources_hash!==hash(checkpoint.sources)||b.canonical_context_hash==null||!sha(b.canonical_context_hash)||!sha(b.code_version)||!sha(b.execution_options_hash)||Number(meta.revision)!==Number(state.revision)||hash(state.bindings)!==hash(b)||hash(state.versions)!==hash(outerVersions))fail('LAB_DYNAMIC_BINDING_INVALID');
 if(checkpoint.initialization.version!=='R5_INITIAL_ATTEMPT_V1'||init.attempt_id!==attempt||!UUID_V4.test(init.request_id??'')||!sha(init.request_hash)||init.sources_hash!==hash(checkpoint.sources)||init.input_hash!==hash({run_id:identity.run_id,request_hash:init.request_hash,sources_hash:hash(checkpoint.sources),versions:b.versions}))fail('LAB_DYNAMIC_BINDING_INVALID');
 for(const [name,key] of [['TeacherConstraintsV1','constraints'],['CurriculumSnapshotV1','curriculum'],['MethodologyDecisionV1','methodology']])assertContract(name,checkpoint.sources[key]);
 if(!checkpoint.stages||Object.keys(checkpoint.stages).length!==0||checkpoint.final!==null||!(checkpoint.review_state===null||checkpoint.review_state?.data?.families?.METHODOLOGY))fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
 if(checkpoint.sources.constraints?.constraints_hash!==constraintsHash(checkpoint.sources.constraints)||checkpoint.sources.curriculum?.snapshot_hash!==snapshotHash(checkpoint.sources.curriculum)||hash(checkpoint.source_bindings??sourceBinding(checkpoint.sources))!==hash(sourceBinding(checkpoint.sources)))fail('LAB_DYNAMIC_BINDING_INVALID');
 const op=dynamicOperation(identity,attempt,checkpoint),ops=checkpoint.provider_operations??{};
 if(!ops||typeof ops!=='object'||Array.isArray(ops)||Object.keys(ops).some(id=>id!==op.request_id))fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
 const saved=ops[op.request_id];
 if(saved&&(Object.keys(saved).some(k=>!['operation_id','request_id','contract','family','version','input_hash','request_hash','state','result'].includes(k))||saved.operation_id!==op.request_id||saved.request_id!==op.request_id||saved.contract!=='PROVIDER_OPERATION_V1'||saved.family!=='METHODOLOGY'||saved.version!==op.version||saved.input_hash!==op.input_hash||saved.request_hash!==op.request_hash||!['RESERVED','SENT','UNKNOWN'].includes(saved.state)||saved.result!==null))fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
 const family=checkpoint.review_state?.data?.families?.METHODOLOGY;
 if(family&&(Object.keys(checkpoint.review_state).join(',')!=='data'||Object.keys(checkpoint.review_state.data??{}).join(',')!=='families'||Object.keys(checkpoint.review_state.data.families??{}).join(',')!=='METHODOLOGY'||Object.keys(family).sort().join(',')!=='code_version,focus,input_hash,request_id,status'||family.focus!=='METHODOLOGY'||family.code_version!==b.code_version||family.input_hash!==op.input_hash||family.request_id!==op.request_id||family.status!=='PENDING'))fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
 if(Boolean(saved)!==Boolean(family))fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
 return {owner:identity.owner,run_id:identity.run_id,attempt_id:attempt,sources:checkpoint.sources,bindings:b,versions:outerVersions,request_id:op.request_id,alternate_request_id:op.alternate_request_id,input_hash:op.input_hash,request_hash:op.request_hash,graph_id:checkpoint.graph_id,dynamic:true,durable_checkpoint:checkpoint,operation:op};
}
function reserveDynamicMethodology(seed,prior){
 const doc=structuredClone(prior),op=seed.operation;
 if(doc.provider_operations?.[op.request_id])return doc;
 if(doc.initialization?.version!=='R5_INITIAL_ATTEMPT_V1'||Object.keys(doc.stages??{}).length!==0||doc.review_state!==null||doc.final!==null||Object.keys(doc.provider_operations??{}).length!==0)fail('LAB_DYNAMIC_TRANSITION_DENIED');
 doc.review_state={data:{families:{METHODOLOGY:{focus:'METHODOLOGY',code_version:seed.bindings.code_version,input_hash:op.input_hash,request_id:op.request_id,status:'PENDING'}}}};
 doc.provider_operations={[op.request_id]:{operation_id:op.request_id,request_id:op.request_id,contract:'PROVIDER_OPERATION_V1',family:'METHODOLOGY',version:op.version,input_hash:op.input_hash,request_hash:op.request_hash,state:'RESERVED',result:null}};
 return doc;
}
function validateDynamicInitialization(body,identity){
 const {canonical_context:context,checkpoint}=body;
 const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(!context||context.context_version!=='CANONICAL_RECOVERY_CONTEXT_V1'||context.owner!==identity.owner||context.run_id!==identity.run_id||context.context_id!==hash({owner:identity.owner,run_id:identity.run_id})||!context.versions||context.versions.canonical_store!=='POSTGRES_CANONICAL_V1'||!sha(context.code_version))fail('LAB_DYNAMIC_BINDING_INVALID');
 const sources=context.sources;
 if(!sources||Object.keys(sources).sort().join(',')!=='constraints,curriculum,methodology')fail('LAB_DYNAMIC_BINDING_INVALID');
 for(const [name,key] of [['TeacherConstraintsV1','constraints'],['CurriculumSnapshotV1','curriculum'],['MethodologyDecisionV1','methodology']])assertContract(name,sources[key]);
 if(context.sources_hash!==hash(sources)||sources.constraints.constraints_hash!==constraintsHash(sources.constraints)||sources.curriculum.snapshot_hash!==snapshotHash(sources.curriculum)||hash(context.source_bindings)!==hash(sourceBinding(sources)))fail('LAB_DYNAMIC_BINDING_INVALID');
 if(!checkpoint||Object.keys(checkpoint).sort().join(',')!=='bindings,final,graph_id,initialization,review_state,sources,stages,version'||checkpoint.version!=='PIPELINE_STAGE_CHECKPOINT_V1'||checkpoint.review_state!==null||checkpoint.final!==null||Object.keys(checkpoint.stages??{}).length!==0||Object.keys(checkpoint.sources??{}).length===0||hash(checkpoint.sources)!==hash(sources))fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
 const b=checkpoint.bindings,init=checkpoint.initialization;
 if(!b||b.owner!==identity.owner||b.run_id!==identity.run_id||b.attempt_id!==body.attempt_id||b.sources_hash!==hash(sources)||b.canonical_context_hash!==hash(context)||hash(b.versions)!==hash(context.versions)||b.code_version!==context.code_version||!sha(b.execution_options_hash)||!UUID.test(checkpoint.graph_id??''))fail('LAB_DYNAMIC_BINDING_INVALID');
 const requestId=body.request_id;
 if(!UUID_V4.test(requestId??'')||init?.version!=='R5_INITIAL_ATTEMPT_V1'||init.request_id!==requestId||init.attempt_id!==body.attempt_id||init.sources_hash!==hash(sources)||!sha(init.request_hash)||init.input_hash!==hash({run_id:identity.run_id,request_hash:init.request_hash,sources_hash:hash(sources),versions:context.versions}))fail('LAB_DYNAMIC_BINDING_INVALID');
 return {sources,bindings:b,versions:{checkpoint_version:checkpoint.version,code_version:context.code_version,canonical_versions:context.versions},checkpoint};
}
function initialState(seed){
 const family={focus:'METHODOLOGY',code_version:seed.bindings.code_version,input_hash:seed.input_hash,request_id:seed.request_id,status:'PENDING'};
 return {version:'PIPELINE_STAGE_CHECKPOINT_V1',bindings:seed.bindings,sources:seed.sources,graph_id:seed.graph_id??`r5-lab-${seed.attempt_id}`,stages:{},review_state:{data:{families:{METHODOLOGY:family}}},provider_operations:{[seed.request_id]:{operation_id:seed.request_id,request_id:seed.request_id,contract:'PROVIDER_OPERATION_V1',family:'METHODOLOGY',version:'R5_LAB_TEST_V1',input_hash:seed.input_hash,request_hash:seed.request_hash,state:'RESERVED',result:null}},final:null};
}
function nextState(seed,prior,state){
 const doc=prior?structuredClone(prior):initialState(seed),op=doc.provider_operations[seed.request_id];
 if(state==='RESERVED'&&!prior)return doc;
 if(op?.state==='RESERVED'&&state==='SENT'||op?.state==='SENT'&&state==='UNKNOWN'){op.state=state;return doc;}
 fail('LAB_OPERATION_TRANSITION_DENIED');
}
function summarize(state){
 if(!state)return {revision:0,finished:false,resumable:false,blocked:true,unresolved:[]};
 let data=null;if(state.payload){if(rawSha(state.payload)!==state.payload_sha256)fail('CHECKPOINT_DIGEST_MISMATCH');try{data=JSON.parse(state.payload).data;}catch{fail('CHECKPOINT_INVALID');}}
 const unresolved=Object.values(data?.provider_operations??{}).filter(x=>!['COMPLETED','FAILED'].includes(x.state)).map(x=>({request_id:x.request_id,state:x.state}));
 return {revision:Number(state.revision),finished:state.finished===true,resumable:state.resumable===true,checkpoint_sha256:state.payload?state.payload_sha256:null,unresolved,blocked:unresolved.length>0};
}
function windowEnabled(env,now=Date.now()){
 if(env.enabled!=='1')return false;
 if(env.persistent===true)return true;
 if(env.startsAt==null||env.expiresAt==null)return false;
 const z=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/;
 if(!z.test(env.startsAt)||!z.test(env.expiresAt))return false;
 const start=Date.parse(env.startsAt),end=Date.parse(env.expiresAt);return Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end-start<=600000&&now>=start&&now<end;
}
export function createStage7CheckpointHarness({enabled=false,target,publishableKey,fetchImpl=fetch,database,loadSeed,ackLossProbeEnabled=false,window={},verifyCoordinatorRequest,assertAdmission,onSafeFailure=()=>{}}={}){
 if(!enabled||!windowEnabled({enabled:window.enabled,persistent:window.persistent===true,startsAt:window.startsAt,expiresAt:window.expiresAt}))return async()=>reply(404,'LAB_CHECKPOINT_HARNESS_DISABLED');
 if(target?.project_ref!==LAB||database?.project_ref!==LAB||typeof database?.transaction!=='function'||typeof loadSeed!=='function'||typeof ackLossProbeEnabled!=='boolean')fail('LAB_CONFIGURATION_REQUIRED');
 return async request=>{
  if(request.method!=='POST')return reply(405,'LAB_METHOD_NOT_ALLOWED');
  let body,raw;try{raw=await request.text();if(raw.length>8_500_000)return reply(413,'LAB_REQUEST_INVALID');body=JSON.parse(raw);}catch{return reply(400,'LAB_REQUEST_INVALID');}
  const common=['operation','run_id','attempt_id'],lease=['holder_id','fence','revision'];
  const fields={create_stage_attempt:common,read_state:common,acquire:common,append_stage_state:[...common,...lease,'state','drop_ack'],append_alternate_request_probe:[...common,...lease],continue_dynamic_attempt:['operation','delivery','run_id','attempt_id','drop_ack'],initialize_stage_attempt:['operation','delivery','run_id','attempt_id','request_id','canonical_context','checkpoint']};
  if(!body||Array.isArray(body)||!fields[body.operation]||Object.keys(body).some(k=>!fields[body.operation].includes(k))||!UUID.test(body.run_id??'')||!UUID.test(body.attempt_id??''))return reply(400,'LAB_REQUEST_INVALID');
  if(['initialize_stage_attempt','continue_dynamic_attempt'].includes(body.operation)&&(body.delivery!=='coordinator'||body.operation==='initialize_stage_attempt'&&!UUID.test(body.request_id??'')||typeof verifyCoordinatorRequest!=='function'))return reply(403,'LAB_COORDINATOR_AUTH_REQUIRED');
  let coordinatorProof=null;
  if(['initialize_stage_attempt','continue_dynamic_attempt'].includes(body.operation)){
   coordinatorProof=await verifyCoordinatorRequest({request,rawBody:raw});
   if(!coordinatorProof?.nonce)return reply(403,'LAB_COORDINATOR_AUTH_REQUIRED');
  }
  if(['append_stage_state','append_alternate_request_probe'].includes(body.operation)&&(!UUID.test(body.holder_id??'')||!Number.isSafeInteger(body.fence)||body.fence<1||!Number.isSafeInteger(body.revision)||body.revision<0))return reply(400,'LAB_REQUEST_INVALID');
  if(body.operation==='append_stage_state'&&(!['RESERVED','SENT','UNKNOWN'].includes(body.state)||body.drop_ack!==undefined&&typeof body.drop_ack!=='boolean'))return reply(400,'LAB_REQUEST_INVALID');
  if(body.operation==='continue_dynamic_attempt'&&body.drop_ack!==undefined&&typeof body.drop_ack!=='boolean')return reply(400,'LAB_REQUEST_INVALID');
  if(['append_stage_state','continue_dynamic_attempt'].includes(body.operation)&&body.drop_ack===true&&!ackLossProbeEnabled)return reply(404,'LAB_ACK_LOSS_PROBE_DISABLED');
  try{
   const identity=await verifyLabRunOwner({authorization:request.headers.get('authorization'),runId:body.run_id,publishableKey,fetchImpl});
   await assertAdmission?.(identity);
   const configuredSeed=['initialize_stage_attempt','continue_dynamic_attempt'].includes(body.operation)?null:await loadSeed(identity,body.attempt_id);
   const operationScopes={
    create_stage_attempt:['create_stage_attempt','read_stage_attempt'],
    read_state:['read_stage_attempt','read_state'],
    acquire:['acquire','read_stage_attempt','read_state'],
    append_stage_state:['append_stage_state','read_stage_attempt','read_state'],
    append_alternate_request_probe:['append_stage_state','read_stage_attempt','read_state'],
    initialize_stage_attempt:['create_stage_attempt','read_stage_attempt','read_state','acquire','append_stage_state'],
    continue_dynamic_attempt:['read_stage_attempt','read_state','acquire','append_stage_state'],
   };
   const output=await database.transaction(identity,async tx=>{
    const call=async sql=>result(await tx.query(sql,[]));
    const readAttempt=()=>call(rpc('read_stage_attempt',[`'${identity.run_id}'::uuid`,`'${body.attempt_id}'::uuid`]));
    const readState=()=>call(rpc('read_state',[`'${body.attempt_id}'::uuid`]));
    const seed=body.operation==='initialize_stage_attempt'?validateDynamicInitialization(body,identity):configuredSeed?validSeed(configuredSeed,identity,body.attempt_id):durableDynamicSeed(identity,body.attempt_id,await readAttempt(),await readState());
    if(body.operation==='initialize_stage_attempt'){
     const currentAttempt=await readAttempt();
     if(currentAttempt){
      const currentState=await readState();
      if(currentAttempt.owner_id!==identity.owner||currentAttempt.run_id!==identity.run_id||currentAttempt.attempt_id!==body.attempt_id||hash(currentAttempt.bindings)!==hash(seed.bindings)||hash(currentAttempt.versions)!==hash(seed.versions)||!currentState?.payload||rawSha(currentState.payload)!==currentState.payload_sha256)fail('LAB_ATTEMPT_BINDING_CONFLICT');
      let saved;try{saved=JSON.parse(currentState.payload).data;}catch{fail('CHECKPOINT_INVALID');}
      if(hash(saved)!==hash(seed.checkpoint)||saved.initialization?.request_id!==body.request_id)fail('LAB_ATTEMPT_BINDING_CONFLICT');
      return {status:'ALREADY_EXISTS',revision:Number(currentState.revision),checkpoint_sha256:currentState.payload_sha256,request_id:body.request_id};
     }
     await call(rpc('create_stage_attempt',[`'${body.attempt_id}'::uuid`,`'${identity.run_id}'::uuid`,jsonSql(seed.sources),jsonSql(seed.bindings),jsonSql(seed.versions)]));
     const created=await readAttempt();
     if(!created||created.owner_id!==identity.owner||hash(created.bindings)!==hash(seed.bindings)||hash(created.versions)!==hash(seed.versions))fail('LAB_ATTEMPT_CREATE_UNCONFIRMED');
     const holder=randomUUID();
     const acquired=await call(rpc('acquire',[`'${body.attempt_id}'::uuid`,`'${holder}'::uuid`,'0',jsonSql(seed.bindings),jsonSql(seed.versions),'60']));
     if(Number(acquired?.revision)!==0||!Number.isSafeInteger(Number(acquired?.fence))||Number(acquired.fence)<1)fail('LAB_LEASE_UNCONFIRMED');
     const envelope={data:seed.checkpoint,digest:hash(seed.checkpoint)},payload=canonical(envelope),digest=rawSha(payload);
     const revision=await call(rpc('append_stage_state',[`'${body.attempt_id}'::uuid`,`'${holder}'::uuid`,String(acquired.fence),'0',textSql(payload),`'${digest}'`]));
     const saved=await readState();
     if(Number(saved?.revision)!==Number(revision)||saved?.payload_sha256!==digest||!saved?.payload)fail('LAB_CHECKPOINT_WRITE_UNCONFIRMED');
     let savedData;try{savedData=JSON.parse(saved.payload).data;}catch{fail('CHECKPOINT_INVALID');}
     if(hash(savedData)!==hash(seed.checkpoint))fail('LAB_CHECKPOINT_WRITE_UNCONFIRMED');
     return {status:'CREATED',revision:Number(saved.revision),checkpoint_sha256:digest,request_id:body.request_id};
    }
    if(body.operation==='continue_dynamic_attempt'){
     const current=await readState(),prior=current?.payload?JSON.parse(current.payload).data:null;
     if(!prior)fail('LAB_DYNAMIC_CHECKPOINT_INVALID');
     if(prior.provider_operations?.[seed.request_id]){
      const saved=prior.provider_operations[seed.request_id];
      if(saved.state==='RESERVED'||saved.state==='SENT'||saved.state==='UNKNOWN')return {status:'ALREADY_PERSISTED',request_id:seed.request_id,operation_state:saved.state,...summarize(current)};
      return {status:'ALREADY_PERSISTED',request_id:seed.request_id,operation_state:saved.state,...summarize(current)};
     }
     if(Number(current.revision)<1||Number(current.revision)!==Number((await readAttempt())?.revision))fail('STALE_RECOVERY_REVISION');
     const holder=randomUUID(),acquired=await call(rpc('acquire',[`'${body.attempt_id}'::uuid`,`'${holder}'::uuid`,String(current.revision),jsonSql(seed.bindings),jsonSql(seed.versions),'60']));
     if(Number(acquired?.revision)!==Number(current.revision)||!Number.isSafeInteger(Number(acquired?.fence))||Number(acquired.fence)<1)fail('LAB_LEASE_UNCONFIRMED');
     const data=reserveDynamicMethodology(seed,prior);
     return append(data,{holder,fence:Number(acquired.fence),revision:Number(acquired.revision)},body.drop_ack===true,{request_id:seed.request_id,operation_state:'RESERVED'},current);
    }
    if(body.operation==='create_stage_attempt'){
     const existing=await readAttempt();
     if(existing){if(existing.owner_id!==identity.owner||existing.run_id!==identity.run_id||existing.attempt_id!==body.attempt_id||hash(existing.bindings)!==hash(seed.bindings)||hash(existing.versions)!==hash(seed.versions)||existing.sources_hash!==seed.bindings.sources_hash)fail('LAB_ATTEMPT_BINDING_CONFLICT');return {status:'ALREADY_EXISTS',revision:Number(existing.revision)};}
     await call(rpc('create_stage_attempt',[`'${body.attempt_id}'::uuid`,`'${identity.run_id}'::uuid`,jsonSql(seed.sources),jsonSql(seed.bindings),jsonSql(seed.versions)]));
     const saved=await readAttempt();if(!saved||saved.owner_id!==identity.owner||hash(saved.bindings)!==hash(seed.bindings)||hash(saved.versions)!==hash(seed.versions))fail('LAB_ATTEMPT_CREATE_UNCONFIRMED');
     return {status:'CREATED',revision:Number(saved.revision)};
    }
    if(body.operation==='read_state')return summarize(await readState());
    const meta=await readAttempt();if(!meta||meta.owner_id!==identity.owner||meta.run_id!==identity.run_id||meta.attempt_id!==body.attempt_id||hash(meta.bindings)!==hash(seed.bindings)||hash(meta.versions)!==hash(seed.versions))fail('LAB_ATTEMPT_BINDING_CONFLICT');
    if(body.operation==='acquire'){
     const current=await readState(),revision=Number(current.revision);if(revision!==Number(meta.revision))fail('STALE_RECOVERY_REVISION');
     const holder=randomUUID(),leaseResult=await call(rpc('acquire',[`'${body.attempt_id}'::uuid`,`'${holder}'::uuid`,String(revision),jsonSql(seed.bindings),jsonSql(seed.versions),'60']));
     return {status:'LEASE_ACQUIRED',holder_id:holder,...leaseResult};
    }
    const current=await readState(),prior=current?.payload?JSON.parse(current.payload).data:null;
    if(body.operation==='append_alternate_request_probe'){
     const doc=prior??initialState(seed);doc.provider_operations[seed.alternate_request_id]={operation_id:seed.alternate_request_id,request_id:seed.alternate_request_id,contract:'PROVIDER_OPERATION_V1',family:'METHODOLOGY',version:'R5_LAB_TEST_V1',input_hash:seed.input_hash,request_hash:seed.request_hash,state:'RESERVED',result:null,supersedes:seed.request_id};
     return await append(doc,{holder:body.holder_id,fence:body.fence,revision:body.revision},false,{},current);
    }
    const existing=prior?.provider_operations?.[seed.request_id]?.state;
    if(existing===body.state)return {status:'ALREADY_PERSISTED',...summarize(current)};
    if(body.revision!==Number(current.revision))fail('STALE_RECOVERY_REVISION');
    if(body.state==='SENT'&&existing!=='RESERVED'||body.state==='UNKNOWN'&&existing!=='SENT'||body.state==='RESERVED'&&existing)fail('LAB_OPERATION_TRANSITION_DENIED');
    const data=nextState(seed,prior,body.state);
    return append(data,{holder:body.holder_id,fence:body.fence,revision:body.revision},body.drop_ack===true,{},current);
    async function append(data,lease,dropAck,receipt={},expectedState){
     if(!lease||!expectedState||Number(lease.revision)!==Number(expectedState.revision))fail('STALE_RECOVERY_REVISION');
     const envelope={data,digest:hash(data)},payload=canonical(envelope),digest=rawSha(payload);
     const savedRevision=await call(rpc('append_stage_state',[`'${body.attempt_id}'::uuid`,`'${lease.holder}'::uuid`,String(lease.fence),String(lease.revision),textSql(payload),`'${digest}'`]));
     const saved=await readState();if(Number(saved.revision)!==Number(savedRevision)||saved.payload_sha256!==digest)fail('LAB_CHECKPOINT_WRITE_UNCONFIRMED');
     return {status:dropAck?'ACK_DROPPED_AFTER_COMMIT':'PERSISTED',...summarize(saved),request_id:seed.request_id,...receipt,holder_id:lease.holder,fence:lease.fence,revision:Number(saved.revision),simulate_ack_loss:dropAck};
    }
   },body.attempt_id,operationScopes[body.operation],coordinatorProof?.nonce);
   if(output.status==='ACK_DROPPED_AFTER_COMMIT')return reply(503,'LAB_ACK_DROPPED_AFTER_COMMIT',{ack_lost:true,run_id:identity.run_id,attempt_id:body.attempt_id,request_id:output.request_id,operation_state:output.operation_state??null,revision:output.revision??null,checkpoint_sha256:output.checkpoint_sha256??null});
   const blocked=output.blocked===true;
   return reply(output.status==='CREATED'?201:200,output.status==='CREATED'?'LAB_CHECKPOINT_INITIALIZED':blocked?'LAB_CHECKPOINT_BLOCKED':'LAB_CHECKPOINT_STATE',{run_id:identity.run_id,attempt_id:body.attempt_id,...output,generation_authorized:false,review_authorized:false,publication_authorized:false});
  }catch(error){
  const statuses={LAB_AUTH_REQUIRED:401,LAB_AUTH_INVALID:401,LAB_RLS_DENIED:403,RECOVERY_FORBIDDEN:403,LAB_OWNED_RUN_NOT_FOUND:404,LAB_SEED_UNAVAILABLE:409,LAB_SEED_BINDING_INVALID:409,LAB_ATTEMPT_BINDING_CONFLICT:409,LAB_ATTEMPT_CREATE_UNCONFIRMED:503,LAB_OPERATION_TRANSITION_DENIED:409,LAB_DYNAMIC_ATTEMPT_REQUIRED:409,LAB_DYNAMIC_TRANSITION_DENIED:409,PROVIDER_RESERVATION_CONFLICT:409,UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY:409,CHECKPOINT_DIGEST_MISMATCH:409,STALE_RECOVERY_REVISION:409,RECOVERY_BUSY:409,STALE_RECOVERY_LEASE:409,LAB_RPC_NOT_ALLOWED:400,LAB_DYNAMIC_BINDING_INVALID:409,LAB_DYNAMIC_CHECKPOINT_INVALID:409,LAB_CHECKPOINT_WRITE_UNCONFIRMED:503,LAB_LEASE_UNCONFIRMED:503,CHECKPOINT_INVALID:409};
  // PostgreSQL uses SQLSTATE P0001/42501 for intentional R5 business/auth errors.
  // Translate only known, fixed messages; never surface arbitrary SQL errors.
  const pgSqlState=error?.code==='P0001'||error?.code==='42501';
  let code=pgSqlState&&typeof error?.message==='string'&&Object.hasOwn(statuses,error.message)?error.message:error?.code==='42501'?'RECOVERY_FORBIDDEN':(error?.code??error?.message);
  if(code==='40P01')code='RECOVERY_BUSY';
  try{onSafeFailure(typeof code==='string'&&/^[A-Z0-9_]{1,96}$/.test(code)?code:'UNCLASSIFIED');}catch{}
   return reply(statuses[code]??503,statuses[code]?code:'LAB_CHECKPOINT_OPERATION_UNCONFIRMED');
  }
 };
}
export const CHECKPOINT_RPC_ALLOWLIST=Object.freeze([...ALLOWED]);
export const CHECKPOINT_LOGIN_ROLE=LOGIN;
export const CHECKPOINT_EXECUTOR_ROLE=ROLE;
