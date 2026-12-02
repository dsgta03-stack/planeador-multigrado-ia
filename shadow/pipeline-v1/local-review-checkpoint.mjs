// Opt-in local proof of recovery. Not exposed by any HTTP route or remote API.
import {mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,linkSync,unlinkSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {hash,canonical,deepFreeze,assertContract,constraintsHash,snapshotHash,sourceBinding} from '../project-blueprint-v1/contracts.mjs';
import {validateCompiledSessionGraph,assertApprovedBlueprintSource} from '../session-graph-v1/session-graph.mjs';
import {validateProjectComposition} from '../project-composition-v1/composition.mjs';
import {sessionSemanticInputHash} from '../session-graph-v1/gate.mjs';

export const LOCAL_REVIEW_CHECKPOINT_VERSION='LOCAL_REVIEW_CHECKPOINT_V1';
export const CANONICAL_RECOVERY_CONTEXT_VERSION='CANONICAL_RECOVERY_CONTEXT_V1';

function canonicalRecoverySources(sources){
 if(!sources||Object.keys(sources).sort().join(',')!=='constraints,curriculum,methodology')throw Error('CANONICAL_CONTEXT_COMPLETE_SOURCES_REQUIRED');
 try{
  for(const [schema,key] of [['TeacherConstraintsV1','constraints'],['CurriculumSnapshotV1','curriculum'],['MethodologyDecisionV1','methodology']])assertContract(schema,sources[key]);
 }catch{throw Error('CANONICAL_CONTEXT_SOURCE_CONTRACT');}
 if(sources.constraints.constraints_hash!==constraintsHash(sources.constraints)||sources.curriculum.snapshot_hash!==snapshotHash(sources.curriculum))throw Error('CANONICAL_CONTEXT_SOURCE_HASH');
 // Existing certified normalization: order keys only, never rewrite curricular text.
 return JSON.parse(canonical(sources));
}

// Independent, create-once run context. Reuses the existing async exclusive store
// contract; never reconstructs canonical data from an attempt/checkpoint or browser.
// owner/run_id must be supplied by the trusted server boundary, NOT client claims.
export async function openCanonicalRecoveryContext({store,owner,run_id,versions,sources,initialize=false}){
 if(!store?.exclusive||typeof owner!=='string'||!owner||typeof run_id!=='string'||!run_id||!versions||typeof versions!=='object'||Array.isArray(versions)||!Object.keys(versions).length)throw Error('CANONICAL_CONTEXT_TRUSTED_SCOPE_REQUIRED');
 const binding={context_version:CANONICAL_RECOVERY_CONTEXT_VERSION,context_id:hash({owner,run_id}),owner,run_id,versions:JSON.parse(canonical(versions)),code_version:localReviewCodeVersion()};
 const supplied=sources===undefined?null:canonicalRecoverySources(sources);
 return store.exclusive(async io=>{
  const validate=stored=>{
   if(!stored||stored.digest!==hash(stored.data))throw Error('CANONICAL_CONTEXT_CORRUPT');
   const record=stored.data;
   if(record.owner!==owner||record.run_id!==run_id)throw Error('CANONICAL_CONTEXT_OWNER_RUN_MISMATCH');
   if(Object.entries(binding).some(([key,value])=>!Object.hasOwn(record,key)||hash(record[key])!==hash(value)))throw Error('CANONICAL_CONTEXT_VERSION_MISMATCH');
   const verified=canonicalRecoverySources(record.sources);
   if(record.sources_hash!==hash(verified)||hash(record.source_bindings)!==hash(sourceBinding(verified)))throw Error('CANONICAL_CONTEXT_CORRUPT');
   if(supplied&&hash(supplied)!==record.sources_hash)throw Error('CANONICAL_CONTEXT_IMMUTABLE');
   return deepFreeze(structuredClone(record));
  };
  const existing=await io.read();
  if(existing)return validate(existing); // Idempotent duplicate: no second write.
  if(initialize!==true||!supplied)throw Error('CANONICAL_CONTEXT_NOT_PERSISTED');
  const record={...binding,sources:supplied,sources_hash:hash(supplied),source_bindings:sourceBinding(supplied)};
  await io.guard?.();await io.write(record); // Store must acknowledge COMMIT first.
  const persisted=validate(await io.read()); // Never proceed on an unconfirmed write.
  if(hash(persisted)!==hash(record))throw Error('CANONICAL_CONTEXT_WRITE_UNCONFIRMED');
  return persisted;
 });
}
// Bind actual code bytes, including prompts, schemas, normalizers and gates;
// version labels alone do not detect an instruction changed without a bump.
export function localReviewCodeVersion(){
 const root=fileURLToPath(new URL('../',import.meta.url)),files={};
 const visit=dir=>{for(const entry of readdirSync(join(root,dir),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  if(['tests','fixtures'].includes(entry.name))continue;
  const name=`${dir}/${entry.name}`;
  if(entry.isDirectory())visit(name);
  else if(/\.(mjs|json)$/.test(entry.name))files[name]=hash(readFileSync(join(root,name),'utf8'));
 }};
 for(const dir of ['pipeline-v1','session-graph-v1','project-blueprint-v1','project-composition-v1'])visit(dir);
 return hash({node:process.versions.node,modules:files});
}

export function createLocalReviewCheckpoint(directory){
 const path=resolve(directory);
 return Object.freeze({path,async exclusive(fn){
  mkdirSync(path,{recursive:true,mode:0o700});
  const lock=join(path,'resume.lock');let fd;
  try{fd=openSync(lock,'wx',0o600);}catch(e){if(e.code==='EEXIST')throw Error('LOCAL_RECOVERY_BUSY');throw e;}
  try{
   writeFileSync(fd,JSON.stringify({pid:process.pid}));fsyncSync(fd);
   const names=readdirSync(path).filter(n=>/^state-\d{8}\.json$/.test(n)).sort();
   let sequence=names.length?Number(names.at(-1).slice(6,14)):0;
   const read=()=>sequence?JSON.parse(readFileSync(join(path,`state-${String(sequence).padStart(8,'0')}.json`),'utf8')):null;
   const write=data=>{
    const name=`state-${String(sequence+1).padStart(8,'0')}.json`,temp=join(path,name+'.tmp');
    const out=openSync(temp,'wx',0o600);
    try{writeFileSync(out,JSON.stringify({data,digest:hash(data)},null,2));fsyncSync(out);}finally{closeSync(out);}
    // Atomic create-only publication. Never replace an existing state file.
    linkSync(temp,join(path,name));unlinkSync(temp);sequence++;
   };
   return await fn({read,write});
  }finally{closeSync(fd);unlinkSync(lock);}
 }});
}

export async function openLocalReviewRecovery(io,{owner,project_id,resume=false,retryFailedFamilies=false,expected=null},sources){
 if(typeof owner!=='string'||!owner||typeof project_id!=='string'||!project_id)throw Error('LOCAL_RECOVERY_IDENTITY_REQUIRED');
 const version=localReviewCodeVersion(),stored=await io.read();
 let state;
 if(resume){
  if(!stored||stored.digest!==hash(stored.data))throw Error('LOCAL_RECOVERY_INTEGRITY');
  state=structuredClone(stored.data);
  if(state.version!==LOCAL_REVIEW_CHECKPOINT_VERSION||state.code_version!==version)throw Error('LOCAL_RECOVERY_VERSION_MISMATCH');
  if(state.owner!==owner||state.project_id!==project_id)throw Error('LOCAL_RECOVERY_IDENTITY_MISMATCH');
  if(hash(state.sources)!==hash(sources))throw Error('LOCAL_RECOVERY_SOURCES_MISMATCH');
  if(state.finished)throw Error('LOCAL_RECOVERY_ALREADY_FINISHED');
  const s=state.snapshot;if(!s)throw Error('LOCAL_RECOVERY_CHECKPOINT_NOT_READY');
  if(![1,2].includes(s.attempt)||s.graph?.revision!==s.attempt||s.repairCount!==s.attempt-1)throw Error('LOCAL_RECOVERY_REVISION_MISMATCH');
  if(!expected||expected.graph_hash!==s.graph_hash||expected.blueprint_hash!==s.blueprint_hash||expected.composition_id!==s.projectComposition?.composition_id)throw Error('LOCAL_RECOVERY_EXPECTED_BINDINGS');
  const bp=s.blueprintEnvelope;
  if(bp.status!=='APPROVED'||bp.gate?.status!=='PASS'||bp.gate.gate_version!=='BLUEPRINT_GATE_V1'||hash(bp.blueprint)!==bp.approved_blueprint_hash||bp.gate.evaluated_blueprint_hash!==bp.approved_blueprint_hash)throw Error('LOCAL_RECOVERY_BLUEPRINT_MISMATCH');
  if(hash(s.graph)!==s.graph_hash||hash(bp.blueprint)!==s.blueprint_hash||hash(s.projectComposition)!==s.composition_hash)throw Error('LOCAL_RECOVERY_ARTIFACT_MISMATCH');
  if(hash(s.semantic)!==s.semantic_hash||hash(s.proposal)!==s.proposal_hash)throw Error('LOCAL_RECOVERY_REVIEW_MISMATCH');
  const input={...state.sources,blueprint:bp.blueprint,approval:s.blueprintApproval,graph:s.graph};
  assertApprovedBlueprintSource(input);
  if(s.projectComposition)validateProjectComposition(s.projectComposition,state.sources);
  validateCompiledSessionGraph(s.graph,input);
  if(s.semantic?.input_hash!==sessionSemanticInputHash(input))throw Error('LOCAL_RECOVERY_SGS_MISMATCH');
 }else{
  if(stored)throw Error('LOCAL_RECOVERY_ALREADY_EXISTS');
  state={version:LOCAL_REVIEW_CHECKPOINT_VERSION,code_version:version,owner,project_id,sources:structuredClone(sources),snapshot:null,families:{},finished:false};
  await io.write(state);
 }
 const save=()=>io.write(state);
 return {
  restored:resume?structuredClone(state.snapshot):null,
  async capture(snapshot){
   if(localReviewCodeVersion()!==version)throw Error('LOCAL_RECOVERY_CODE_CHANGED_DURING_RUN');
   if(!snapshot.projectComposition||typeof snapshot.semanticProvider?.request_id!=='string'||!snapshot.semanticProvider.request_id)throw Error('LOCAL_RECOVERY_COMPLETE_ARTIFACTS_REQUIRED');
   if(state.snapshot?.graph_hash!==hash(snapshot.graph))state.families={};
   state.snapshot={...structuredClone(snapshot),graph_hash:hash(snapshot.graph),blueprint_hash:hash(snapshot.blueprintEnvelope.blueprint),composition_hash:hash(snapshot.projectComposition),semantic_hash:hash(snapshot.semantic),proposal_hash:hash(snapshot.proposal)};
   await save();
  },
  getFamily(focus,input_hash){
   const f=state.families[focus];if(!f)return null;
   if(f.input_hash!==input_hash||f.focus!==focus||f.code_version!==version)throw Error('LOCAL_RECOVERY_FAMILY_BINDING');
   if(!['PENDING','ACCEPTED','FAILED','COMPLETED'].includes(f.status)||typeof f.request_id!=='string'||!new RegExp(`^sessiongraph-review-${focus.toLowerCase()}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$`).test(f.request_id))throw Error('LOCAL_RECOVERY_OPERATION_INVALID');
   if(f.status==='COMPLETED'&&hash(f.result)!==f.result_hash)throw Error('LOCAL_RECOVERY_RESULT_HASH');
   if(f.status==='COMPLETED'&&(f.result.provider?.request_id!==f.request_id||f.result.provider?.focus!==focus))throw Error('LOCAL_RECOVERY_RESULT_IDENTITY');
   if(f.status==='FAILED'&&(!retryFailedFamilies||![429,500,502,503,504].includes(f.provider_status)))throw Error('LOCAL_RECOVERY_DEFINITIVE_FAILURE');
   return structuredClone(f);
  },
  async record(focus,record){
   const old=state.families[focus];
   state.families[focus]={...structuredClone(record),focus,code_version:version,history:old?[...(old.history||[]),{request_id:old.request_id,status:old.status}]:[]};await save();
  },
  guard:()=>io.guard?.(),
  async finish(result){state.final_status=result.status;state.finished=result.status==='READY_FOR_TEACHER';await save();}
 };
}
