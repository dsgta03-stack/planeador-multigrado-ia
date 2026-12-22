import assert from 'node:assert/strict';import fs from 'node:fs';
import * as candidate from '../supabase/functions/initialize-plan-run-v1/contract.mjs';
const record=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).functions.find(x=>x.slug==='initialize-plan-run-v1');
const archived=await import('data:text/javascript;base64,'+Buffer.from(record.files.find(x=>x.name==='contract.mjs').content).toString('base64'));
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', run='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const admission={owner,runId:run,starts:'2026-12-19T00:00:00.000Z',expires:'2026-12-19T00:08:00.000Z'}, now=()=>Date.parse('2026-12-19T00:05:00Z');
const input={nested:{password:'fixture',data:[{authorization:'fixture',z:1,a:2}]},grades:[1,2],owner:'fixture',initialization_id:run};
const body={mode:'NEW',initialization_id:run,input_json:input};
const authorization='Bearer fixture';
const stored={run_id:run,user_id:owner,request_hash:await candidate.planRunRequestHash(input),engine_version:candidate.PLAN_RUN_ENGINE,retrieval_version:candidate.PLAN_RUN_PREFLIGHT_VERSION};
function fixture(scenario){
 const calls=[];let row=scenario.row??null;
 const db={auth:{getUser:async()=>{calls.push('auth');if(scenario.authLost)throw Error('fixture');return {data:{user:{id:scenario.actor??owner}}};}},
   from:()=>({select:()=>({eq:()=>({eq:()=>({limit:()=>({maybeSingle:async()=>{calls.push('read');return {data:row,error:scenario.lookupError};}})})})}),
    insert:value=>{calls.push(structuredClone(value));return {select:()=>({single:async()=>{
     if(scenario.insertLost)throw Error('fixture');
     if(scenario.conflict){row=stored;return {error:{code:'23505'}};}
     return {data:stored};
    }})};}})};
 return {calls,opts:{authorization,body,admission,now,db,...scenario.opts}};
}
const scenarios=[
 [{},201],
 [{row:stored},200],
 [{row:{...stored,request_hash:'fixture-mismatch'}},409],
 [{conflict:true},200],
 [{insertLost:true},503],
 [{lookupError:true},503],
 [{authLost:true},503],
 [{opts:{authorization:''}},401],
 [{actor:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'},403],
 [{opts:{now:()=>Date.parse(admission.expires)}},403],
 [{opts:{body:{...body,mode:'PROBE'}}},400],
 [{opts:{body:{...body,input_json:{x:'x'.repeat(450001)}}}},413],
];
for(const [scenario,status] of scenarios){
 const a=fixture(scenario),b=fixture(scenario);
 const expected=await archived.initializePlanRun(a.opts), actual=await candidate.initializePlanRun(b.opts);
 assert.equal(actual.http_status,status);
 assert.deepEqual(actual,expected);assert.deepEqual(a.calls,b.calls);
}
for(const flag of ['1','0',undefined])for(const release of ['1','0',undefined]){
 const env={get:name=>name==='MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED'?flag:release};
 assert.equal(candidate.planRunInitializationEnabled(env),archived.planRunInitializationEnabled(env));
}
console.log('INITIALIZER_V180_BEHAVIOR=PASS 12 flows and 9 gate configurations');
