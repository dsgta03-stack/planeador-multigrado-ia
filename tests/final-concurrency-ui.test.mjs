import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {V084C_PATCH} from '../lib/consolidation-r1/ui/v084c-ui.mjs';
import {CANONICAL_CLIENT_BRIDGE_UI} from '../lib/consolidation-r1/ui/canonical-client-bridge-ui.mjs';

test('real client bridge and generation consumer preserve busy response without automatic resubmission',async()=>{
 const calls=[],warnings=[];let removed=0;
 const nodes=new Map();
 const node=id=>{
  if(!nodes.has(id))nodes.set(id,{innerHTML:`base-${id}`,value:id==='sessions'?'3':id==='minutes'?'90':'fixture',parentElement:{prepend(){}},insertAdjacentHTML:(_position,html)=>warnings.push(html)});
  return nodes.get(id);
 };
 const state={grades:[1,2,3,4,5,6],students:{1:5,2:5,3:5,4:5,5:5,6:5},selected:{p5:{pda_id:'F5-ENS-5-003',grade:5},p6:{pda_id:'F5-DHC-6-005',grade:6}},projects:{},latestPlanData:{previous:true},canonicalPlanHash:'a'.repeat(64)};
 const sandbox={state,Object,JSON,Math,String,Number,esc:String,$:node,
  document:{getElementById:()=>({remove:()=>removed++}),querySelector:()=>null,createElement:()=>({})},
  window:{fetch:async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return new Response(JSON.stringify({code:'GENERATION_IN_PROGRESS',status:'UNAVAILABLE',renderable:false,plan:null,canonical_plan_hash:null}),{status:409});}},
  setTimeout:()=>{throw Error('NO_AUTOMATIC_TIMER_EXPECTED');}
 };
 const context=vm.createContext(sandbox);
 vm.runInContext(CANONICAL_CLIENT_BRIDGE_UI.replace(/<script[^>]*>|<\/script>/g,''),context);
 vm.runInContext('globalThis.fetch=(...args)=>window.fetch(...args);',context);
 const start=V084C_PATCH.indexOf('async function applyPlanSupport(){'),end=V084C_PATCH.indexOf('const buildPlanBase=buildPlan;');
 assert.ok(start>=0&&end>start);
 await vm.runInContext(`(async()=>{${V084C_PATCH.slice(start,end)};await applyPlanSupport();})()`,context);
 assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/gemini-plan');
 assert.deepEqual(calls[0].body.grados,[1,2,3,4,5,6]);assert.deepEqual(calls[0].body.pdas.map(p=>p.grade),[5,6]);
 assert.equal(warnings.length,1);assert.match(warnings[0],/GENERATION_IN_PROGRESS/);assert.doesNotMatch(warnings[0],/curricular|WORKED|BPD-/i);
 assert.deepEqual(state.latestPlanData,{previous:true});assert.equal(state.canonicalPlanHash,'a'.repeat(64));
 assert.equal(node('sessionsPlan').innerHTML,'base-sessionsPlan');assert.equal(removed,1);
});
