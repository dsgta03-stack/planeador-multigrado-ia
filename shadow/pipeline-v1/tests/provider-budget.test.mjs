import {readFileSync} from 'node:fs';
import {buildProjectCompositionRequest} from '../../project-composition-v1/provider.mjs';
import {buildProjectCandidatePool} from '../../project-composition-v1/candidate-pool.mjs';
import {callProvider} from '../../project-blueprint-v1/provider.mjs';
import {constructionPlan} from '../../project-blueprint-v1/construction.mjs';
import {buildSessionGraphReviewRequest} from '../../session-graph-v1/reviewer.mjs';
import {createSessionGraphDrivers} from '../../pipeline-v1/session-provider.mjs';
import {blueprintApprovalFromEnvelope} from '../../pipeline-v1/pipeline.mjs';
import {compileSessionGraph} from '../../session-graph-v1/session-graph.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

// Same six-grade fixture and six request builders on c9ea957. Bytes are not model tokens.
test('request projection reduces Gemini-facing payloads without sending a complete draft for SGD-014',async t=>{
const original=process.env.MULTIPLAN_SHADOW_RUN;
t.after(()=>{if(original===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=original;});
process.env.MULTIPLAN_SHADOW_RUN='1';
const fx=JSON.parse(readFileSync(new URL('./fixtures/real-six-grade-7727083c-5f134182.json',import.meta.url),'utf8'))['7727083c'];
const {sources,blueprint_envelope:env,session_repair_proposal:prev}=fx;
const blueprint=env.blueprint,approval=blueprintApprovalFromEnvelope(env),src={...sources,blueprint,approval};
const graphProposal=structuredClone(prev);
const gp=graphProposal.sessions[3].activities[0].grade_participation.find(g=>g.grade===5);
gp.pda_mobilization=[{pda_id:'F5-SPC-5-023',status:'DEVELOPING'}];
const graph=compileSessionGraph(graphProposal,src,{graph_id:fx.graph_id,revision:2}).graph;
let repair,review,author,measures={},active='',count=0;
function measure(req){if(active==='author')author=req;if(active==='review')review=req;if(active==='repair')repair=req;const size=v=>Buffer.byteLength(typeof v==='string'?v:JSON.stringify(v));measures[active]=[size(req.system),size(req.prompt),size(req.response_schema)];}
const settings={endpoint:'https://example.invalid/plan-project-blueprint-v1-shadow',token:'x'.repeat(64),durableEvidence:false,fetchImpl:async(_,opts)=>{measure(JSON.parse(opts.body));count++;return new Response(JSON.stringify({code:'OFFLINE_STOP'}),{status:400})}};
const drivers=createSessionGraphDrivers(settings);
active='composition';measure(buildProjectCompositionRequest(sources,buildProjectCandidatePool(sources)));
const ctx={sources,blueprint,approval};
const options={...settings,projectComposition:fx.project_composition,constructionPlan:constructionPlan(sources),authoringCompact:true,model:'gemini-3.5-flash-lite'};
for(const [name,fn] of [
 ['author',()=>drivers.sessionAuthor(ctx)],
 ['repair',()=>drivers.sessionRepair({...ctx,previous_proposal:prev,compile_error:{rule:'SGD-014',message:'SGD-014: session 4 grade 5 PDA not mobilized'},surgical_repair:true,repair_session_numbers:[4]})],
 ['review',()=>drivers.sessionReview({input:{...src,graph},request:buildSessionGraphReviewRequest({...src,graph})})],
 ['blueprint',()=>callProvider('GENERATE',sources,options)],
 ['global',()=>callProvider('REVIEW',{...sources,blueprint},{...settings,reviewFocus:'GLOBAL'})]
]){
 active=name;try{await fn()}catch(e){if(!measures[name])throw e}
}
if(count!==5)throw Error('UNEXPECTED_CALL_COUNT');
const baseline={"composition":101258,"author":206386,"repair":262692,"review":190628,"blueprint":139951,"global":141391};
for(const [name,previous] of Object.entries(baseline)){
 const bytes=measures[name].reduce((n,x)=>n+x,0);
 assert.ok(bytes<previous,name);
 t.diagnostic(name+' UTF-8 bytes '+previous+' -> '+bytes);
}
assert.ok(measures.repair.reduce((n,x)=>n+x,0)<baseline.repair/10);
assert.equal(repair.prompt.protocol,'SESSION_SCOPED_PATCH_V1');
assert.equal(repair.prompt.previous_proposal,undefined);
assert.ok(repair.prompt.stages.length);
assert.ok(repair.prompt.slots.length);
assert.ok(repair.prompt.slots.every(s=>s.session_number===4&&s.grade===5));
assert.ok(repair.prompt.pdas.every(row=>row.grade===5));
assert.equal(repair.response_schema.properties.proposal,undefined);
assert.deepEqual(Object.keys(repair.response_schema.properties.changes.properties),repair.prompt.slots.map(s=>s.id));

assert.ok(measures.author.reduce((n,x)=>n+x,0)<128659);
assert.ok(measures.review.reduce((n,x)=>n+x,0)<112901);
assert.deepEqual(review.input.graph,graph);
assert.deepEqual(review.prompt.context.session_graph,graph);
for(const session of graph.sessions)for(const a of session.activities)for(const use of a.ltg_use){
 const find=curriculum=>curriculum.ltg.find(p=>p.project_id===use.project_id).verified_activities.find(v=>v.activity_id===use.activity_id);
 assert.deepEqual(find(review.prompt.context.curriculum),find(src.curriculum));
}
const draft=structuredClone(graphProposal);
draft.ltg_rows=[];
for(const row of author.prompt.ltg_decision_authority.provider_rows){
 const session=draft.sessions.find(s=>s.session_number===row.session);
 const decision=session.ltg_decisions.find(d=>d.project_id===row.project_id);
 const uses=session.activities.flatMap(a=>a.ltg_use.filter(u=>u.project_id===row.project_id).map(({project_id,...u})=>({...u,activity_key:a.activity_key})));
 draft.ltg_rows.push({row_id:row.row_id,decision:decision?.decision??'NOT_RECOMMENDED',reason:decision?.reason??'No se utiliza el libro en esta fase del proyecto.',uses});
}
for(const session of draft.sessions){
 delete session.ltg_decisions;
 for(const a of session.activities){delete a.ltg_use;delete a.ltg_activity_ids;}
}
const replay=createSessionGraphDrivers({...settings,fetchImpl:async()=>new Response(JSON.stringify({output:draft}))});
const {proposal}=await replay.sessionAuthor(ctx);
const compiled=compileSessionGraph(proposal,src,{graph_id:fx.graph_id,revision:2}).graph;
assert.deepEqual(compiled.sessions.map(s=>s.activities),graph.sessions.map(s=>s.activities));
});
