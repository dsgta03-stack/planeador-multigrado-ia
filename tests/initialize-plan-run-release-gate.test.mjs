import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {planRunInitializationEnabled} from '../supabase/functions/initialize-plan-run-v1/contract.mjs';

const envOf=values=>({get:name=>values[name]});

test('the LAB release gate is required for every value of the original initialization flag',()=>{
 for(const primary of [undefined,'','0','true','yes','1']){
  assert.equal(planRunInitializationEnabled(envOf({MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED:primary})),false,
   `release gate absent must deny when primary is ${String(primary)}`);
 }
});

test('both exact server values are required; client-like values and malformed values deny',()=>{
 assert.equal(planRunInitializationEnabled(envOf({MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED:'1',MULTIPLAN_R5_LAB_INITIALIZER_RELEASE:'0'})),false);
 assert.equal(planRunInitializationEnabled(envOf({MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED:'1',MULTIPLAN_R5_LAB_INITIALIZER_RELEASE:'true'})),false);
 assert.equal(planRunInitializationEnabled(envOf({MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED:'0',MULTIPLAN_R5_LAB_INITIALIZER_RELEASE:'1'})),false);
 assert.equal(planRunInitializationEnabled(envOf({MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED:'1',MULTIPLAN_R5_LAB_INITIALIZER_RELEASE:'1'})),true);
});

test('HTTP entrypoint checks both gates before constructing privileged Supabase client or invoking initialization',async()=>{
 const source=await readFile(new URL('../supabase/functions/initialize-plan-run-v1/index.ts',import.meta.url),'utf8');
 const gate=source.indexOf('if(!planRunInitializationEnabled(Deno.env))');
 const client=source.indexOf('createClient(url,service');
 const initialize=source.indexOf('await initializePlanRun(');
 assert.ok(gate>=0&&client>gate&&initialize>gate,'the dual gate must precede privileged DB client and initialization');
 assert.match(source,/planRunInitializationEnabled\(Deno\.env\)/);
});
