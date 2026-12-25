import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeConstraints,makeSnapshot,sourceBinding} from '../contracts.mjs';
import {hasIndependentClauseBreak,PDA_REFERENCE_FORMAT} from '../text-evidence.mjs';
import {applyEvidenceAudit,buildApprovedBlueprintPreservation,buildPdaCoverageRepairTargets,diagnosePdaContentGrounding,pdaReferenceSources,resolvePdaReviewReferences} from '../semantic-evidence.mjs';
import {generateShadow} from '../shadow.mjs';
import {callProvider} from '../provider.mjs';

const baseFixture=()=>JSON.parse(readFileSync(new URL('../fixtures/PB-010.json',import.meta.url))).input;

const SIX_GRADE_PDAS=[
 {pda_id:'F3-DHC-1-010',grade:1,field:'De lo Humano y lo Comunitario',content_official:'Acuerdos escolares.',pda_official:'Explica situaciones escolares para proponer acuerdos.'},
 {pda_id:'F3-DHC-2-012',grade:2,field:'De lo Humano y lo Comunitario',content_official:'Acuerdos comunitarios.',pda_official:'Reconoce normas cotidianas para convivir en armonía.'},
 {pda_id:'F4-DHC-3-001',grade:3,field:'De lo Humano y lo Comunitario',content_official:'Prácticas escolares.',pda_official:'Indaga prácticas escolares para compartir su importancia.'},
 {pda_id:'F4-DHC-4-004',grade:4,field:'De lo Humano y lo Comunitario',content_official:'Organización escolar.',pda_official:'Analiza acuerdos grupales para valorar su utilidad.'},
 {pda_id:'F5-DHC-5-008',grade:5,field:'De lo Humano y lo Comunitario',content_official:'Participación democrática.',pda_official:'Argumenta propuestas colectivas para fortalecer el respeto.'},
 {pda_id:'F5-ENS-6-065',grade:6,field:'Ética, Naturaleza y Sociedades',content_official:'Revolución Mexicana y derechos.',pda_official:'Indaga sobre Francisco I. Madero y acuerdos históricos; por ejemplo, democracia y justicia. Explica su vigencia escolar.'},
];

function buildSixGradeInput({omitGrade6OperationTerms=false}={}){
 const raw=baseFixture();
 const constraints=makeConstraints({
  ...raw.constraints,
  grades:[1,2,3,4,5,6],
  selected_pda_ids:SIX_GRADE_PDAS.map(p=>p.pda_id),
  students_by_grade:{'1':4,'2':4,'3':4,'4':4,'5':4,'6':4},
 });
 const curriculum=makeSnapshot({
  corpus_version_or_provenance:raw.curriculum.corpus_version_or_provenance,
  pdas:SIX_GRADE_PDAS.map(p=>({...p,verification_status:'Verificado'})),
  ltg:[],
 });
 const methodology=raw.methodology;
 const blueprint=structuredClone(raw.blueprint);
 blueprint.source=sourceBinding({constraints,curriculum,methodology});
 blueprint.pda_analysis=SIX_GRADE_PDAS.map(p=>({
  pda_id:p.pda_id,
  grade:p.grade,
  official_text:p.pda_official,
  central_cognitive_action:p.pda_official.split(/\s+/u)[0].toUpperCase(),
  cognitive_interpretation:{
   official_text_basis:p.pda_official,
   reasoning:'Interpretación directa del desempeño oficial en el proyecto multigrado.',
   performance_indicators:[`Aplica y registra: ${p.pda_official}`],
  },
  expected_performance:p.pda_official,
  observable_evidence_conditions:[`Registro observable para grado ${p.grade}`],
  possible_project_contribution:`Aporte del grado ${p.grade} para la propuesta común`,
  integration_strength:'DIRECT',
  integration_reason:'Aporte directo al resultado común escolar.',
 }));
 blueprint.grade_contributions=SIX_GRADE_PDAS.map(p=>({
  contribution_id:`grade_${p.grade}`,
  grade:p.grade,
  curriculum_mode:'PDA_SELECTED',
  pda_ids:[p.pda_id],
  learning_role:`Rol del grado ${p.grade}: ${p.pda_official}`,
  project_contribution:`Grado ${p.grade}: ${p.pda_official}`,
  expected_evidence:`Evidencia de grado ${p.grade}: ${p.pda_official}`,
  complexity_level:`Nivel adecuado para grado ${p.grade}`,
  support_need:'Modelado docente y referente visual',
  integration_destination:'outcome_01',
 }));
 const opLines=SIX_GRADE_PDAS.map(p=>{
  if(p.grade===6&&omitGrade6OperationTerms){
   return 'Grado 6: Participa en una charla breve sobre convivencia escolar general sin revisar fuentes ni justicia.';
  }
  return `Grado ${p.grade}: ${p.pda_official}`;
 });
 blueprint.project_stages[1].student_operation=`Indagar consultando al docente y contrastando testimonios escolares. ${opLines.join(' ')}`;
 blueprint.session_progression[1].pda_focus=SIX_GRADE_PDAS.map(p=>p.pda_id);
 blueprint.session_progression[1].expected_output_artifact_ids=['shared_explanations'];
 blueprint.session_progression[0].pda_focus=[];
 blueprint.session_progression[2].pda_focus=[];
 return {constraints,curriculum,methodology,blueprint};
}

function findWordRange(tokens,targetPhrase){
 const words=targetPhrase.match(/[\p{L}\p{N}]+/gu)||[];
 for(let i=0;i<=tokens.length-words.length;i++){
  let match=true;
  for(let j=0;j<words.length;j++){
   if(tokens[i+j][1]!==words[j]){match=false;break;}
  }
  if(match)return [i+1,i+words.length];
 }
 throw Error(`RANGE_NOT_FOUND:${targetPhrase}`);
}

function buildValidPdaChecks(input,{collapseGrade6=false}={}){
 const sources=pdaReferenceSources(input);
 const stageSource=sources.stages.find(s=>s.id==='investigate');
 return SIX_GRADE_PDAS.map(p=>{
  const off=sources.official.find(o=>o.pda_id===p.pda_id);
  const contrib=sources.contributions.find(c=>c.id===`grade_${p.grade}`);
  const end=off.tokens.length;
  const contribRange=[3,contrib.contribution.length];
  const evidenceRange=[5,contrib.evidence.length];
  if(p.grade===6){
   const opRange=findWordRange(stageSource.operation,p.pda_official);
   if(collapseGrade6){
    return {
     pda_id:p.pda_id,grade:6,contribution_ids:['grade_6'],stage_ids:['investigate'],artifact_ids:['shared_explanations'],
     evidence_reason:'Revisión colapsada por error de representación del revisor.',
     bps004:'PASS',bps005:'PASS',
     component_checks:[{
      component_type:0,official_ref:[1,end],anchor_ref:[1,end],
      contribution_id:'grade_6',stage_id:'investigate',
      contribution_ref:contribRange,operation_ref:opRange,evidence_ref:evidenceRange,
      bps004:'PASS',bps005:'PASS',reason:'Colapsó dos cláusulas independientes en una fila.',
     }],
    };
   }
   const splitIdx=off.tokens.findIndex(([,tok])=>tok==='Explica');
   const c1Range=[1,splitIdx];
   const c2Range=[splitIdx+1,end];
   const c1Text=p.pda_official.slice(0,p.pda_official.indexOf('Explica')).trim();
   const c2Text=p.pda_official.slice(p.pda_official.indexOf('Explica')).trim();
   return {
    pda_id:p.pda_id,grade:6,contribution_ids:['grade_6'],stage_ids:['investigate'],artifact_ids:['shared_explanations'],
    evidence_reason:'Cobertura completa por componente en sexto grado.',
    bps004:'PASS',bps005:'PASS',
    component_checks:[
     {component_type:0,official_ref:c1Range,anchor_ref:c1Range,contribution_id:'grade_6',stage_id:'investigate',contribution_ref:findWordRange(contrib.contribution,c1Text),operation_ref:findWordRange(stageSource.operation,c1Text),evidence_ref:findWordRange(contrib.evidence,c1Text),bps004:'PASS',bps005:'PASS',reason:'Indaga con ejemplos e inicial histórica.'},
     {component_type:0,official_ref:c2Range,anchor_ref:c2Range,contribution_id:'grade_6',stage_id:'investigate',contribution_ref:findWordRange(contrib.contribution,c2Text),operation_ref:findWordRange(stageSource.operation,c2Text),evidence_ref:findWordRange(contrib.evidence,c2Text),bps004:'PASS',bps005:'PASS',reason:'Explica vigencia escolar.'},
    ],
   };
  }
  const opRange=findWordRange(stageSource.operation,p.pda_official);
  return {
   pda_id:p.pda_id,grade:p.grade,contribution_ids:[`grade_${p.grade}`],stage_ids:['investigate'],artifact_ids:['shared_explanations'],
   evidence_reason:`Grado ${p.grade} cubierto completamente.`,
   bps004:'PASS',bps005:'PASS',
   component_checks:[{
    component_type:0,official_ref:[1,end],anchor_ref:[1,end],
    contribution_id:`grade_${p.grade}`,stage_id:'investigate',
    contribution_ref:contribRange,operation_ref:opRange,evidence_ref:evidenceRange,
    bps004:'PASS',bps005:'PASS',reason:`Evidencia literal grado ${p.grade}.`,
   }],
  };
 });
}

function buildFullAudit(input,{collapseGrade6=false}={}){
 return {
  audit_version:'LOCAL_EVIDENCE_V1',
  pda_reference_format:PDA_REFERENCE_FORMAT,
  pda_checks:buildValidPdaChecks(input,{collapseGrade6}),
  stage_checks:input.blueprint.project_stages.map(s=>({
   stage_id:s.stage_id,
   operation_quote:s.student_operation,
   artifact_id:s.output_artifact_id,
   criteria_quote:s.acceptance_criteria[0],
   consumed_by:s.consumed_by,
   outcome_link:`Conecta ${s.output_artifact_id} con el resultado común.`,
   bps007:'PASS',
   reason:'Etapa productiva verificada.',
  })),
  methodology_checks:input.methodology.required_operations.map(op=>{
   const stage=input.blueprint.project_stages.find(s=>s.methodology_operations.includes(op));
   return {operation_id:op,stage_ids:[stage.stage_id],operation_quote:stage.student_operation,artifact_ids:[stage.output_artifact_id],evidence_reason:'Operación cubierta en etapa.',bps008:'PASS'};
  }),
  findings:['BPS-001','BPS-002','BPS-003','BPS-006','BPS-009','BPS-010','BPS-011','BPS-012'].map(rule_id=>({
   rule_id,severity:'CRITICAL',status:'PASS',scope:'blueprint',observed:'Cumple integralmente.',expected:'Regla semántica verificada.',
  })),
 };
}

test('6th-grade NEM punctuation (initials, semicolon examples, inquiry enumerations) stays valid while true multi-clause merges stay NOT_EVALUABLE',()=>{
 assert.equal(hasIndependentClauseBreak('Indaga sobre Francisco I. Madero y derechos sociales.'),false);
 assert.equal(hasIndependentClauseBreak('Explica acuerdos históricos; por ejemplo, democracia y justicia.'),false);
 assert.equal(hasIndependentClauseBreak('Formula preguntas como ¿qué pasa en el aula?, ¿cómo viven sus acuerdos?'),false);
 assert.equal(hasIndependentClauseBreak('Indaga sobre Francisco I. Madero y acuerdos históricos; por ejemplo, democracia y justicia. Explica su vigencia escolar.'),true);
 assert.equal(hasIndependentClauseBreak('Investiga la historia comunitaria; compara sus cambios en el tiempo.'),true);

 const input=buildSixGradeInput();
 const validAudit=buildFullAudit(input,{collapseGrade6:false});
 const resolvedValid=resolvePdaReviewReferences(input,validAudit);
 const g6Valid=resolvedValid.pda_checks.find(row=>row.grade===6);
 assert.equal(g6Valid.component_checks.length,2);
 assert.equal(g6Valid.component_checks.map(c=>c.official_span).join(''),SIX_GRADE_PDAS[5].pda_official);
 assert.deepEqual(
  applyEvidenceAudit(input,resolvedValid).filter(f=>['BPS-004','BPS-005'].includes(f.rule_id)).map(f=>f.status),
  ['PASS','PASS']
 );

 const collapsedAudit=buildFullAudit(input,{collapseGrade6:true});
 const resolvedCollapsed=resolvePdaReviewReferences(input,collapsedAudit);
 const findings=applyEvidenceAudit(input,resolvedCollapsed).filter(f=>['BPS-004','BPS-005'].includes(f.rule_id));
 assert.deepEqual(findings.map(f=>f.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
 const [target]=buildPdaCoverageRepairTargets(input,resolvedCollapsed);
 assert.equal(target.owner_grade,6);
 assert.equal(target.failure_category,'REPRESENTATION_OR_TRACEABILITY_ONLY');
 assert.equal(target.representation_only,true);
 assert.ok(target.component_targets[0].missing_requirements.includes('OFFICIAL_SPAN_MERGES_INDEPENDENT_CLAUSES'));
});

test('narrow anchor_ref and missing outer stage/artifact summaries resolve deterministically only when immutable quotes already ground the span',()=>{
 const input=buildSixGradeInput();
 const audit=buildFullAudit(input,{collapseGrade6:false});
 const g6=audit.pda_checks.find(row=>row.grade===6);
 g6.stage_ids=[];
 g6.artifact_ids=[];
 g6.component_checks[0].anchor_ref=[1,1];
 const resolved=resolvePdaReviewReferences(input,audit);
 assert.deepEqual(
  applyEvidenceAudit(input,resolved).filter(f=>['BPS-004','BPS-005'].includes(f.rule_id)).map(f=>f.status),
  ['PASS','PASS']
 );

 // Contrast: recut operation_ref that omits required span terms MUST remain NOT_EVALUABLE (never expands operation_ref).
 const recut=buildFullAudit(input,{collapseGrade6:false});
 const g6Recut=recut.pda_checks.find(row=>row.grade===6);
 g6Recut.component_checks[0].operation_ref=[g6Recut.component_checks[0].operation_ref[0],g6Recut.component_checks[0].operation_ref[0]+1];
 const resolvedRecut=resolvePdaReviewReferences(input,recut);
 assert.deepEqual(
  applyEvidenceAudit(input,resolvedRecut).filter(f=>['BPS-004','BPS-005'].includes(f.rule_id)).map(f=>f.status),
  ['NOT_EVALUABLE','NOT_EVALUABLE']
 );
});

test('6-grade Blueprint with Grades 1-5 PASS and Grade 6 representation-only NOT_EVALUABLE uses targeted PDA re-review without regenerating Grades 1-5',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 const input=buildSixGradeInput();
 const {blueprint,...sources}=input;
 const calls=[];
 let reviewCalls=0;
 try{
  const provider=async(task,_sources,options={})=>{
   calls.push({task,reviewFocus:options.reviewFocus||null,retryTargets:options.pdaRepresentationRetryTargets||null});
   if(task==='GENERATE')return {output:structuredClone(blueprint),telemetry:{task}};
   if(task==='REVIEW'){
    reviewCalls++;
    if(reviewCalls===1)return {output:buildFullAudit(input,{collapseGrade6:true}),telemetry:{task}};
    assert.equal(options.reviewFocus,'PDA');
    assert.equal(options.pdaRepresentationRetryTargets?.length,1);
    assert.equal(options.pdaRepresentationRetryTargets[0].owner_grade,6);
    const validG6=buildValidPdaChecks(input,{collapseGrade6:false}).find(row=>row.grade===6);
    return {output:{audit_version:'LOCAL_EVIDENCE_V1',pda_reference_format:PDA_REFERENCE_FORMAT,pda_checks:[validG6],stage_checks:[],methodology_checks:[],findings:[]},telemetry:{task}};
   }
   assert.fail(`REPAIR must not run when targeted PDA re-review resolves representation-only failure (got ${task})`);
  };
  const result=await generateShadow(sources,{},provider);
  assert.equal(result.status,'APPROVED');
  assert.equal(result.revisions.length,1);
  assert.equal(calls.filter(c=>c.task==='REPAIR').length,0);
  assert.equal(calls.filter(c=>c.task==='REVIEW').length,2);
 }finally{
  if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
 }
});

test('6-grade representation-only retry never turns a still-invalid review into PASS',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 const input=buildSixGradeInput();
 const {blueprint,...sources}=input;
 try{
  const provider=async(task,_sources,options={})=>{
   if(task==='GENERATE')return {output:structuredClone(blueprint),telemetry:{task}};
   if(task==='REVIEW')return {output:buildFullAudit(input,{collapseGrade6:true}),telemetry:{task}};
   if(task==='REPAIR')return {output:structuredClone(options.repair.previous_blueprint),telemetry:{task}};
   throw Error(`UNEXPECTED_TASK:${task}`);
  };
  const result=await generateShadow(sources,{},provider);
  assert.equal(result.status,'NEEDS_REPAIR');
  assert.equal(result.revisions.at(-1).gate.status,'NOT_EVALUABLE');
 }finally{
  if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
 }
});

test('6-grade real pedagogical gap in Grade 6 preserves approved Grades 1-5 in targeted REPAIR prompt and skips representation retry',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 const input=buildSixGradeInput({omitGrade6OperationTerms:true});
 const {blueprint,...sources}=input;
 let capturedRepair=null;
 const reviewFocuses=[];
 try{
  const provider=async(task,_sources,options={})=>{
   if(task==='GENERATE')return {output:structuredClone(blueprint),telemetry:{task}};
   if(task==='REVIEW'){
    reviewFocuses.push(options.reviewFocus||'ALL');
    const sourcesRef=pdaReferenceSources(input);
    const stageSource=sourcesRef.stages.find(s=>s.id==='investigate');
    const pdaChecks=SIX_GRADE_PDAS.map(p=>{
     const off=sourcesRef.official.find(o=>o.pda_id===p.pda_id);
     const contrib=sourcesRef.contributions.find(c=>c.id===`grade_${p.grade}`);
     const end=off.tokens.length;
     const contribRange=[3,contrib.contribution.length];
     const evidenceRange=[5,contrib.evidence.length];
     if(p.grade===6){
      const missingOpRange=findWordRange(stageSource.operation,'Participa en una charla breve');
      return {
       pda_id:p.pda_id,grade:6,contribution_ids:['grade_6'],stage_ids:['investigate'],artifact_ids:['shared_explanations'],
       evidence_reason:'Falta cobertura operativa en sexto grado.',
       bps004:'NOT_EVALUABLE',bps005:'NOT_EVALUABLE',
       component_checks:[{component_type:0,official_ref:[1,end],anchor_ref:[1,3],contribution_id:'grade_6',stage_id:'investigate',contribution_ref:contribRange,operation_ref:missingOpRange,evidence_ref:evidenceRange,bps004:'NOT_EVALUABLE',bps005:'NOT_EVALUABLE',reason:'La operación no cubre el PDA.'}],
      };
     }
     const opRange=findWordRange(stageSource.operation,p.pda_official);
     return {
      pda_id:p.pda_id,grade:p.grade,contribution_ids:[`grade_${p.grade}`],stage_ids:['investigate'],artifact_ids:['shared_explanations'],
      evidence_reason:`Grado ${p.grade} aprobado.`,
      bps004:'PASS',bps005:'PASS',
      component_checks:[{component_type:0,official_ref:[1,end],anchor_ref:[1,end],contribution_id:`grade_${p.grade}`,stage_id:'investigate',contribution_ref:contribRange,operation_ref:opRange,evidence_ref:evidenceRange,bps004:'PASS',bps005:'PASS',reason:'Aprobado.'}],
     };
    });
    const full=buildFullAudit(buildSixGradeInput({omitGrade6OperationTerms:false}),{collapseGrade6:false});
    return {output:{...full,stage_checks:input.blueprint.project_stages.map(s=>({stage_id:s.stage_id,operation_quote:s.student_operation,artifact_id:s.output_artifact_id,criteria_quote:s.acceptance_criteria[0],consumed_by:s.consumed_by,outcome_link:`Conecta ${s.output_artifact_id} con el resultado común.`,bps007:'PASS',reason:'Etapa productiva verificada.'})),methodology_checks:input.methodology.required_operations.map(op=>{const stage=input.blueprint.project_stages.find(s=>s.methodology_operations.includes(op));return {operation_id:op,stage_ids:[stage.stage_id],operation_quote:stage.student_operation,artifact_ids:[stage.output_artifact_id],evidence_reason:'Operación cubierta en etapa.',bps008:'PASS'};}),pda_checks:pdaChecks},telemetry:{task}};
   }
   assert.equal(task,'REPAIR');
   return callProvider(task,_sources,{
    ...options,
    endpoint:'https://example.test/plan-project-blueprint-v1-shadow',
    token:'synthetic-unit-test-token',
    fetchImpl:async(_url,init)=>{
     const body=JSON.parse(init.body);
     capturedRepair=body.prompt.repair;
     return new Response(JSON.stringify({output:capturedRepair.previous_blueprint}),{status:200,headers:{'content-type':'application/json'}});
    },
   });
  };
  const result=await generateShadow(sources,{},provider);
  assert.equal(result.status,'NEEDS_REPAIR');
 }finally{
  if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
 }
 assert.equal(reviewFocuses.includes('PDA'),false,'real pedagogical coverage gap must not waste a representation-only PDA retry');
 assert.ok(capturedRepair,'REPAIR must be invoked for real pedagogical coverage gap');
 assert.deepEqual(capturedRepair.preserved_approved.approved_grades,[1,2,3,4,5]);
 assert.deepEqual(capturedRepair.preserved_approved.approved_pda_ids,SIX_GRADE_PDAS.slice(0,5).map(p=>p.pda_id));
 assert.equal(capturedRepair.pda_coverage_targets.length,1);
 assert.equal(capturedRepair.pda_coverage_targets[0].owner_grade,6);
 assert.equal(capturedRepair.pda_coverage_targets[0].failure_category,'PEDAGOGICAL_COVERAGE_GAP');
 assert.equal(capturedRepair.pda_coverage_targets[0].representation_only,false);
 assert.ok(capturedRepair.pda_coverage_targets[0].missing_in_operation.length>0);

 // Direct check of preservation helper.
 const cleanInput=buildSixGradeInput();
 const resolvedGap=resolvePdaReviewReferences(cleanInput,buildFullAudit(cleanInput,{collapseGrade6:true}));
 const preserved=buildApprovedBlueprintPreservation(cleanInput,resolvedGap);
 assert.deepEqual(preserved.approved_grades,[1,2,3,4,5]);
 assert.deepEqual(preserved.approved_pda_ids,SIX_GRADE_PDAS.slice(0,5).map(p=>p.pda_id));
 assert.deepEqual(preserved.approved_contribution_ids,['grade_1','grade_2','grade_3','grade_4','grade_5']);
});

test('pdaReferenceSources exposes exact per-field max_token bounds and diagnosePdaContentGrounding detects pda_focus stage misalignment',()=>{
 const input=buildSixGradeInput();
 const sources=pdaReferenceSources(input);
 assert.equal(sources.official[0].max_token,sources.official[0].tokens.length);
 assert.equal(sources.contributions[0].contribution_max_token,sources.contributions[0].contribution.length);
 assert.equal(sources.contributions[0].evidence_max_token,sources.contributions[0].evidence.length);
 assert.equal(sources.stages[0].operation_max_token,sources.stages[0].operation.length);
 const cleanGrounding=diagnosePdaContentGrounding(input);
 assert.equal(cleanGrounding.gaps.length,0);
 assert.equal(cleanGrounding.grounded_pda_ids.length,6);

 // Misalign Grade 6 PDA to session 0 while its operation still lives in stage 'investigate' (session 1).
 const misaligned=buildSixGradeInput();
 misaligned.blueprint.session_progression[1].pda_focus=SIX_GRADE_PDAS.slice(0,5).map(p=>p.pda_id);
 misaligned.blueprint.session_progression[0].pda_focus=['F5-ENS-6-065'];
 const diag=diagnosePdaContentGrounding(misaligned);
 assert.equal(diag.grounded_pda_ids.length,5);
 assert.equal(diag.gaps.length,1);
 assert.equal(diag.gaps[0].pda_id,'F5-ENS-6-065');
 assert.ok(diag.gaps[0].missing_in_operation.length>0);
 assert.equal(diag.gaps[0].other_stages_with_fewer_missing[0].stage_id,'investigate');
 assert.equal(diag.gaps[0].other_stages_with_fewer_missing[0].missing_count,0);
});

const RUN_30074274_PDAS=[
 {pda_id:'F3-SPC-1-011',grade:1,field:'Saberes y Pensamiento Científico',content_official:'Impacto de las actividades humanas en el entorno natural.',pda_official:'Identifica actividades personales, familiares y de la comunidad que impactan en la naturaleza y en la salud de las personas, las registra y clasifica como positivas o negativas.'},
 {pda_id:'F3-SPC-2-012',grade:2,field:'Saberes y Pensamiento Científico',content_official:'Impacto de las actividades humanas en el entorno natural.',pda_official:'Identifica, describe y participa en acciones y prácticas socioculturales para disminuir el impacto en plantas, animales, agua, suelo y aire y cuidar el entorno natural.'},
 {pda_id:'F4-SPC-3-017',grade:3,field:'Saberes y Pensamiento Científico',content_official:'Impacto de las actividades humanas en la naturaleza y en la salud.',pda_official:'Propone y practica acciones que favorecen el cuidado de la naturaleza, la salud de las personas y el bienestar animal.'},
 {pda_id:'F4-SPC-4-020',grade:4,field:'Saberes y Pensamiento Científico',content_official:'Impacto de las actividades humanas en la naturaleza y en la salud.',pda_official:'Propone y practica acciones de consumo responsable para prevenir o mitigar la contaminación de agua, aire y suelo, así como la generación de residuos sólidos.'},
 {pda_id:'F5-DHC-5-019',grade:5,field:'De lo Humano y lo Comunitario',content_official:'Acciones individuales que repercuten en la conservación y mejora de la salud.',pda_official:'Construye alternativas saludables y sostenibles asociadas con hábitos de higiene personal y limpieza de los espacios, para promover la toma de conciencia sobre su impacto en el bienestar personal y social.'},
 {pda_id:'F5-SPC-6-023',grade:6,field:'Saberes y Pensamiento Científico',content_official:'Pérdida de biodiversidad y problemas medio ambientales.',pda_official:'Indaga y propone acciones orientadas a promover el consumo responsable en la escuela, familia y comunidad para favorecer estilos de vida sustentables y el bienestar común.'},
];

function buildRun30074274EvidenceInput({repaired=false}={}){
 const raw=baseFixture();
 const constraints=makeConstraints({
  ...raw.constraints,
  grades:[1,2,3,4,5,6],
  selected_pda_ids:RUN_30074274_PDAS.map(p=>p.pda_id),
  students_by_grade:{'1':4,'2':4,'3':4,'4':4,'5':4,'6':4},
 });
 const curriculum=makeSnapshot({
  corpus_version_or_provenance:raw.curriculum.corpus_version_or_provenance,
  pdas:RUN_30074274_PDAS.map(p=>({...p,verification_status:'Verificado'})),
  ltg:[],
 });
 const methodology=raw.methodology;
 const blueprint=structuredClone(raw.blueprint);
 blueprint.source=sourceBinding({constraints,curriculum,methodology});
 const evidenceByGrade=repaired?{
  1:'Cuaderno con la identificación, el registro gráfico y la clasificación de las actividades personales, familiares y de la comunidad que impactan en la naturaleza y en la salud de las personas como positivas o negativas.',
  2:'Cuaderno con la identificación y descripción detallada y participación activa en acciones y prácticas socioculturales para disminuir el impacto en plantas, animales, agua, suelo y aire y cuidar el entorno natural.',
  3:'Ecoladrillos armados y registro de propuestas y práctica de acciones en el cuaderno que favorecen el cuidado de la naturaleza, la salud de las personas y el bienestar animal.',
  4:'Tabla de registro de residuos y prototipo de compactador acompañado de propuesta y práctica de acciones de consumo responsable para prevenir o mitigar la contaminación de agua, aire y suelo, así como la generación de residuos sólidos.',
  5:'Plan de brigadas y registro de construcción de alternativas saludables y sostenibles asociadas con hábitos de higiene personal y limpieza de los espacios, para promover la toma de conciencia sobre su impacto en el bienestar personal y social.',
  6:'Informe de indagación y propuesta documentada de acciones orientadas a promover el consumo responsable en la escuela, familia y comunidad para favorecer estilos de vida sustentables y el bienestar común.',
 }:{
  1:'Cuaderno con el registro gráfico y la clasificación de las actividades personales, familiares y de la comunidad que impactan en la naturaleza y en la salud de las personas como positivas o negativas.',
  2:'Descripción detallada en el cuaderno y participación activa en acciones y prácticas socioculturales para disminuir el impacto en plantas, animales, agua, suelo y aire y cuidar el entorno natural.',
  3:'Ecoladrillos armados y propuestas prácticas registradas en el cuaderno que favorecen el cuidado de la naturaleza, la salud de las personas y el bienestar animal.',
  4:'Tabla de registro de residuos y prototipo de compactador acompañado de acciones de consumo responsable para prevenir o mitigar la contaminación de agua, aire y suelo, así como la generación de residuos sólidos.',
  5:'Plan de brigadas y registro de alternativas saludables y sostenibles asociadas con hábitos de higiene personal y limpieza de los espacios, para promover la toma de conciencia sobre su impacto en el bienestar personal y social.',
  6:'Informe de indagación y propuesta documentada de acciones orientadas a promover el consumo responsable en la escuela, familia y comunidad para favorecer estilos de vida sustentables y el bienestar común.',
 };
 blueprint.pda_analysis=RUN_30074274_PDAS.map(p=>({
  pda_id:p.pda_id,grade:p.grade,official_text:p.pda_official,
  central_cognitive_action:p.pda_official.split(/\s+/u)[0].toUpperCase(),
  cognitive_interpretation:{official_text_basis:p.pda_official,reasoning:'Interpretación directa del desempeño oficial.',performance_indicators:[p.pda_official]},
  expected_performance:p.pda_official,observable_evidence_conditions:[evidenceByGrade[p.grade]],
  possible_project_contribution:`Aporte grado ${p.grade}`,integration_strength:'DIRECT',integration_reason:'Aporte directo al proyecto.',
 }));
 blueprint.grade_contributions=RUN_30074274_PDAS.map(p=>({
  contribution_id:`grade_${p.grade}`,grade:p.grade,curriculum_mode:'PDA_SELECTED',pda_ids:[p.pda_id],
  learning_role:`Rol grado ${p.grade}`,
  project_contribution:`Grado ${p.grade}: ${p.pda_official}`,
  expected_evidence:evidenceByGrade[p.grade],
  complexity_level:`Nivel grado ${p.grade}`,support_need:'Acompañamiento docente',integration_destination:'outcome_01',
 }));
 blueprint.project_stages[1].student_operation=`Recorrido y análisis grupal. ${RUN_30074274_PDAS.map(p=>`Grado ${p.grade}: ${p.pda_official}`).join(' ')}`;
 blueprint.session_progression[1].pda_focus=RUN_30074274_PDAS.map(p=>p.pda_id);
 blueprint.session_progression[1].expected_output_artifact_ids=['shared_explanations'];
 blueprint.session_progression[0].pda_focus=[];
 blueprint.session_progression[2].pda_focus=[];
 return {constraints,curriculum,methodology,blueprint};
}

function buildRun30074274ReviewerAudit(input){
 const sources=pdaReferenceSources(input);
 const stageSource=sources.stages.find(s=>s.id==='investigate');
 return {
  audit_version:'LOCAL_EVIDENCE_V1',
  pda_reference_format:PDA_REFERENCE_FORMAT,
  pda_checks:RUN_30074274_PDAS.map(p=>{
   const off=sources.official.find(o=>o.pda_id===p.pda_id);
   const contrib=sources.contributions.find(c=>c.id===`grade_${p.grade}`);
   const opRange=findWordRange(stageSource.operation,p.pda_official);
   return {
    pda_id:p.pda_id,grade:p.grade,contribution_ids:[`grade_${p.grade}`],stage_ids:['investigate'],artifact_ids:['shared_explanations'],
    evidence_reason:`Revisor marcó PASS individual para grado ${p.grade}.`,bps004:'PASS',bps005:'PASS',
    component_checks:[{
     component_type:0,official_ref:[1,off.max_token],anchor_ref:[1,off.max_token],
     contribution_id:`grade_${p.grade}`,stage_id:'investigate',
     contribution_ref:[1,contrib.contribution_max_token],operation_ref:opRange,evidence_ref:[1,contrib.evidence_max_token],
     bps004:'PASS',bps005:'PASS',reason:'Cobertura verificada por el revisor.',
    }],
   };
  }),
  stage_checks:input.blueprint.project_stages.map(s=>({
   stage_id:s.stage_id,operation_quote:s.student_operation,artifact_id:s.output_artifact_id,
   criteria_quote:s.acceptance_criteria[0],consumed_by:s.consumed_by,outcome_link:'Conexión verificada.',bps007:'PASS',
  })),
  methodology_checks:input.methodology.required_operations.map(op=>{
   const stage=input.blueprint.project_stages.find(s=>s.methodology_operations.includes(op));
   return {operation_id:op,stage_ids:[stage.stage_id],operation_quote:stage.student_operation,artifact_ids:[stage.output_artifact_id],evidence_reason:'Operación cubierta.',bps008:'PASS'};
  }),
  findings:['BPS-001','BPS-002','BPS-003','BPS-006','BPS-009','BPS-010','BPS-011','BPS-012'].map(rule_id=>({
   rule_id,severity:'CRITICAL',status:'PASS',scope:'blueprint',observed:'Cumple.',expected:'Regla verificada.',
  })),
 };
}

test('run 30074274 regression: individual PASS overridden to NOT_EVALUABLE when expected_evidence omits PDA terms, and repaired natural Spanish nominalization order passes BPS-004/BPS-005',()=>{
 // 1) Exact stored 30074274 Rev 1/Rev 2 evidence MUST still stay NOT_EVALUABLE (no gate weakening).
 const ungrounded=buildRun30074274EvidenceInput({repaired:false});
 const resolvedUngrounded=resolvePdaReviewReferences(ungrounded,buildRun30074274ReviewerAudit(ungrounded));
 const ungroundedFindings=applyEvidenceAudit(ungrounded,resolvedUngrounded).filter(f=>['BPS-004','BPS-005'].includes(f.rule_id));
 assert.deepEqual(ungroundedFindings.map(f=>f.status),['NOT_EVALUABLE','NOT_EVALUABLE']);

 const targets=buildPdaCoverageRepairTargets(ungrounded,resolvedUngrounded);
 assert.deepEqual(targets.map(t=>t.owner_grade),[1,2,3,4,5]);
 assert.ok(targets.every(t=>t.reviewer_overridden_by_local_evidence===true));
 assert.ok(targets.every(t=>t.missing_in_contribution.length===0&&t.missing_in_operation.length===0&&t.missing_in_evidence.length>0));
 assert.ok(targets.every(t=>t.required_field_updates.length===1&&t.required_field_updates[0].field==='grade_contributions.expected_evidence'));
 assert.deepEqual(buildApprovedBlueprintPreservation(ungrounded,resolvedUngrounded).approved_grades,[6]);

 // 2) Once expected_evidence includes the missing terms (even with Spanish nominalization
 // fronting "registro y clasificación" before "actividades" in Grade 1), both
 // diagnosePdaContentGrounding and applyEvidenceAudit agree on PASS.
 const repaired=buildRun30074274EvidenceInput({repaired:true});
 const grounding=diagnosePdaContentGrounding(repaired);
 assert.equal(grounding.gaps.length,0);
 assert.equal(grounding.grounded_pda_ids.length,6);
 const resolvedRepaired=resolvePdaReviewReferences(repaired,buildRun30074274ReviewerAudit(repaired));
 const repairedFindings=applyEvidenceAudit(repaired,resolvedRepaired).filter(f=>['BPS-004','BPS-005'].includes(f.rule_id));
 assert.deepEqual(repairedFindings.map(f=>f.status),['PASS','PASS']);

 // 3) Anti-gaming: replacing Grade 1's "identificación" with an ungrounded paraphrase MUST fail.
 const paraphrased=buildRun30074274EvidenceInput({repaired:true});
 paraphrased.blueprint.grade_contributions[0].expected_evidence=paraphrased.blueprint.grade_contributions[0].expected_evidence.replace('identificación','revisión general');
 const resolvedParaphrased=resolvePdaReviewReferences(paraphrased,buildRun30074274ReviewerAudit(paraphrased));
 const paraphrasedFindings=applyEvidenceAudit(paraphrased,resolvedParaphrased).filter(f=>['BPS-004','BPS-005'].includes(f.rule_id));
 assert.deepEqual(paraphrasedFindings.map(f=>f.status),['NOT_EVALUABLE','NOT_EVALUABLE']);
});

test('run 30074274 regression: semantic REPAIR prompt explicitly mandates updating expected_evidence even when reviewer_status is PASS',async()=>{
 const oldRun=process.env.MULTIPLAN_SHADOW_RUN,oldNode=process.env.NODE_ENV;
 process.env.MULTIPLAN_SHADOW_RUN='1';process.env.NODE_ENV='test';
 const ungrounded=buildRun30074274EvidenceInput({repaired:false});
 const repaired=buildRun30074274EvidenceInput({repaired:true});
 const {blueprint,...sources}=ungrounded;
 let capturedRepair=null;
 let reviewCount=0;
 try{
  const provider=async(task,_sources,options={})=>{
   if(task==='GENERATE')return {output:structuredClone(blueprint),telemetry:{task}};
   if(task==='REVIEW'){
    reviewCount++;
    const currentInput=reviewCount===1?ungrounded:repaired;
    return {output:buildRun30074274ReviewerAudit(currentInput),telemetry:{task}};
   }
   assert.equal(task,'REPAIR');
   return callProvider(task,_sources,{
    ...options,
    endpoint:'https://example.test/plan-project-blueprint-v1-shadow',
    token:'synthetic-unit-test-token',
    fetchImpl:async(_url,init)=>{
     capturedRepair=JSON.parse(init.body).prompt.repair;
     return new Response(JSON.stringify({output:structuredClone(repaired.blueprint)}),{status:200,headers:{'content-type':'application/json'}});
    },
   });
  };
  const result=await generateShadow(sources,{},provider);
  assert.equal(result.status,'APPROVED');
  assert.equal(result.revisions.length,2);
 }finally{
  if(oldRun===undefined)delete process.env.MULTIPLAN_SHADOW_RUN;else process.env.MULTIPLAN_SHADOW_RUN=oldRun;
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
 }
 assert.ok(capturedRepair);
 assert.match(capturedRepair.instruction,/OBLIGATORIO CUANDO missing_in_evidence NO ESTÁ VACÍO/);
 assert.match(capturedRepair.instruction,/reviewer_overridden_by_local_evidence/);
 assert.equal(capturedRepair.pda_coverage_targets.length,5);
 assert.ok(capturedRepair.pda_coverage_targets.every(t=>t.required_field_updates[0].field==='grade_contributions.expected_evidence'));
});
