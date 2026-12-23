// LAB ONLY: local psql transport, synthetic DB identity. Never imported by HTTP.
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {hash} from '../project-blueprint-v1/contracts.mjs';
import {buildCriticalClaimsReviewRequest} from './critical-audit.mjs';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
// Values go through UTF-8 hex, never SQL interpolation of caller text.
const text=x=>`convert_from(decode('${Buffer.from(String(x)).toString('hex')}','hex'),'UTF8')`;
const json=x=>`${text(JSON.stringify(x))}::jsonb`;
const sha=x=>createHash('sha256').update(x).digest('hex');

export function createLabPostgresTransport({psql,database,port=55439,actor,labOnly=false,loginRole='postgres',schema='multiplan_recovery',executorRole}){
 const executorBySchema={multiplan_recovery:'multiplan_recovery_executor',multiplan_recovery_isolated:'multiplan_recovery_isolated_executor',multiplan_recovery_isolated_r4_local:'multiplan_recovery_isolated_r4_local_executor'};
 const expectedExecutor=executorBySchema[schema]??null;
 executorRole??=expectedExecutor;
 const isolatedTestDb=database==='multiplan_stage7_isolated_candidate_r4_20261124';
 const allowedLogin=/^(postgres|stage7_lab_[a-z0-9_]+)$/.test(loginRole)||(loginRole==='stage7_installer'&&isolatedTestDb&&schema==='multiplan_recovery_isolated_r4_local');
 if(!labOnly||!uuid(actor)||!/^multiplan_recovery_test_[a-z0-9_]+$/.test(database)&&!isolatedTestDb||!Number.isInteger(port)||port<1024||port>65535||port===3000||!allowedLogin||!expectedExecutor||executorRole!==expectedExecutor)throw Error('LOCAL_POSTGRES_LAB_REQUIRED');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.toUpperCase().startsWith('PG')));env.PGCLIENTENCODING='UTF8';
 return async function transaction(sql,{beforeCommitSql=''}={}){
  const qualified=schema==='multiplan_recovery'?sql:sql.replace(/\bmultiplan_recovery\./g,`${schema}.`);
  const source=`BEGIN; SET LOCAL ROLE ${executorRole}; SELECT set_config('request.jwt.claim.sub',${text(actor)},true);\n${qualified}\n${beforeCommitSql}\nCOMMIT;`;
  return new Promise((resolve,reject)=>{
   const child=spawn(psql,['-X','-w','-qAt','-h','127.0.0.1','-p',String(port),'-U',loginRole,'-d',database,'-v','ON_ERROR_STOP=1'],{env,windowsHide:true,stdio:['pipe','pipe','pipe']});
   let out='',err='',done=false;
   const fail=code=>{if(!done){done=true;reject(Error(code));}};
   child.on('error',()=>fail('LAB_POSTGRES_PROCESS_ERROR'));
   child.stdin.on('error',()=>fail('LAB_POSTGRES_INPUT_ERROR'));
   // Decode across chunk boundaries: curricular UTF-8 may split a multibyte
   // character between pipe buffers. Per-buffer decoding corrupts valid hashes.
   child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
   child.stdout.on('data',b=>{out+=b;if(out.length>17000000){child.kill();fail('LAB_POSTGRES_OUTPUT_LIMIT');}});
   child.stderr.on('data',b=>{if(err.length<16000)err+=b;});
   child.on('close',code=>{
    if(done)return;done=true;
    if(code!==0&&err.includes('RECOVERY_CHECKPOINT_NOT_PERSISTED')){reject(Error('RECOVERY_CHECKPOINT_NOT_PERSISTED'));return;}
    if(code!==0){const allowed=['CANONICAL_CONTEXT_ATTEMPT_MISMATCH','CANONICAL_CONTEXT_CORRUPT','CANONICAL_CONTEXT_BINDING_MISMATCH','CANONICAL_CONTEXT_IMMUTABLE','CANONICAL_CONTEXT_NOT_PERSISTED','RECOVERY_BUSY','RECOVERY_FORBIDDEN','STALE_RECOVERY_LEASE','STALE_RECOVERY_REVISION','RECOVERY_FINISHED','CHECKPOINT_DIGEST_MISMATCH','RECOVERY_VERSION_OR_BINDING_MISMATCH','IMMUTABLE_PROVIDER_BINDING','IMMUTABLE_PROVIDER_RESULT','INVALID_PROVIDER_TRANSITION','PROVIDER_RESULT_REQUIRED','PROVIDER_RESULT_STATE_MISMATCH','PROVIDER_RESERVATION_CONFLICT','UNCERTAIN_PROVIDER_OPERATION_CANNOT_RETRY','PROVIDER_OPERATIONS_UNRESOLVED'];reject(Error(allowed.find(k=>err.includes(k))||'LAB_POSTGRES_TRANSACTION_FAILED'));return;}
    try{const line=out.trim().split(/\r?\n/).findLast(x=>/^\{"lab_result"\s*:/.test(x));resolve(line?JSON.parse(line).lab_result:null);}catch{reject(Error('LAB_POSTGRES_RESULT_INVALID'));}
   });
   child.stdin.end(source);
  });
 };
}
const result=expression=>`SELECT json_build_object('lab_result',${expression});`;

export function createLabPostgresReviewCheckpoint({transport,attemptId,runId,resume=false,leaseSeconds=60,retryFailedFamilies=false,labOnly=false,testHooks={},stageMode=false,leaseMode='heartbeat',acquireWaitMs=0}){
 if(!labOnly||!uuid(attemptId)||!uuid(runId)||typeof transport!=='function'||!Number.isInteger(leaseSeconds)||leaseSeconds<1||leaseSeconds>300||!['heartbeat','bounded','reacquire'].includes(leaseMode)||!Number.isSafeInteger(acquireWaitMs)||acquireWaitMs<0||acquireWaitMs>90000)throw Error('LOCAL_POSTGRES_LAB_REQUIRED');
 const holder=randomUUID(),a=`${text(attemptId)}::uuid`,h=`${text(holder)}::uuid`;
 let used=false;
 return Object.freeze({async exclusive(fn){
  if(used)throw Error('LAB_RECOVERY_STORE_SINGLE_USE');used=true;
  let revision=0,fence=null,failure=null,timer=null,finished=false,queue=Promise.resolve(),leaseDeadline=0;
  const serial=operation=>{const next=queue.then(async()=>{if(failure)throw failure;try{return await operation();}catch(e){failure=e;throw e;}});queue=next.catch(()=>{});return next;};
  const renew=async()=>{if(fence===null||finished)return;await transport(result(`multiplan_recovery.renew(${a},${h},${fence},${revision},${leaseSeconds})`));};
  const heartbeat=()=>{if(leaseMode==='heartbeat'&&!timer&&!testHooks.disableHeartbeat)timer=setInterval(()=>{serial(renew).catch(()=>{});},Math.max(200,leaseSeconds*1000/3));};
  const acquire=async(bindings,versions)=>{
   const deadline=Date.now()+acquireWaitMs;
   for(;;){
    try{
     const lease=await transport(result(`multiplan_recovery.acquire(${a},${h},${revision},${json(bindings)},${json(versions)},${leaseSeconds})`));
     fence=lease.fence;leaseDeadline=Date.now()+leaseSeconds*1000;heartbeat();return;
    }catch(error){
     // A lease contention is the only retryable acquire result. It proves no
     // provider work started; wait for the existing fence to expire and ask
     // acquire again. Transport ambiguity and all other errors remain closed.
     if(leaseMode!=='reacquire'||error?.code!=='RECOVERY_BUSY'||Date.now()>=deadline)throw error;
     await new Promise(resolve=>setTimeout(resolve,Math.min(250,Math.max(1,deadline-Date.now()))));
    }
   }
  };
  const reacquireLease=async()=>{
   // The restricted checkpoint executor has no renew/release RPC. Once the
   // lease expires, reacquire with the same holder and expected revision;
   // acquire issues a new fence atomically. Any competitor wins atomically
   // and makes this worker fail closed with RECOVERY_BUSY or STALE_RECOVERY_REVISION.
   const waitMs=Math.max(0,leaseDeadline-Date.now()+25);
   if(waitMs>0)await new Promise(resolve=>setTimeout(resolve,waitMs));
   const state=await transport(result(`multiplan_recovery.read_state(${a})`));
   if(Number(state?.revision)!==revision)throw Error('STALE_RECOVERY_REVISION');
   await acquire(state.bindings,state.versions);
  };
  const io={
   get revision(){return revision;}, // Private coordinator compares the bundle head after acquisition.
   read:()=>serial(async()=>{
    if(!resume)return null;
    const state=await transport(result(`multiplan_recovery.read_state(${a})`));
    if(!state.payload||sha(state.payload)!==state.payload_sha256)throw Error('LAB_RECOVERY_INCOMPLETE');
    revision=state.revision;
    if(stageMode&&state.finished){finished=true;return JSON.parse(state.payload);}
    await acquire(state.bindings,state.versions);
    return JSON.parse(state.payload);
   }),
   guard:()=>serial(async()=>{
    if(stageMode&&fence===null&&!resume&&!finished)return;
    if(fence===null||finished)throw Error('LAB_RECOVERY_NO_ACTIVE_LEASE');
    if(leaseMode==='bounded'){if(Date.now()>=leaseDeadline-1000)throw Error('LAB_RECOVERY_LEASE_DEADLINE');return;}
    if(leaseMode==='reacquire'){
     if(Date.now()<leaseDeadline-2000)return;
     await reacquireLease();return;
    }
    await renew();
   }),
   write:data=>{const copy=structuredClone(data);return serial(async()=>{
    // Existing phase-1 INITIALIZING state has no graph bindings yet. No critical
    // provider may run until capture() commits the first complete snapshot.
    if(!stageMode&&!copy.snapshot){if(resume||fence!==null)throw Error('LAB_RECOVERY_INCOMPLETE');return;}
    if(stageMode&&(copy.version!=='PIPELINE_STAGE_CHECKPOINT_V1'||copy.bindings?.run_id!==runId||copy.bindings?.attempt_id!==attemptId))throw Error('LAB_STAGE_BINDING_REQUIRED');
    const s=copy.snapshot,raw=JSON.stringify({data:copy,digest:hash(copy)});
    if(fence!==null&&leaseMode==='reacquire'&&Date.now()>=leaseDeadline-2000){
     await reacquireLease();
    }
    const buildAppendSql=useFence=>{
     let stmt='';
     if(fence===null){
      const bindings=stageMode?copy.bindings:{blueprint_hash:s.blueprint_hash,graph_hash:s.graph_hash,sources_hash:hash(copy.sources),critical_input_hash:buildCriticalClaimsReviewRequest({...copy.sources,blueprint:s.blueprintEnvelope.blueprint,approval:s.blueprintApproval,graph:s.graph}).input_hash,composition_id:s.projectComposition.composition_id,graph_id:s.graph.graph_id,graph_revision:s.graph.revision};
      const versions={checkpoint_version:copy.version,code_version:stageMode?copy.bindings.code_version:copy.code_version,...(stageMode&&copy.bindings.versions?.canonical_store==='POSTGRES_CANONICAL_V1'?{canonical_versions:copy.bindings.versions}:{})};
      // Creation, acquisition and first complete checkpoint are one transaction.
      stmt+=`SELECT multiplan_recovery.${stageMode?'create_stage_attempt':'create_attempt'}(${a},${text(runId)}::uuid,${json(copy.sources)},${json(bindings)},${json(versions)});\n`;
      stmt+=`SELECT multiplan_recovery.acquire(${a},${h},0,${json(bindings)},${json(versions)},${leaseSeconds});\n`;
     }
     stmt+=result(stageMode?`multiplan_recovery.append_stage_state(${a},${h},${useFence},${revision},${text(raw)},${text(sha(raw))})`:`multiplan_recovery.append_state(${a},${h},${useFence},${revision},${text(raw)},${text(sha(raw))},${retryFailedFamilies?'true':'false'})`);
     return stmt;
    };
    const acquiringInitialLease=fence===null;
    let activeFence=fence??1;
    const fault=await testHooks.beforeCommit?.(copy);
    let next;
    try{
     next=await transport(buildAppendSql(activeFence),{beforeCommitSql:fault==='ROLLBACK_ERROR'?'SELECT 1/0;':''});
    }catch(error){
     if(leaseMode==='reacquire'&&!acquiringInitialLease&&error?.message==='STALE_RECOVERY_LEASE'){
      await reacquireLease();
      activeFence=fence;
      next=await transport(buildAppendSql(activeFence),{beforeCommitSql:fault==='ROLLBACK_ERROR'?'SELECT 1/0;':''});
     }else throw error;
    }
    revision=next;fence=activeFence;if(acquiringInitialLease)leaseDeadline=Date.now()+leaseSeconds*1000;finished=stageMode?!!copy.final:copy.finished;heartbeat();
    // Test-only crash boundary: COMMIT has completed in a separate psql process.
    await testHooks.afterCommit?.(copy,{revision,fence});
   });}
  };
  try{return await fn(io);}finally{
   if(timer)clearInterval(timer);await queue;
   if(fence!==null&&leaseMode==='heartbeat'){try{await transport(result(`multiplan_recovery.release(${a},${h},${fence},${revision})`));}catch{/* Preserve the original error. Expired leases require a new fence. */}}
  }
 }});
}
