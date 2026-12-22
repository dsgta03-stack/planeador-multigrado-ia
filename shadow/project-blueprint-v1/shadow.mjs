import {buildBlueprintEvidenceTrace,publicBlueprintEvidenceTrace,createBlueprintEvidenceTransport} from './evidence-trace.mjs';
import {compileAuthoring,assertCompositionOutcomeAuthoring,compositionOutcomeDiagnostics} from './authoring-proposal.mjs';
import {compileConstruction} from './construction.mjs';
import {gradeContributionRepair} from './grade-contribution-contract.mjs';
import {traceGradeCoverage} from './grade-coverage-trace.mjs';
import {applyEvidenceAudit,stageReviewTelemetry,buildPdaCoverageRepairTargets,buildApprovedBlueprintPreservation,resolvePdaReviewReferences} from './semantic-evidence.mjs';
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
 const maxRevisions=downstream?1:2;
 for(let revision=1;revision<=maxRevisions;revision++){
  const previous=revisions.at(-1);
  const pdaCoverageTargets=previous?.semantic?.audit?buildPdaCoverageRepairTargets({...frozen,blueprint:previous.blueprint},previous.semantic.audit):[];
  const approvedPreservation=previous?.semantic?.audit?buildApprovedBlueprintPreservation({...frozen,blueprint:previous.blueprint},previous.semantic.audit):null;
  const semanticRepair=previous?{previous_blueprint:previous.blueprint,triggering_rules:[...previous.gate.deterministic_findings,...previous.gate.semantic_findings].filter(x=>x.status!=='PASS'),...(pdaCoverageTargets.length?{pda_coverage_targets:pdaCoverageTargets}:{}),...(approvedPreservation?.approved_pda_ids?.length?{preserved_approved:approvedPreservation}:{}),instruction:pdaCoverageTargets.length?`Repara únicamente los déficits del Blueprint anterior. Trata cada pda_coverage_target como una tarea separada para su owner_grade y pda_id, usando el official_text del snapshot como autoridad.${approvedPreservation?.approved_pda_ids?.length?' CONSERVA INTACTAS las aportaciones (grade_contributions), evidencias y etapas ya aprobadas de los grados/PDA en preserved_approved.approved_pda_ids y los componentes ya aprobados (preserved_component_indices); modifica EXCLUSIVAMENTE los componentes con brecha en pda_coverage_targets para no introducir regresiones en otros grados.':''} Para cada término/componente oficial no anclado o ausente (missing_in_contribution, missing_in_operation, missing_in_evidence), diseña una acción observable y evidencia propia en la aportación del grado propietario y en etapas elegibles que efectivamente desarrollen ese PDA; no basta copiar el término, citarlo, cambiar el estado del claim ni repetir una justificación. Cada operación debe realizar el desempeño de forma pedagógicamente auténtica, apropiada al grado y viable dentro de las sesiones y minutos ya autorizados. Conserva las decisiones de composición, pregunta, producto, método, fuentes, límites y secuencia existente. No transfieras evidencia entre grados ni inventes pasos, sesiones, recursos o hechos. Si el desempeño completo no cabe auténticamente en el Blueprint, no simules cobertura: devuelve el Blueprint sin aprobar y deja que la validación existente lo rechace.`:'Repara sólo el Blueprint. Conserva decisiones docentes, texto oficial, método y fuentes. No añadas frases para aparentar PASS.'}:null;
  const repair=constructionRepair||semanticRepair||downstream;constructionRepair=null;
  const task=repair?'REPAIR':'GENERATE';
  if(repair&&projectComposition)repair.binding_final_outcome=structuredClone(projectComposition.final_outcome);

  let r;try{r=await provider(task,frozen,{...options,projectComposition,repair,traceContext:{correlation_id:id,revision}})}catch(e){
   errors.push({revision,task,error:String(e),code:e.code||'PROVIDER_ERROR'});
   telemetry.push({...e.telemetry,task,error:String(e),repair_count:repairCount});
   break; // Preserve prior revisions; transport failure is not a pedagogical rejection.
  }
  repairCount=downstream?1:revision-1;
  telemetry.push({...r.telemetry,repair_count:repairCount});
  let raw=structuredClone(r.output);
  if(options.constructionPlan){
   traceGradeCoverage({phase:'input',revision,correlation_id:id,composition_id:projectComposition?.composition_id,telemetry:r.telemetry,proposal:raw,plan:options.constructionPlan});
   try{assertCompositionOutcomeAuthoring(raw,projectComposition,revision);const built=options.authoringCompact?compileAuthoring(raw,frozen,options.constructionPlan,{blueprint_id:id,revision,projectComposition}):compileConstruction(raw,options.constructionPlan);construction_attempts.push({revision,status:'CONSTRUCTED',...built.record});raw=built.blueprint;}
   catch(e){
    if(e.rule==='BPD-002')traceGradeCoverage({phase:'rejected',revision,correlation_id:id,composition_id:projectComposition?.composition_id,telemetry:r.telemetry,proposal:raw,plan:options.constructionPlan,error:e});
    construction_attempts.push({revision,status:'CONSTRUCTION_REJECTED',raw_proposal:raw,rule:e.rule||null,error:String(e),...(e.outcome_binding_diagnostics?{outcome_binding_diagnostics:e.outcome_binding_diagnostics}:{})});
    const repairable=revision<maxRevisions&&(e.code==='CONSTRUCTION_REJECTED'||e.code==='AUTHORING_CONTRACT_INVALID'||e.code==='AUTHORING_FIELD_EXCESSIVE_LENGTH'||String(e?.message||e)==='AUTHORING_EVIDENCE_REFERENCE_INVALID');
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
  const b={...raw,blueprint_id:id,revision,status:'DRAFT',gate_result:null};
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
      observed:String(e?.message||e)+(String(e?.message||e).startsWith('PCB-003')?' '+JSON.stringify(compositionOutcomeDiagnostics(b,projectComposition,revision)):''),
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
   try{semantic=await reviewBlueprint(input,{...options,projectComposition,traceContext:{correlation_id:id,revision}},provider);telemetry.push({...semantic.telemetry,repair_count:revision-1})}catch(e){telemetry.push({...e.telemetry,task:'REVIEW',error:String(e),repair_count:revision-1});reviewUnavailable=true;errors.push({revision,task:'REVIEW',code:e.code||'PROVIDER_ERROR',error:String(e)})}
   gate=blueprintGate(input,semantic);
   if(!reviewUnavailable&&options.allowTargetedPdaRereview!==false&&gate.status==='NOT_EVALUABLE'&&gate.deterministic_findings.every(x=>x.status==='PASS')&&gate.semantic_findings.every(x=>x.status==='PASS'||(['BPS-004','BPS-005'].includes(x.rule_id)&&x.status==='NOT_EVALUABLE'))&&semantic?.audit){
    const repTargets=buildPdaCoverageRepairTargets(input,semantic.audit);
    if(repTargets.length>0&&repTargets.every(t=>t.representation_only===true)){
     try{
      const retried=await reviewBlueprint(input,{...options,reviewFocus:'PDA',baseAudit:semantic.audit,pdaRepresentationRetryTargets:repTargets.map(t=>({pda_id:t.pda_id,owner_grade:t.owner_grade,local_reasons:t.local_reasons})),projectComposition,traceContext:{correlation_id:id,revision}},provider);
      telemetry.push({...retried.telemetry,repair_count:revision-1});
      semantic=retried;
      gate=blueprintGate(input,semantic);
     }catch(e){telemetry.push({...e.telemetry,task:'REVIEW',targeted_pda_rereview:true,error:String(e),repair_count:revision-1});}
    }
   }
   if(!reviewUnavailable&&options.allowTargetedStagesRereview!==false&&gate.status==='NOT_EVALUABLE'&&gate.deterministic_findings.every(x=>x.status==='PASS')&&gate.semantic_findings.every(x=>x.status==='PASS'||(x.rule_id==='BPS-007'&&x.status==='NOT_EVALUABLE'))&&semantic?.audit){
    const bps007=gate.semantic_findings.find(x=>x.rule_id==='BPS-007');
    let parsedObs=null;try{parsedObs=JSON.parse(bps007?.observed||'null');}catch{}
    if(parsedObs&&parsedObs.fail_count===0&&Array.isArray(parsedObs.stage_diagnostics)&&parsedObs.stage_diagnostics.length>0&&parsedObs.stage_diagnostics.every(d=>Array.isArray(d.reasons)&&d.reasons.length>0&&d.reasons.every(r=>['CRITERIA_QUOTE_NOT_LITERAL','OPERATION_QUOTE_NOT_LITERAL'].includes(r)))){
     try{
      const retriedStages=await reviewBlueprint(input,{...options,reviewFocus:'STAGES',baseAudit:semantic.audit,projectComposition,traceContext:{correlation_id:id,revision}},provider);
      telemetry.push({...retriedStages.telemetry,repair_count:revision-1});
      semantic=retriedStages;
      gate=blueprintGate(input,semantic);
     }catch(e){telemetry.push({...e.telemetry,task:'REVIEW',targeted_stages_rereview:true,error:String(e),repair_count:revision-1});}
    }
   }
  }
  const status=reviewUnavailable?errors.at(-1).code:gate.status==='PASS'?'APPROVED':b.pda_analysis?.some(x=>['WEAK','INCOMPATIBLE'].includes(x.integration_strength))?'NEEDS_TEACHER_DECISION':revision===1?'NEEDS_REPAIR':gate.status==='NOT_EVALUABLE'?'NEEDS_REPAIR':'REJECTED';
  revisions.push({revision,label:reviewUnavailable?errors.at(-1).code:revision===1?(status==='APPROVED'?'PASS':'FAIL'):(status==='APPROVED'?'REPAIRED':'REPAIR_FAILED'),status,blueprint:b,gate,semantic,functional_diagnostics:b.final_outcome&&b.project_stages?functionalDiagnostics(b):[],diff:previous?structuralDiff(previous.blueprint,b):[],triggering_rules:repair?.triggering_rules.map(x=>x.rule_id)||[]});
  if(traceStore){
   try{const trace=buildBlueprintEvidenceTrace({blueprint:b,semantic,sources:frozen,composition:projectComposition,authorTelemetry:r.telemetry,run_id:options.runId??null});let persistence_status='PERSISTED';try{await traceStore.write(trace)}catch{persistence_status='FAILED'}console.error('[BLUEPRINT_EVIDENCE_TRACE]',JSON.stringify(publicBlueprintEvidenceTrace(trace,persistence_status)));}catch{console.error('[BLUEPRINT_EVIDENCE_TRACE]',JSON.stringify({blueprint_id:id,composition_id:projectComposition?.composition_id??null,revision,persistence_status:'FAILED'}));}
  }
  if(options.constructionPlan&&gate.deterministic_findings.some(f=>f.status!=='PASS'&&!['PCB-BINDING','BPD-PDA-OPPORTUNITY'].includes(f.rule_id)))break;
  if(reviewUnavailable||['APPROVED','NEEDS_TEACHER_DECISION'].includes(status))break;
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
