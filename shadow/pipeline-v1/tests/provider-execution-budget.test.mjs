import test from 'node:test';
import assert from 'node:assert/strict';
import {durableOperationFetch,reserveProviderOperation,withProviderExecutionBudget,withProviderOperations} from '../provider-operations.mjs';

const limits={maxCalls:1,maxElapsedMs:30_000,maxReservedTokens:100_000};
const send=(fetch,task,request_id)=>fetch('https://example.invalid',{body:JSON.stringify({task,request_id})});
const exhausted=reason=>error=>error.code==='PROVIDER_BUDGET_EXHAUSTED'&&error.reason===reason;

test('one pipeline budget counts composition and attempts while excluding durable evidence reads',async()=>{
 let sent=0;
 const fetch=durableOperationFetch(async()=>{sent++;return Response.json({});});
 await withProviderExecutionBudget(limits,async()=>{
  await send(fetch,'PROJECT_COMPOSITION');
  await send(fetch,'EVIDENCE_READ');
  await assert.rejects(send(fetch,'REVIEW'),exhausted('CALLS'));
 });
 assert.equal(sent,2);
});

test('same request ID reconciliation never consumes another send and a resumed ledger retains its call cap',async()=>{
 const state={provider_operations:{}};
 const ctx={state,save:async()=>{},guard:async()=>{}};
 let sent=0;
 const fetch=durableOperationFetch(async(_url,{body})=>{
  sent++;
  return Response.json({request_id:JSON.parse(body).request_id},{status:202});
 });
 await withProviderExecutionBudget(limits,()=>withProviderOperations(ctx,async()=>{
  const id=await reserveProviderOperation('first',{task:'REVIEW'},'WORKED','test');
  await (await send(fetch,'REVIEW',id)).json();
  assert.equal((await send(fetch,'REVIEW',id)).status,202);
 }));
 await withProviderExecutionBudget(limits,()=>withProviderOperations(ctx,async()=>{
  const id=await reserveProviderOperation('second',{task:'GENERATE'},'SESSION_AUTHORING','test');
  await assert.rejects(send(fetch,'GENERATE',id),exhausted('CALLS'));
  assert.equal(state.provider_operations[id].state,'RESERVED');
 }));
 assert.equal(sent,1);
});

test('an outbound reservation rejects excess capacity or a configured cost ceiling before transport',async()=>{
 const fetch=durableOperationFetch(async()=>assert.fail('No provider call expected'));
 await withProviderExecutionBudget({...limits,maxReservedTokens:1},async()=>{
  await assert.rejects(send(fetch,'REVIEW'),exhausted('TOKEN_RESERVATION'));
 });
 await withProviderExecutionBudget({...limits,maxCostMicros:1,maxPricePerMillionMicros:1_000_000},async()=>{
  await assert.rejects(send(fetch,'REVIEW'),exhausted('COST_RESERVATION'));
 });
});

test('the elapsed deadline blocks new sends and still permits evidence reconciliation',async t=>{
 const now=t.mock.method(Date,'now',()=>100);
 const fetch=durableOperationFetch(async()=>Response.json({}));
 await withProviderExecutionBudget({...limits,maxElapsedMs:5},async()=>{
  now.mock.mockImplementation(()=>105);
  await assert.rejects(send(fetch,'REVIEW'),exhausted('TIME'));
  assert.equal((await send(fetch,'EVIDENCE_READ')).status,200);
 });
});
