import {buildBlueprintEvidenceTrace,publicBlueprintEvidenceTrace,createBlueprintEvidenceTransport} from './evidence-trace.mjs';
import {compileAuthoring,assertCompositionOutcomeAuthoring,compositionOutcomeDiagnostics} from './authoring-proposal.mjs';
import {compileConstruction} from './construction.mjs';
import {gradeContributionRepair} from './grade-contribution-contract.mjs';
import {traceGradeCoverage} from './grade-coverage-trace.mjs';
import {applyEvidenceAudit,stageReviewTelemetry,buildPdaCoverageRepairTargets,buildApprovedBlueprintPreservation,resolvePdaReviewReferences,diagnosePdaContentGrounding} from './semantic-evidence.mjs';
import {randomUUID} from 'node:crypto';
import {assertContract,hash,deepFreeze,sourceBinding} from './contracts.mjs';
import {blueprintGate,semanticInputHash,functionalDiagnostics} from './gate.mjs';
import {callProvider} from './provider.mjs';
import {assertProjectCompositionBinding,bindProjectCompositionToBlueprint} from '../project-composition-v1/blueprint-binding.mjs';
export function structuralDiff(a,b,path='$'){
 if(JSON.stringify(a)===JSON.stringify(b))return [];
 if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b))return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>structuralDiff(a[k],b[k],`${path}.${k}`));
 return [{changed_field:path,previous_value:a??null,new_value:b??null}];
}
export async function reviewBlueprint(input,options={},provider=callProvider){
 if(options.reviewFocus==='PDA'||options.reviewFocus==='STAGES'){
  const r=await provider('REVIEW',input,{...options,reviewFocus:options.reviewFocus});
  if(options.reviewFocus==='STAGES'){
   const merged={audit_version:'LOCAL_EVIDENCE_V1',...(options.baseAudit||{}),stage_checks:r.output?.stage_checks||options.baseAudit?.stage_checks||[]};
   return {input_hash:semanticInputHash(input),findings:applyEvidenceAudit(input,merged),audit:merged,telemetry:{...r.telemetry,targeted_stages_rereview:true,stages_review:stageReviewTelemetry(r.output,r.telemetry)}};
  }
  const rawAudit={audit_version:'LOCAL_EVIDENCE_V1',...(options.baseAudit||{}),pda_checks:r.output?.pda_checks||[]};
  if(r.output?.pda_reference_format)rawAudit.pda_reference_format=r.output.pda_reference_format;
  const resolved=rawAudit.audit_version?resolvePdaReviewReferences(input,rawAudit):rawAudit;
  const targetIds=new Set((options.pdaRepresentationRetryTargets||[]).map(t=>t.pda_id));
  if(targetIds.size&&Array.isArray(options.baseAudit?.pda_checks)){
   const replacedById=new Map((resolved.pda_checks||[]).filter(c=>targetIds.has(c?.pda_id)).map(c=>[c.pda_id,c]));
   resolved.pda_checks=options.baseAudit.pda_checks.map(orig=>replacedById.has(orig?.pda_id)?replacedById.get(orig.pda_id):orig);
  }
  return {input_hash:semanticInputHash(input),findings:applyEvidenceAudit(input,resolved),audit:resolved,telemetry:{...r.telemetry,targeted_pda_rereview:true}};
 }
 if(provider!==callProvider){const r=await provider('REVIEW',input,options),audit=r.output.audit_version?resolvePdaReviewReferences(input,r.output):r.output;return {input_hash:semanticInputHash(input),findings:r.output.audit_version?applyEvidenceAudit(input,audit):r.output.findings,audit:r.output.audit_version?audit:null,telemetry:{...r.telemetry,...(r.output.audit_version?{stages_review:stageReviewTelemetry(r.output,r.telemetry)}:{})}}}
 const audit={audit_version:'LOCAL_EVIDENCE_V1'},calls=[];
 const combined=options.combineBlueprintReview===true&&!options.durableEvidence&&input.blueprint.project_stages.length<=8&&input.methodology.required_operations.length<=12;
 const reviewFocuses=combined?['GLOBAL','PDA','STAGES_METHOD']:['GLOBAL','PDA','STAGES','METHOD'];
 for(const reviewFocus of reviewFocuses){
  try{const r=await provider('REVIEW',input,{...options,reviewFocus});Object.assign(audit,r.output);calls.push({...r.telemetry,...(['STAGES','STAGES_METHOD'].includes(reviewFocus)?{stages_review:stageReviewTelemetry(r.output,r.telemetry)}:{})})}
  catch(e){e.telemetry={...e.telemetry,completed_review_calls:calls};throw e}
 }
 const resolvedAudit=resolvePdaReviewReferences(input,audit);
 return {input_hash:semanticInputHash(input),findings:applyEvidenceAudit(input,resolvedAudit),audit:resolvedAudit,telemetry:{task:'REVIEW',provider:'google',model:calls[0].model,prompt_version:calls[0].prompt_version,input_hash:semanticInputHash(input),output_hash:hash(resolvedAudit),latency_ms:calls.reduce((n,c)=>n+c.latency_ms,0),calls}};
}
export function assertApproved(envelope){
 if(envelope.status!=='APPROVED'||envelope.gate.status!=='PASS'||hash(envelope.blueprint)!==envelope.approved_blueprint_hash||envelope.gate.evaluated_blueprint_hash!==envelope.approved_blueprint_hash)throw Error('APPROVED_BLUEPRINT_TAMPERED_OR_NOT_APPROVED');return true;
}
export async function generateShadow(sources,options={},provider=callProvider){
 if(Object.keys(sources).sort().join(',')!=='constraints,curriculum,methodology')throw Error('ONLY_SOURCE_ARTIFACTS_ALLOWED_NO_LEGACY_PLAN');
 for(const [name,key] of [['TeacherConstraintsV1','constraints'],['CurriculumSnapshotV1','curriculum'],['MethodologyDecisionV1','methodology']])assertContract(name,sources[key]);
 const frozen=deepFreeze(structuredClone(sources)),revisions=[],telemetry=[],errors=[],construction_attempts=[];const id=randomUUID();let repairCount=0,constructionRepair=null;
 const traceStore=options.blueprintEvidenceStore||(options.durableEvidence&&provider===callProvider?createBlueprintEvidenceTransport(options):null);
  const projectComposition=options.projectComposition?deepFreeze(structuredClone(options.projectComposition)):null;
 if(projectComposition){
  if(projectComposition.schema_version!=='PROJECT_COMPOSITION_V1')throw Error('PROJECT_COMPOSITION_V1_REQUIRED');
  const expectedCompositionSource=sourceBinding(frozen);
  const actualCompositionSource=projectComposition.source||{};
  for(const key of ['constraints_hash','curriculum_snapshot_hash','methodology_decision_id','methodology_decision_hash']){
   if(actualCompositionSource[key]!==expectedCompositionSource[key])throw Error(`PROJECT_COMPOSITION_SOURCE_MISMATCH:${key}`);
  }
 }
 const downstream=options.downstreamRepair;
 const maxSemanticRevisions=downstream?1:2;
 const maxRevisions=downstream?1:4;
 let semanticRevisions=0;
 let preReviewGroundingRepairs=0;
 for(let revision=1;revision<=maxRevisions;revision++){
  const previous=revisions.at(-1);
  const pdaCoverageTargets=previous?.semantic?.audit?buildPdaCoverageRepairTargets({...frozen,blueprint:previous.blueprint},previous.semantic.audit):[];
  const approvedPreservation=previous?.semantic?.audit?buildApprovedBlueprintPreservation({...frozen,blueprint:previous.blueprint},previous.semantic.audit):null;
   const semanticRepair=previous?{previous_blueprint:previous.blueprint,triggering_rules:[...previous.gate.deterministic_findings,...previous.gate.semantic_findings].filter(x=>x.status!=='PASS'),...(pdaCoverageTargets.length?{pda_coverage_targets:pdaCoverageTargets}:{}),...(approvedPreservation?.approved_pda_ids?.length?{preserved_approved:approvedPreservation}:{}),instruction:pdaCoverageTargets.length?`Repara únicamente los déficits del Blueprint anterior. Trata cada pda_coverage_target como una tarea separada para su owner_grade y pda_id, usando el official_text del snapshot como autoridad.${approvedPreservation?.approved_pda_ids?.length?' CONSERVA INTACTAS las aportaciones (grade_contributions), evidencias y etapas ya aprobadas de los grados/PDA en preserved_approved.approved_pda_ids y los componentes ya aprobados (preserved_component_indices); modifica EXCLUSIVAMENTE los componentes con brecha en pda_coverage_targets para no introducir regresiones en otros grados.':''} ATENCIÓN: aunque reviewer_status indique PASS, si reviewer_overridden_by_local_evidence es true o required_field_updates no está vacío, la auditoría local bloqueó BPS-004 y BPS-005 en NOT_EVALUABLE porque faltan términos curriculares verificables en esos campos; devolver el Blueprint anterior sin modificar esos campos volverá a fallar. Para cada término/componente oficial no anclado o ausente (missing_in_contribution, missing_in_operation, missing_in_evidence), diseña una acción observable y evidencia propia en la aportación del grado propietario y en etapas elegibles que efectivamente desarrollen ese PDA, integrando explícitamente esos términos curriculares oficiales o sus formas verbales/nominales directas en el campo faltante (no basta copiar el término, citarlo, cambiar el estado ni sustituirlo por sinónimos vagos sin acción pedagógica). OBLIGATORIO CUANDO missing_in_evidence NO ESTÁ VACÍO: DEBES MODIFICAR grade_contributions[*].expected_evidence del grado propietario conservando TODOS los términos curriculares ya presentes e incorporando explícitamente TODOS los términos listados en missing_in_evidence (o su sustantivo/verbo directo, por ejemplo: "identificación", "descripción", "participación", "propuesta", "práctica", "construcción", "indagación", "acciones") explicando cómo el producto observable acredita ese desempeño; NO elimines términos ya cubiertos y NO devuelvas expected_evidence sin cambios. OBLIGATORIO CUANDO missing_in_contribution NO ESTÁ VACÍO: DEBES MODIFICAR grade_contributions[*].project_contribution del grado propietario conservando los términos ya presentes e integrando TODOS los términos de missing_in_contribution. OBLIGATORIO CUANDO missing_in_operation NO ESTÁ VACÍO: DEBES MODIFICAR Y AMPLIAR project_stages[*].student_operation de las etapas en eligible_stage_evidence de ese PDA: conserva intacta la oración inicial actual (para que cada coverage.action_quote siga siendo subcadena literal contigua sin romper BPD-019) y AÑADE al final de ese student_operation una cláusula diferenciada explícita del grado propietario ("En esta etapa, X.º grado ...") que ejecute de forma observable TODOS los términos de missing_in_operation. Devolver student_operation o expected_evidence sin cambios volverá a fallar BPS-004 y BPS-005. Cada operación debe realizar el desempeño de forma pedagógicamente auténtica, apropiada al grado y viable dentro de las sesiones y minutos ya autorizados. Conserva las decisiones de composición, pregunta, producto, método, fuentes, límites y secuencia existente. No transfieras evidencia entre grados ni inventes pasos, sesiones, recursos o hechos. Si el desempeño completo no cabe auténticamente en el Blueprint, no simules cobertura: devuelve el Blueprint sin aprobar y deja que la validación existente lo rechace.`:'Repara sólo el Blueprint. Conserva decisiones docentes, texto oficial, método y fuentes. No añadas frases para aparentar PASS.'}:null;
  const repair=constructionRepair||semanticRepair||downstream;constructionRepair=null;
  const task=repair?'REPAIR':'GENERATE';
  if(repair&&projectComposition)repair.binding_final_outcome=structuredClone(projectComposition.final_outcome);

  const blueprintRevision=semanticRevisions+1;
  let r;try{r=await provider(task,frozen,{...options,projectComposition,repair,traceContext:{correlation_id:id,revision:blueprintRevision}})}catch(e){
   errors.push({revision:blueprintRevision,task,error:String(e),code:e.code||'PROVIDER_ERROR'});
   telemetry.push({...e.telemetry,task,error:String(e),repair_count:repairCount});
   break; // Preserve prior revisions; transport failure is not a pedagogical rejection.
  }
  repairCount=downstream?1:revision-1;
  telemetry.push({...r.telemetry,repair_count:repairCount});
  let raw=structuredClone(r.output);
  const rawAuthoringProposal=options.constructionPlan&&options.authoringCompact?structuredClone(raw):null;
  if(options.constructionPlan){
   traceGradeCoverage({phase:'input',revision:blueprintRevision,correlation_id:id,composition_id:projectComposition?.composition_id,telemetry:r.telemetry,proposal:raw,plan:options.constructionPlan});
   try{assertCompositionOutcomeAuthoring(raw,projectComposition,blueprintRevision);const built=options.authoringCompact?compileAuthoring(raw,frozen,options.constructionPlan,{blueprint_id:id,revision:blueprintRevision,projectComposition}):compileConstruction(raw,options.constructionPlan);construction_attempts.push({revision,status:'CONSTRUCTED',...built.record});raw=built.blueprint;}
   catch(e){
    if(e.rule==='BPD-002')traceGradeCoverage({phase:'rejected',revision:blueprintRevision,correlation_id:id,composition_id:projectComposition?.composition_id,telemetry:r.telemetry,proposal:raw,plan:options.constructionPlan,error:e});
    construction_attempts.push({revision,status:'CONSTRUCTION_REJECTED',raw_proposal:raw,rule:e.rule||null,error:String(e),...(e.outcome_binding_diagnostics?{outcome_binding_diagnostics:e.outcome_binding_diagnostics}:{})});
    const repairable=revision<maxRevisions&&semanticRevisions===0&&construction_attempts.filter(a=>a.status==='CONSTRUCTION_REJECTED').length<2&&(e.code==='CONSTRUCTION_REJECTED'||e.code==='AUTHORING_CONTRACT_INVALID'||e.code==='AUTHORING_FIELD_EXCESSIVE_LENGTH'||String(e?.message||e)==='AUTHORING_EVIDENCE_REFERENCE_INVALID');
    if(repairable){constructionRepair={previous_authoring_proposal:structuredClone(raw),...(e.outcome_binding_diagnostics?{outcome_binding_diagnostics:e.outcome_binding_diagnostics}:{}),...(e.functional_profile_targets?{functional_profile_targets:structuredClone(e.functional_profile_targets)}:{}),...(e.coverage_diagnostics?{coverage_diagnostics:structuredClone(e.coverage_diagnostics)}:{}),triggering_rules:[{rule_id:e.rule||e.code||'AUTHORING_CONSTRUCTION',status:'FAIL',scope:'AUTHORING_CONSTRUCTION',observed:String(e),expected:'La propuesta de autoría debe superar sin excepciones el contrato y la construcción local estricta.'}],instruction:'Repara sólo la propuesta de autoría compacta que falló la construcción local. Corrige todas las incidencias reportadas sin alterar fuentes, plan de construcción ni decisiones no relacionadas. Para BPD-019 revisa TODAS las filas coverage contra la versión FINAL de project_stages. Si coverage_diagnostics indica que action_quote se copió de acceptance_criteria o expected_output en lugar de student_operation, reemplaza esa action_quote por una subcadena literal exacta copiada de stage_student_operation (NUNCA de acceptance_criteria ni expected_output). Toda coverage.action_quote que ya era válida en la propuesta anterior se considera inmutable: consérvala carácter por carácter como subcadena literal contigua dentro del student_operation final de su misma etapa. Si necesitas agregar una acción faltante, añádela sin reescribir ni cambiar puntuación o conjunciones de las citas válidas existentes. Sólo modifica una coverage.action_quote previamente inválida cuando sea necesario para que copie exactamente una subcadena literal contigua de la acción final. Antes de devolver la reparación verifica fila por fila que cada action_quote aparezca literalmente en su student_operation final y que cada evidence_ref siga apuntando a expected_output o acceptance_criteria de la misma etapa. No inventes evidencia, no relajes criterios y no cambies metadatos del compilador. Para BPD-019, cuando repares una cobertura inválida, conserva carácter por carácter como subcadena literal contigua cada coverage.action_quote que ya era válida en la propuesta anterior y mantenla dentro del student_operation de su mismo stage_id. Puedes reescribir libremente el resto del student_operation. Modifica únicamente las action_quote que eran inválidas o que deban citar una nueva acción añadida. Antes de responder, verifica todas las filas coverage contra los project_stages finales para confirmar que cada action_quote sigue siendo literal y contigua.'};
     const gradeCoverage=gradeContributionRepair(raw,options.constructionPlan,e);
     if(gradeCoverage){
      constructionRepair.triggering_rules[0].grade_coverage=gradeCoverage;
      constructionRepair.triggering_rules[0].expected='Devuelve la propuesta completa con exactamente una fila grade_contributions por cada expected_grades, incluidos missing_grades. Usa los authored_fields de grade_contribution_contract para describir una aportacion pedagogica concreta, evidencia, complejidad y apoyos de cada grado al mismo proyecto. Los grados sin PDA participan transversalmente sin inventar ni tomar prestados PDA. No escribas los campos que completa el compilador ni omitas o dupliques otros grados.';
     }
     continue;}
    errors.push({revision,task:'CONSTRUCT',code:e.code||'CONSTRUCTION_REJECTED',error:String(e),...(e.outcome_binding_diagnostics?{outcome_binding_diagnostics:e.outcome_binding_diagnostics}:{})});break;
   }
  }
  // Envelope IDs are assigned by the orchestrator, never pedagogy or source fields.
  if(projectComposition){
   raw=bindProjectCompositionToBlueprint(
    raw,
    projectComposition,
    frozen
   );
  }
  const b={...raw,blueprint_id:id,revision:blueprintRevision,status:'DRAFT',gate_result:null};
  const input={...frozen,blueprint:b};let gate=blueprintGate(input),semantic=null,reviewUnavailable=false;
   if(projectComposition){
    try{
     assertProjectCompositionBinding(b,projectComposition,frozen);
    }catch(e){
     const bindingFinding={
      rule_id:'PCB-BINDING',
      severity:'CRITICAL',
      status:'FAIL',
      scope:'project_composition',
      observed:String(e?.message||e)+(String(e?.message||e).startsWith('PCB-003')?' '+JSON.stringify(compositionOutcomeDiagnostics(b,projectComposition,blueprintRevision)):''),
      expected:'El Blueprint debe conservar exactamente el proyecto central, outcome y uso operacional de LTG aprobados por PROJECT_COMPOSITION_V1.'
     };
     gate=deepFreeze({
      ...gate,
      status:'FAIL',
      critical_count:gate.critical_count+1,
      deterministic_findings:[
       ...gate.deterministic_findings,
       bindingFinding
      ]
     });
    }
   }
  // Full gate is rerun after semantic review. Invalid schema is never sent for review.
  if(!gate.deterministic_findings.some(x=>(options.constructionPlan||x.rule_id==='BPD-SCHEMA'||x.rule_id==='PCB-BINDING')&&x.status!=='PASS')){
   if(rawAuthoringProposal&&options.preReviewPdaGroundingRepair!==false&&semanticRevisions===0&&preReviewGroundingRepairs<1&&revision<maxRevisions){
    const grounding=diagnosePdaContentGrounding(input);
    if(grounding.gaps.length>0){
     preReviewGroundingRepairs++;
     construction_attempts.push({revision,status:'PRE_REVIEW_GROUNDING_REPAIR',gap_count:grounding.gaps.length,gap_pda_ids:grounding.gaps.map(g=>g.pda_id),grounded_pda_ids:grounding.grounded_pda_ids});
     constructionRepair={
      previous_authoring_proposal:rawAuthoringProposal,
      preserved_grounded_pda_ids:grounding.grounded_pda_ids,
      pda_grounding_gaps:grounding.gaps,
      triggering_rules:[{rule_id:'PRE_REVIEW_PDA_GROUNDING',status:'NOT_EVALUABLE',scope:'pda_grounding',observed:`${grounding.gaps.length} PDA con términos curriculares oficiales ausentes antes de revisión semántica.`,expected:'Todo PDA seleccionado debe acreditar explícitamente cada término sustantivo de su texto oficial en project_contribution, expected_evidence y el student_operation de sus etapas elegibles según session_progression.pda_focus.'}],
      instruction:`La propuesta de autoría superó la construcción local, pero antes de la revisión semántica se detectaron brechas de anclaje curricular en pda_grounding_gaps. CONSERVA INTACTOS los grados y PDA ya completos listados en preserved_grounded_pda_ids. Repara EXCLUSIVAMENTE los PDA listados en pda_grounding_gaps: 1) OBLIGATORIO si missing_in_contribution no está vacío: enriquece grade_contributions.project_contribution del grado propietario conservando todos los términos ya presentes e integrando explícitamente TODOS los términos oficiales de missing_in_contribution; 2) OBLIGATORIO si missing_in_evidence no está vacío: modifica grade_contributions.expected_evidence del grado propietario conservando TODOS los términos curriculares que ya estaban presentes (no elimines palabras previamente cubiertas) e integrando explícitamente TODOS los términos de missing_in_evidence (o su forma verbal/sustantivo directo: por ejemplo, "identificación" para Identifica, "propuesta y práctica de acciones" para Propone y practica acciones, "construcción" para Construye), especificando cómo el producto observable acredita ese desempeño; NO devuelvas expected_evidence sin cambios; 3) OBLIGATORIO cuando missing_in_operation no está vacío: DEBES MODIFICAR Y AMPLIAR project_stages[*].student_operation de la etapa indicada en eligible_stage_ids (o alinear session_progression[*].pda_focus si other_stages_with_fewer_missing muestra que otra etapa ya tiene esa acción). Para ampliar student_operation SIN romper BPD-019: mantén intacta la oración inicial existente (donde viven las subcadenas coverage.action_quote) y AÑADE AL FINAL del student_operation una nueva oración diferenciada por grado (por ejemplo: "En esta etapa, 1.º grado ...; 4.º grado ...") que ejecute concretamente TODOS los términos listados en missing_in_operation (tienes hasta 4000 caracteres por student_operation). NO devuelvas student_operation ni expected_evidence sin cambios. No inventes recursos, sesiones ni alteres final_outcome ni la composición.`
     };
     continue;
    }
   }
   try{semantic=await reviewBlueprint(input,{...options,projectComposition,traceContext:{correlation_id:id,revision:blueprintRevision}},provider);telemetry.push({...semantic.telemetry,repair_count:revision-1})}catch(e){telemetry.push({...e.telemetry,task:'REVIEW',error:String(e),repair_count:revision-1});reviewUnavailable=true;errors.push({revision:blueprintRevision,task:'REVIEW',code:e.code||'PROVIDER_ERROR',error:String(e)})}
   gate=blueprintGate(input,semantic);
   if(!reviewUnavailable&&options.allowTargetedPdaRereview!==false&&gate.status==='NOT_EVALUABLE'&&gate.deterministic_findings.every(x=>x.status==='PASS')&&gate.semantic_findings.every(x=>x.status==='PASS'||(['BPS-004','BPS-005','BPS-007'].includes(x.rule_id)&&x.status==='NOT_EVALUABLE'))&&gate.semantic_findings.some(x=>['BPS-004','BPS-005'].includes(x.rule_id)&&x.status==='NOT_EVALUABLE')&&semantic?.audit){
    const repTargets=buildPdaCoverageRepairTargets(input,semantic.audit);
    if(repTargets.length>0&&repTargets.every(t=>t.representation_only===true)){
     try{
      const retried=await reviewBlueprint(input,{...options,reviewFocus:'PDA',baseAudit:semantic.audit,pdaRepresentationRetryTargets:repTargets.map(t=>({pda_id:t.pda_id,owner_grade:t.owner_grade,local_reasons:t.local_reasons,unanchored_terms:(t.unanchored_official_terms||[]).map(u=>u.term),failed_components:(t.component_targets||[]).map(c=>({component_index:c.component_index,stage_id:c.stage_id,missing_requirements:c.missing_requirements}))})),projectComposition,traceContext:{correlation_id:id,revision:blueprintRevision}},provider);
      telemetry.push({...retried.telemetry,repair_count:revision-1});
      semantic=retried;
      gate=blueprintGate(input,semantic);
     }catch(e){telemetry.push({...e.telemetry,task:'REVIEW',targeted_pda_rereview:true,error:String(e),repair_count:revision-1});}
    }
   }
   if(!reviewUnavailable&&options.allowTargetedStagesRereview!==false&&gate.status==='NOT_EVALUABLE'&&gate.deterministic_findings.every(x=>x.status==='PASS')&&gate.semantic_findings.every(x=>x.status==='PASS'||(['BPS-004','BPS-005','BPS-007'].includes(x.rule_id)&&x.status==='NOT_EVALUABLE'))&&gate.semantic_findings.some(x=>x.rule_id==='BPS-007'&&x.status==='NOT_EVALUABLE')&&semantic?.audit){
    const bps007=gate.semantic_findings.find(x=>x.rule_id==='BPS-007');
    let parsedObs=null;try{parsedObs=JSON.parse(bps007?.observed||'null');}catch{}
    if(parsedObs&&parsedObs.fail_count===0&&Array.isArray(parsedObs.stage_diagnostics)&&parsedObs.stage_diagnostics.length>0&&parsedObs.stage_diagnostics.every(d=>Array.isArray(d.reasons)&&d.reasons.length>0&&d.reasons.every(r=>['CRITERIA_QUOTE_NOT_LITERAL','OPERATION_QUOTE_NOT_LITERAL'].includes(r)))){
     try{
      const retriedStages=await reviewBlueprint(input,{...options,reviewFocus:'STAGES',baseAudit:semantic.audit,stagesCitationRetryTargets:parsedObs.stage_diagnostics.map(d=>({stage_id:d.stage_id,reasons:d.reasons})),projectComposition,traceContext:{correlation_id:id,revision:blueprintRevision}},provider);
      telemetry.push({...retriedStages.telemetry,repair_count:revision-1});
      semantic=retriedStages;
      gate=blueprintGate(input,semantic);
     }catch(e){telemetry.push({...e.telemetry,task:'REVIEW',targeted_stages_rereview:true,error:String(e),repair_count:revision-1});}
    }
   }
  }
  semanticRevisions++;
  const status=reviewUnavailable?errors.at(-1).code:gate.status==='PASS'?'APPROVED':b.pda_analysis?.some(x=>['WEAK','INCOMPATIBLE'].includes(x.integration_strength))?'NEEDS_TEACHER_DECISION':semanticRevisions<maxSemanticRevisions?'NEEDS_REPAIR':gate.status==='NOT_EVALUABLE'?'NEEDS_REPAIR':'REJECTED';
  revisions.push({revision:blueprintRevision,label:reviewUnavailable?errors.at(-1).code:semanticRevisions===1?(status==='APPROVED'?'PASS':'FAIL'):(status==='APPROVED'?'REPAIRED':'REPAIR_FAILED'),status,blueprint:b,gate,semantic,functional_diagnostics:b.final_outcome&&b.project_stages?functionalDiagnostics(b):[],diff:previous?structuralDiff(previous.blueprint,b):[],triggering_rules:repair?.triggering_rules.map(x=>x.rule_id)||[]});
  if(traceStore){
   try{const trace=buildBlueprintEvidenceTrace({blueprint:b,semantic,sources:frozen,composition:projectComposition,authorTelemetry:r.telemetry,run_id:options.runId??null});let persistence_status='PERSISTED';try{await traceStore.write(trace)}catch{persistence_status='FAILED'}console.error('[BLUEPRINT_EVIDENCE_TRACE]',JSON.stringify(publicBlueprintEvidenceTrace(trace,persistence_status)));}catch{console.error('[BLUEPRINT_EVIDENCE_TRACE]',JSON.stringify({blueprint_id:id,composition_id:projectComposition?.composition_id??null,revision:blueprintRevision,persistence_status:'FAILED'}));}
  }
  if(options.constructionPlan&&gate.deterministic_findings.some(f=>f.status!=='PASS'&&!['PCB-BINDING','BPD-PDA-OPPORTUNITY'].includes(f.rule_id)))break;
  if(reviewUnavailable||['APPROVED','NEEDS_TEACHER_DECISION'].includes(status)||semanticRevisions>=maxSemanticRevisions)break;
 }
 const final=revisions.at(-1);
 if(final&&(final.status==='NEEDS_REPAIR'||final.gate?.status==='NOT_EVALUABLE')){
  const finding=final.gate?.semantic_findings.find(x=>x.rule_id==='BPS-007');
  let summary;try{if(final.semantic?.audit)summary=JSON.parse(finding?.observed||'null')}catch{}
  const stagesReview=final.semantic?.telemetry?.stages_review||final.semantic?.telemetry?.calls?.find(x=>x.review_focus==='STAGES')?.stages_review;
  console.error('[BLUEPRINT_BPS007_DIAGNOSTIC]',JSON.stringify({
   status:finding?.status??null,
   stage_diagnostics:Array.isArray(summary?.stage_diagnostics)?summary.stage_diagnostics.slice(0,24).map(x=>({
    stage_id:/^[a-z][a-z0-9_]{0,63}$/.test(x.stage_id)?x.stage_id:'REDACTED_STAGE_ID',
    status:x.status,reasons:x.reasons
   })):[],
   finish_reason:['STOP','MAX_TOKENS','SAFETY','RECITATION','OTHER'].includes(stagesReview?.finish_reason)?stagesReview.finish_reason:null,
   stage_checks_count:Number.isInteger(stagesReview?.stage_checks_count)&&stagesReview.stage_checks_count>=0?stagesReview.stage_checks_count:null,
   omitted_count:summary?.omitted_count??0
  }));
 }
 // Keep the evaluated DRAFT bytes immutable. Approval is an external envelope;
 // do not mutate the candidate to set gate_result/status after hashing/reviewing.
 return deepFreeze({mode:'SHADOW',status:errors.length?errors.at(-1).code:final.status,blueprint:final?.blueprint||null,gate:final?.gate||null,approved_blueprint_hash:!errors.length&&final?.status==='APPROVED'?hash(final.blueprint):null,revisions,telemetry,errors,construction_attempts,repair_count:repairCount});
}
