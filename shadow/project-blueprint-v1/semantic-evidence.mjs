import {indexedText,literalEvidence,PDA_REFERENCE_FORMAT,resolveTextReference,hasIndependentClauseBreak} from './text-evidence.mjs';
import {hash,schemaFor} from './contracts.mjs';
import {BPS} from './catalog.mjs';
const str={type:'string'},strings={type:'array',items:str};
const status={type:'string',enum:['PASS','FAIL','NOT_EVALUABLE']};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const array=items=>({type:'array',items});
const PDA_FUNCTION_WORDS=new Set(['a','al','de','del','el','la','las','lo','los','e','o','u','y','en','que','con','por','para','un','una','unos','unas','su','sus','se','ello','sí','mismo','misma','más','mas','este','esta','estos','estas','ese','esa','esos','esas','aquel','aquella','aquellos','aquellas','alguno','alguna','algunos','algunas','puede','pueden','tiene','tienen','como','cómo','mediante','durante','acerca','así','cuál','cuáles','cuándo','dónde','entre','qué','es','son','era','eran','fue','fueron','sobre','nuestro','nuestra','nuestros','nuestras']);
const foldSpanish=value=>String(value||'').toLocaleLowerCase('es-MX').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const PDA_FUNCTION_WORDS_FOLDED=new Set([...PDA_FUNCTION_WORDS].map(foldSpanish));
const SPANISH_MORPH_FAMILIES=[
 ['describ','descrip'],
 ['propon','propuest','propos'],
 ['comprend','comprens'],
 ['resuelv','resolv','resoluc'],
 ['expon','expuest','expos'],
 ['produc','product'],
 ['construy','construc'],
 ['distingu','distinc'],
 ['analiz','analis'],
 ['sintetiz','sintes'],
 ['elig','elecc','elect'],
 ['decid','decis'],
 ['escrib','escrit'],
 ['mid','medid','medic'],
 ['obten','obtenc'],
 ['manten','mantenc'],
 ['concluy','conclus'],
];
function sameSpanishVerbForm(officialWord,quoteWord){
 if(officialWord===quoteWord)return true;
 if(officialWord.length<4||quoteWord.length<4)return false;
 const stems=w=>{
  const base=w.replace(/(?:aciones|acion|iciones|icion|amiento|imiento|ativos|ativas|ativo|ativa|arios|arias|ario|aria|ados|adas|ado|ada|idos|idas|ido|ida|ando|iendo|aron|ieron|ciones|cion|iones|ion|ar|er|ir|an|en|as|es|a|e|o|s)$/,'');
  const out=[w,base];
  if(base.length>=5&&/[tc]$/.test(base))out.push(base.slice(0,-1));
  return out.filter(s=>s.length>=3);
 };
 const sa=stems(officialWord),sb=stems(quoteWord);
 const a=new Set(sa);
 if(sb.some(s=>a.has(s)))return true;
 return SPANISH_MORPH_FAMILIES.some(fam=>sa.some(x=>fam.some(p=>x.startsWith(p)))&&sb.some(y=>fam.some(p=>y.startsWith(p))));
}
function containsAnchor(quote,anchor){
 if(typeof quote!=='string'||typeof anchor!=='string'||!anchor.trim())return false;
 const q=foldSpanish(quote),a=foldSpanish(anchor.trim());
 if(q.includes(a))return true;
 const anchorTokens=(a.match(/[a-zñ0-9]+/g)||[]).filter(token=>!PDA_FUNCTION_WORDS_FOLDED.has(token));
 if(!anchorTokens.length)return false;
 const quoteTokens=q.match(/[a-zñ0-9]+/g)||[];
 const used=new Set();
 for(let i=0;i<anchorTokens.length;i++){
  const target=anchorTokens[i];
  const allowMorph=/^[a-zñ]{4,}$/.test(target);
  let matched=-1;
  for(let j=0;j<quoteTokens.length;j++){
   if(used.has(j))continue;
   const candidate=quoteTokens[j];
   if(candidate===target||(allowMorph&&/^[a-zñ]{4,}$/.test(candidate)&&sameSpanishVerbForm(target,candidate))){matched=j;break;}
  }
  if(matched===-1)return false;
  used.add(matched);
 }
 return true;
}
function missingOfficialContentTerms(sourceText,officialText){
 if(typeof officialText!=='string'||!officialText.trim())return [];
 const q=foldSpanish(sourceText||'');
 const quoteTokens=q.match(/[a-zñ0-9]+/g)||[];
 const officialTokens=[...officialText.matchAll(/[\p{L}\p{N}]+/gu)].map(match=>match[0]);
 const missing=[];
 const seen=new Set();
 for(const raw of officialTokens){
  const folded=foldSpanish(raw);
  if(!folded||PDA_FUNCTION_WORDS_FOLDED.has(folded)||seen.has(folded))continue;
  seen.add(folded);
  const allowMorph=/^[a-zñ]{4,}$/.test(folded);
  const present=quoteTokens.some(candidate=>candidate===folded||(allowMorph&&/^[a-zñ]{4,}$/.test(candidate)&&sameSpanishVerbForm(folded,candidate)));
  if(!present)missing.push(raw);
 }
 return missing;
}
const pdaComponent=object({
 official_span:{type:'string'},
 component_type:{type:'string',enum:['ACTION','OBJECT','QUANTITY','LIMIT','CONDITION','REGULARITY','RELATION','PURPOSE','OTHER']},
 anchor_quote:{type:'string'},
 contribution_id:{type:'string'},
 contribution_quote:{type:'string'},
 stage_id:{type:'string'},
 operation_quote:{type:'string'},
 evidence_quote:{type:'string'},
 bps004:status,
 bps005:status,
 reason:{type:'string'}
});
export const REVIEW_SCHEMA=object({
 audit_version:{type:'string',enum:['LOCAL_EVIDENCE_V1']},
 pda_checks:array(object({pda_id:str,grade:{type:'integer'},contribution_ids:strings,stage_ids:strings,operation_quote:str,artifact_ids:strings,evidence_reason:str,component_checks:array(pdaComponent),bps004:status,bps005:status})),
 stage_checks:array(object({stage_id:str,operation_quote:str,artifact_id:str,criteria_quote:str,consumed_by:strings,outcome_link:str,bps007:status})),
 methodology_checks:array(object({operation_id:str,stage_ids:strings,operation_quote:str,artifact_ids:strings,evidence_reason:str,bps008:status})),
 findings:array(schemaFor('BlueprintGateV1').properties.semantic_findings.items),
});
export function localEvidenceInput(input){
 const b=input.blueprint;
 return {
  pda_units:input.curriculum.pdas.filter(p=>input.constraints.selected_pda_ids.includes(p.pda_id)).map(p=>({official_pda:p,analysis:b.pda_analysis.find(a=>a.pda_id===p.pda_id),own_grade_contributions:b.grade_contributions.filter(c=>c.grade===p.grade&&c.pda_ids.includes(p.pda_id))})),
  stage_chains:b.project_stages.map(s=>({...s,requirements:b.final_outcome.functional_requirements.filter(r=>r.stage_ids.includes(s.stage_id))})),
  required_methodology_operations:input.methodology.required_operations,
 };
}
// Diagnostic only: aggregation below remains authoritative, including exceptions.
export function stageCheckDiagnostics(input,checks){
 return input.blueprint.project_stages.map(s=>{
  const rows=(checks||[]).filter(c=>c.stage_id===s.stage_id),reasons=[];
  if(rows.length!==1)return {stage_id:s.stage_id,status:'NOT_EVALUABLE',reasons:[rows.length?'STAGE_CHECK_DUPLICATE':'STAGE_CHECK_MISSING']};
  const c=rows[0];
  if(!['PASS','FAIL','NOT_EVALUABLE'].includes(c.bps007))return {stage_id:s.stage_id,status:'NOT_EVALUABLE',reasons:['BPS007_STATUS_INVALID']};
  if(c.bps007!=='PASS')return {stage_id:s.stage_id,status:c.bps007,reasons:[c.bps007==='FAIL'?'REVIEWER_FAIL':'REVIEWER_NOT_EVALUABLE']};
  const nonempty=x=>typeof x==='string'&&x.trim().length>0;
  if(!nonempty(c.operation_quote))reasons.push('OPERATION_QUOTE_EMPTY');
  else if(!s.student_operation.includes(c.operation_quote))reasons.push('OPERATION_QUOTE_NOT_LITERAL');
  if(c.artifact_id!==s.output_artifact_id)reasons.push('ARTIFACT_ID_MISMATCH');
  if(!nonempty(c.criteria_quote))reasons.push('CRITERIA_QUOTE_EMPTY');
  else if(!s.acceptance_criteria.some(a=>a.includes(c.criteria_quote)))reasons.push('CRITERIA_QUOTE_NOT_LITERAL');
  if(!Array.isArray(c.consumed_by)||!c.consumed_by.length)reasons.push('CONSUMED_BY_EMPTY');
  else if(!c.consumed_by.every(id=>s.consumed_by.includes(id)))reasons.push('CONSUMED_BY_INVALID');
  if(!nonempty(c.outcome_link))reasons.push('OUTCOME_LINK_EMPTY');
  return {stage_id:s.stage_id,status:reasons.length?'NOT_EVALUABLE':'PASS',reasons};
 });
}
export function stageReviewTelemetry(output,telemetry={}){
 const rows=output?.stage_checks;
 return {
  finish_reason:telemetry.finish_reason??null,
  output_token_count:telemetry.usage?.candidatesTokenCount??telemetry.usage?.output_tokens??null,
  text_length:telemetry.text_length??null,
  parse_status:'JSON_PARSED',
  stage_checks_count:Array.isArray(rows)?rows.length:null,
  stage_ids:Array.isArray(rows)?rows.map(r=>r?.stage_id??null):[]
 };
}
function classifyPdaFailureCategory(input,p,stages,diagnostics){
 if(diagnostics.status==='PASS')return {failure_category:'NONE',representation_only:false,missing_in_contribution:[],missing_in_operation:[],missing_in_evidence:[]};
 if(diagnostics.status==='FAIL')return {failure_category:'PEDAGOGICAL_FAIL',representation_only:false,missing_in_contribution:[],missing_in_operation:[],missing_in_evidence:[]};
 const gradeContributions=Array.isArray(input.blueprint?.grade_contributions)?input.blueprint.grade_contributions:[];
 const sessionProgression=Array.isArray(input.blueprint?.session_progression)?input.blueprint.session_progression:[];
 const owned=gradeContributions.filter(row=>row.grade===p.grade&&Array.isArray(row.pda_ids)&&row.pda_ids.includes(p.pda_id));
 const focusedSessions=sessionProgression.filter(session=>Array.isArray(session.pda_focus)&&session.pda_focus.includes(p.pda_id));
 const eligibleStageIds=sessionProgression.length
  ?new Set(focusedSessions.flatMap(session=>session.expected_output_artifact_ids||[]).flatMap(artifactId=>[...stages.values()].filter(stage=>stage.output_artifact_id===artifactId).map(stage=>stage.stage_id)))
  :new Set(stages.keys());
 const contribCombined=owned.map(row=>row.project_contribution||'').join(' ');
 const evidenceCombined=owned.map(row=>row.expected_evidence||'').join(' ');
 const opCombined=[...eligibleStageIds].map(id=>stages.get(id)?.student_operation||'').join(' ');
 const missing_in_contribution=missingOfficialContentTerms(contribCombined,p.pda_official);
 const missing_in_operation=missingOfficialContentTerms(opCombined,p.pda_official);
 const missing_in_evidence=missingOfficialContentTerms(evidenceCombined,p.pda_official);
 const contentGrounded=owned.length>0&&eligibleStageIds.size>0&&!missing_in_contribution.length&&!missing_in_operation.length&&!missing_in_evidence.length;
 const reviewerRejected=diagnostics.component_diagnostics.some(row=>row.reviewer_status?.bps004==='FAIL'||row.reviewer_status?.bps005==='FAIL');
 if(reviewerRejected)return {failure_category:'PEDAGOGICAL_FAIL',representation_only:false,missing_in_contribution,missing_in_operation,missing_in_evidence};
 return {
  failure_category:contentGrounded?'REPRESENTATION_OR_TRACEABILITY_ONLY':'PEDAGOGICAL_COVERAGE_GAP',
  representation_only:contentGrounded,
  missing_in_contribution,
  missing_in_operation,
  missing_in_evidence,
 };
}
function pdaComponentDiagnostics(input,p,check,stages){
 const reasons=[];
 const component_diagnostics=[];
 if(!Array.isArray(check.component_checks)||check.component_checks.length===0){
  const base={status:'NOT_EVALUABLE',reasons:['COMPONENT_CHECKS_MISSING'],component_diagnostics,unanchored_official_terms:[],passed_component_indices:[]};
  return {...base,...classifyPdaFailureCategory(input,p,stages,base)};
 }
 if(typeof p.pda_official!=='string'||!p.pda_official){
  const base={status:'NOT_EVALUABLE',reasons:['OFFICIAL_PDA_TEXT_MISSING'],component_diagnostics,unanchored_official_terms:[],passed_component_indices:[]};
  return {...base,...classifyPdaFailureCategory(input,p,stages,base)};
 }
 const owned=input.blueprint.grade_contributions.filter(row=>row.grade===p.grade&&row.pda_ids.includes(p.pda_id));
 let sourceCursor=0;
 let orderedCoverageBroken=false;
 const componentStatuses=[];
 const passed_component_indices=[];
 for(const [component_index,row] of check.component_checks.entries()){
  const componentReasons=[];
  const span=row.official_span,anchor=row.anchor_quote,stage=stages.get(row.stage_id);
  const contribution=owned.find(item=>item.contribution_id===row.contribution_id);
  const spanValid=!orderedCoverageBroken&&typeof span==='string'&&span.length>0&&p.pda_official.slice(sourceCursor,sourceCursor+span.length)===span;
  if(!spanValid){
   if(row.official_span_rejection_reason)componentReasons.push(row.official_span_rejection_reason);
   else if(typeof span!=='string'||!span)componentReasons.push('OFFICIAL_SPAN_EMPTY');
   componentReasons.push('OFFICIAL_COMPONENTS_NOT_A_COMPLETE_ORDERED_COVERAGE');
   orderedCoverageBroken=true;
  }else{
   sourceCursor+=span.length;
  }
  if(!['ACTION','OBJECT','QUANTITY','LIMIT','CONDITION','REGULARITY','RELATION','PURPOSE','OTHER'].includes(row.component_type))componentReasons.push('COMPONENT_TYPE_INVALID');
  if(typeof anchor!=='string'||!anchor.trim()||(typeof span==='string'&&span.length>0&&!span.includes(anchor)))componentReasons.push('COMPONENT_ANCHOR_NOT_LITERAL_IN_OFFICIAL_SPAN');
  if(!contribution||!check.contribution_ids.includes(row.contribution_id))componentReasons.push('COMPONENT_CONTRIBUTION_NOT_OWNED_BY_GRADE');
  if(typeof row.contribution_quote!=='string'||!row.contribution_quote||!contribution?.project_contribution?.includes(row.contribution_quote)||!containsAnchor(row.contribution_quote,anchor))componentReasons.push('COMPONENT_CONTRIBUTION_QUOTE_NOT_LITERAL_OR_UNGROUNDED');
  if(!stage||!check.stage_ids.includes(row.stage_id)||!check.artifact_ids.includes(stage.output_artifact_id)||typeof row.operation_quote!=='string'||!row.operation_quote||!stage.student_operation.includes(row.operation_quote)||!containsAnchor(row.operation_quote,anchor))componentReasons.push('COMPONENT_OPERATION_QUOTE_NOT_LITERAL_OR_UNGROUNDED');
  if(typeof row.evidence_quote!=='string'||!row.evidence_quote||!contribution?.expected_evidence?.includes(row.evidence_quote)||!containsAnchor(row.evidence_quote,anchor))componentReasons.push('COMPONENT_GRADE_EVIDENCE_QUOTE_NOT_LITERAL_OR_UNGROUNDED');
  if(!['PASS','FAIL','NOT_EVALUABLE'].includes(row.bps004)||!['PASS','FAIL','NOT_EVALUABLE'].includes(row.bps005))componentReasons.push('COMPONENT_REVIEW_STATUS_INVALID');
  reasons.push(...componentReasons);
  const uniqueReasons=[...new Set(componentReasons)];
  if(!uniqueReasons.length&&row.bps004==='PASS'&&row.bps005==='PASS')passed_component_indices.push(component_index);
  component_diagnostics.push({component_index,official_span:spanValid?span:null,anchor_quote:typeof span==='string'&&span.length>0&&typeof anchor==='string'&&span.includes(anchor)?anchor:null,stage_id:stage&&check.stage_ids.includes(row.stage_id)?row.stage_id:null,reviewer_status:{bps004:row.bps004??null,bps005:row.bps005??null},missing_requirements:uniqueReasons});
  componentStatuses.push(row.bps004,row.bps005);
 }
 if(sourceCursor!==p.pda_official.length)reasons.push('OFFICIAL_COMPONENTS_DO_NOT_COVER_COMPLETE_PDA');
 const anchors=new Set(check.component_checks.flatMap(row=>typeof row.anchor_quote==='string'?(row.anchor_quote.match(/[\p{L}\p{N}]+/gu)||[]):[]).map(token=>foldSpanish(token)));
 const contentTokens=[...p.pda_official.matchAll(/[\p{L}\p{N}]+/gu)].map(match=>match[0]);
 const anchoredTokens=new Set([...anchors].filter(token=>!PDA_FUNCTION_WORDS_FOLDED.has(token)));
 const unanchoredOfficialTerms=[];
 let tokenOffset=0;
 for(const token of contentTokens){const offset=p.pda_official.indexOf(token,tokenOffset);tokenOffset=offset+token.length;const normalized=foldSpanish(token);if(!PDA_FUNCTION_WORDS_FOLDED.has(normalized)&&!anchoredTokens.has(normalized))unanchoredOfficialTerms.push({term:token,offset});}
 if(unanchoredOfficialTerms.length)reasons.push('OFFICIAL_CONTENT_TOKEN_NOT_ANCHORED');
 const base=reasons.length
  ?{status:'NOT_EVALUABLE',reasons:[...new Set(reasons)],component_diagnostics,unanchored_official_terms:unanchoredOfficialTerms,passed_component_indices}
  :componentStatuses.includes('FAIL')
   ?{status:'FAIL',reasons:['COMPONENT_REVIEW_FAIL'],component_diagnostics,unanchored_official_terms:unanchoredOfficialTerms,passed_component_indices}
   :componentStatuses.includes('NOT_EVALUABLE')
    ?{status:'NOT_EVALUABLE',reasons:['COMPONENT_REVIEW_NOT_EVALUABLE'],component_diagnostics,unanchored_official_terms:unanchoredOfficialTerms,passed_component_indices}
    :{status:'PASS',reasons:[],component_diagnostics,unanchored_official_terms:unanchoredOfficialTerms,passed_component_indices};
 return {...base,...classifyPdaFailureCategory(input,p,stages,base)};
}

export const PDA_OBLIGATION_VERSION='PDA_OBLIGATIONS_V1';

export function approvedPdaObligations(input,semantic){
 const expectedHash=hash({constraints:input.constraints,curriculum:input.curriculum,
  methodology:input.methodology,blueprint:input.blueprint});
 if(semantic?.input_hash!==expectedHash||!Array.isArray(semantic.audit?.pda_checks))return null;
 const stages=new Map(input.blueprint.project_stages.map(stage=>[stage.stage_id,stage]));
 const inventory={};
 for(const unit of localEvidenceInput(input).pda_units){
  const pda=unit.official_pda;
  const rows=semantic.audit.pda_checks.filter(row=>row.pda_id===pda.pda_id&&row.grade===pda.grade);
  if(rows.length!==1||pdaComponentDiagnostics(input,pda,rows[0],stages).status!=='PASS')return null;
  let start=0;
  const components=rows[0].component_checks.map(row=>{
   const end=start+row.official_span.length;
   const component={component_id:`c${start}-${end}`,official_span:row.official_span,component_type:row.component_type};
   start=end;
   return component;
  });
  inventory[pda.pda_id]={version:PDA_OBLIGATION_VERSION,official_hash:hash(pda.pda_official),grade:pda.grade,components};
 }
 return Object.keys(inventory).length===input.constraints.selected_pda_ids.length?inventory:null;
}

export function approvedEnvelopeObligations(sources,envelope){
 const blueprint=envelope?.blueprint;
 if(!blueprint||envelope.status!=='APPROVED'||hash(blueprint)!==envelope.approved_blueprint_hash)return null;
 const revision=envelope.revisions?.findLast(row=>row.blueprint&&hash(row.blueprint)===envelope.approved_blueprint_hash);
 return approvedPdaObligations({...sources,blueprint},revision?.semantic);
}

const PDA_COMPONENT_TYPE_BY_CODE=Object.freeze(['ACTION','OBJECT','QUANTITY','LIMIT','CONDITION','REGULARITY','RELATION','PURPOSE','OTHER']);
function referencedSlice(source,start,end){
 return typeof source==='string'&&Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=source.length?source.slice(start,end):'';
}
function findExactQuoteOffset(source,quote){
 const literal=literalEvidence(source,quote);
 const start=literal?source.indexOf(literal):-1;
 return {start,end:start<0?-1:start+literal.length};
}
function officialClauseRanges(text){
 const tokens=indexedText(text);
 if(!tokens.length)return [];
 const ranges=[];
 let start=1;
 for(let i=1;i<=tokens.length;i++){
  const slice=resolveTextReference(text,[start,i])?.text||'';
  if(i>start&&hasIndependentClauseBreak(slice)){
   ranges.push([start,i-1]);
   start=i;
  }
 }
 ranges.push([start,tokens.length]);
 return ranges;
}
export function pdaReferenceSources(input){
 return {
  official:input.curriculum.pdas.filter(p=>input.constraints.selected_pda_ids.includes(p.pda_id))
   .map(p=>{const tokens=indexedText(p.pda_official);return {pda_id:p.pda_id,grade:p.grade,official_text:p.pda_official,max_token:tokens.length,clause_ranges:officialClauseRanges(p.pda_official),tokens};}),
  contributions:input.blueprint.grade_contributions.map(row=>{const contribution=indexedText(row.project_contribution),evidence=indexedText(row.expected_evidence);return {id:row.contribution_id??null,grade:row.grade??null,
   contribution_max_token:contribution.length,contribution,evidence_max_token:evidence.length,evidence};}),
  stages:input.blueprint.project_stages.map(row=>{const operation=indexedText(row.student_operation);return {id:row.stage_id??null,artifact_id:row.output_artifact_id??null,
   operation_max_token:operation.length,operation};}),
 };
}

export function diagnosePdaContentGrounding(input){
 const stages=new Map((input.blueprint?.project_stages||[]).map(stage=>[stage.stage_id,stage]));
 const gradeContributions=Array.isArray(input.blueprint?.grade_contributions)?input.blueprint.grade_contributions:[];
 const sessionProgression=Array.isArray(input.blueprint?.session_progression)?input.blueprint.session_progression:[];
 const selected=input.curriculum.pdas.filter(pda=>input.constraints.selected_pda_ids.includes(pda.pda_id));
 const grounded_pda_ids=[];
 const gaps=[];
 for(const pda of selected){
  const owned=gradeContributions.filter(row=>row.grade===pda.grade&&Array.isArray(row.pda_ids)&&row.pda_ids.includes(pda.pda_id));
  const focusedSessions=sessionProgression.filter(session=>Array.isArray(session.pda_focus)&&session.pda_focus.includes(pda.pda_id));
  const eligibleStageIds=sessionProgression.length
   ?new Set(focusedSessions.flatMap(session=>session.expected_output_artifact_ids||[]).flatMap(artifactId=>[...stages.values()].filter(stage=>stage.output_artifact_id===artifactId).map(stage=>stage.stage_id)))
   :new Set(stages.keys());
  const contribCombined=owned.map(row=>row.project_contribution||'').join(' ');
  const evidenceCombined=owned.map(row=>row.expected_evidence||'').join(' ');
  const opCombined=[...eligibleStageIds].map(id=>stages.get(id)?.student_operation||'').join(' ');
  const missing_in_contribution=missingOfficialContentTerms(contribCombined,pda.pda_official);
  const missing_in_operation=missingOfficialContentTerms(opCombined,pda.pda_official);
  const missing_in_evidence=missingOfficialContentTerms(evidenceCombined,pda.pda_official);
  if(owned.length>0&&eligibleStageIds.size>0&&!missing_in_contribution.length&&!missing_in_operation.length&&!missing_in_evidence.length){
   grounded_pda_ids.push(pda.pda_id);
   continue;
  }
  const other_stages_with_fewer_missing=missing_in_operation.length
   ?[...stages.values()]
     .filter(stage=>!eligibleStageIds.has(stage.stage_id))
     .map(stage=>({stage_id:stage.stage_id,output_artifact_id:stage.output_artifact_id,missing_count:missingOfficialContentTerms(stage.student_operation||'',pda.pda_official).length}))
     .filter(row=>row.missing_count<missing_in_operation.length)
     .sort((a,b)=>a.missing_count-b.missing_count)
     .slice(0,3)
   :[];
  gaps.push({
   pda_id:pda.pda_id,
   owner_grade:pda.grade,
   official_text:pda.pda_official,
   contribution_ids:owned.map(row=>row.contribution_id),
   eligible_stage_ids:[...eligibleStageIds],
   missing_in_contribution,
   missing_in_operation,
   missing_in_evidence,
   ...(other_stages_with_fewer_missing.length?{other_stages_with_fewer_missing}:{}),
  });
 }
 return {grounded_pda_ids,gaps};
}

function resolveIndexedPdaComponents(input,check,pda,stages){
 const verifiedContributionIds=new Set(Array.isArray(check.contribution_ids)?check.contribution_ids:[]);
 const verifiedStageIds=new Set(Array.isArray(check.stage_ids)?check.stage_ids:[]);
 const verifiedArtifactIds=new Set(Array.isArray(check.artifact_ids)?check.artifact_ids:[]);
 const component_checks=check.component_checks.map(row=>{
  const official=resolveTextReference(pda?.pda_official,row.official_ref);
  let anchorRef=row.anchor_ref;
  if(Array.isArray(anchorRef)&&anchorRef.length>2&&Array.isArray(row.official_ref)&&row.official_ref.length>=1&&row.official_ref.length<=2){
   const offFirst=row.official_ref[0],offLast=row.official_ref.length===1?offFirst:row.official_ref[1];
   const strictlyOrdered=anchorRef.every((n,idx)=>Number.isInteger(n)&&n>=offFirst&&n<=offLast&&(idx===0||n>anchorRef[idx-1]));
   if(strictlyOrdered)anchorRef=[anchorRef[0],anchorRef.at(-1)];
  }
  const anchor=resolveTextReference(pda?.pda_official,anchorRef);
  const mergedClauses=Boolean(official?.text&&hasIndependentClauseBreak(official.text));
  const official_span=official?.text&&!mergedClauses?official.text:'';
  const official_span_rejection_reason=!official?.text?'OFFICIAL_REF_INVALID':mergedClauses?'OFFICIAL_SPAN_MERGES_INDEPENDENT_CLAUSES':null;
  const owner=input.blueprint.grade_contributions.find(item=>item.contribution_id===row.contribution_id&&
   item.grade===pda?.grade&&item.pda_ids.includes(pda?.pda_id));
  const stage=stages.get(row.stage_id);
  const stageOwned=Boolean(stage&&input.blueprint.session_progression.some(session=>session.pda_focus.includes(pda?.pda_id)&&
   session.expected_output_artifact_ids.includes(stage.output_artifact_id)));
  if(owner)verifiedContributionIds.add(owner.contribution_id);
  if(stageOwned){verifiedStageIds.add(stage.stage_id);verifiedArtifactIds.add(stage.output_artifact_id);}
  const contribution_quote=resolveTextReference(owner?.project_contribution,row.contribution_ref)?.text||'';
  const operation=stageOwned?resolveTextReference(stage.student_operation,row.operation_ref):null;
  const operation_quote=operation?.text||'';
  const evidence_quote=resolveTextReference(owner?.expected_evidence,row.evidence_ref)?.text||'';
  let anchor_quote=official_span&&anchor&&anchor.start>=official.start&&anchor.end<=official.end?anchor.text.trim():'';
  // Deterministic anchor completion strictly from the immutable official_span
  // ONLY when the reviewer's own already-referenced contribution, operation, and
  // evidence quotes ALL independently ground the full span. Never expands any
  // provider quote reference into unreferenced text.
  if(official_span&&contribution_quote&&operation_quote&&evidence_quote){
   const spanTrimmed=official_span.trim().replace(/^[.,;:\s]+|[.,;:\s]+$/g,'');
   if(spanTrimmed&&spanTrimmed.length>anchor_quote.length&&official_span.includes(spanTrimmed)&&
      containsAnchor(contribution_quote,spanTrimmed)&&containsAnchor(operation_quote,spanTrimmed)&&containsAnchor(evidence_quote,spanTrimmed)){
    anchor_quote=spanTrimmed;
   }
  }
  return {...row,
   component_type:Number.isInteger(row.component_type)?PDA_COMPONENT_TYPE_BY_CODE[row.component_type]:null,
   official_span,
   ...(official_span_rejection_reason?{official_span_rejection_reason}:{}),
   anchor_quote,
   contribution_quote,
   operation_quote,
   evidence_quote,
  };
 });
 return {
  component_checks,
  contribution_ids:[...verifiedContributionIds],
  stage_ids:[...verifiedStageIds],
  artifact_ids:[...verifiedArtifactIds],
 };
}

// Resolve model-returned references only against the immutable input supplied to
// this review. For PDA_COMPONENT_QUOTES_V1, code deterministically computes and
// verifies every UTF-16 [start, end) offset against the immutable texts; it
// never paraphrases, repairs, or creates curricular/operation evidence.
export function resolvePdaReviewReferences(input,output){
 const format=output?.pda_reference_format;
 if((format!=='PDA_COMPONENT_OFFSETS_V1'&&format!=='PDA_COMPONENT_QUOTES_V1'&&format!==PDA_REFERENCE_FORMAT)||!Array.isArray(output.pda_checks))return output;
 const pdas=new Map(input.curriculum.pdas.map(row=>[row.pda_id,row]));
 const stages=new Map(input.blueprint.project_stages.map(row=>[row.stage_id,row]));
 return {...output,pda_checks:output.pda_checks.map(check=>{
  const pda=pdas.get(check?.pda_id);
  if(!Array.isArray(check?.component_checks))return check;
  if(format===PDA_REFERENCE_FORMAT){
   const resolved=resolveIndexedPdaComponents(input,check,pda,stages);
   // Derive the row witness and verified ID unions strictly from owned/authorized components.
   return {...check,...resolved,operation_quote:resolved.component_checks.find(row=>row.operation_quote)?.operation_quote||''};
  }
  if(format==='PDA_COMPONENT_OFFSETS_V1'){
   return {...check,component_checks:check.component_checks.map(row=>{
    const span=referencedSlice(pda?.pda_official,row.official_start,row.official_end);
    const anchor=referencedSlice(pda?.pda_official,row.anchor_start,row.anchor_end);
    const owner=input.blueprint.grade_contributions.find(item=>item.contribution_id===row.contribution_id&&item.grade===pda?.grade&&item.pda_ids.includes(pda?.pda_id));
    const stage=stages.get(row.stage_id);
    const stageOwned=input.blueprint.session_progression.some(session=>session.pda_focus.includes(pda?.pda_id)&&session.expected_output_artifact_ids.includes(stage?.output_artifact_id));
    const contribution=referencedSlice(owner?.project_contribution,row.contribution_start,row.contribution_end);
    const operation=stageOwned&&check.stage_ids?.includes(row.stage_id)&&check.artifact_ids?.includes(stage?.output_artifact_id)?referencedSlice(stage?.student_operation,row.operation_start,row.operation_end):'';
    const evidence=referencedSlice(owner?.expected_evidence,row.evidence_start,row.evidence_end);
    const code=row.component_type;
    return {...row,component_type:Number.isInteger(code)?(PDA_COMPONENT_TYPE_BY_CODE[code]??code):code,official_span:span,anchor_quote:span&&pda?.pda_official.slice(row.official_start,row.official_end).includes(anchor)?anchor:'',contribution_quote:contribution,operation_quote:operation,evidence_quote:evidence};
   })};
  }
  const officialText=typeof pda?.pda_official==='string'?pda.pda_official:'';
  let officialCursor=0;
  const total=check.component_checks.length;
  return {...check,component_checks:check.component_checks.map((row,index)=>{
   let official_start=-1,official_end=-1;
   if(officialText&&typeof row.official_span==='string'&&row.official_span.length>0){
    if(officialText.startsWith(row.official_span,officialCursor)){
     official_start=officialCursor;
     official_end=officialCursor+row.official_span.length;
    }else{
     const wsMatch=officialText.slice(officialCursor).match(/^(\s+)/);
     if(wsMatch&&officialText.startsWith(row.official_span,officialCursor+wsMatch[1].length)){
      official_start=officialCursor;
      official_end=officialCursor+wsMatch[1].length+row.official_span.length;
     }
    }
    if(official_end>official_start){
     officialCursor=official_end;
     if(index===total-1&&officialCursor<officialText.length&&/^\s+$/.test(officialText.slice(officialCursor))){
      official_end=officialText.length;
      officialCursor=official_end;
     }
    }
   }
   const span=referencedSlice(officialText,official_start,official_end);
   let anchor_start=-1,anchor_end=-1;
   if(span&&typeof row.anchor_quote==='string'&&row.anchor_quote.trim().length>0){
    const rel=span.indexOf(row.anchor_quote);
    if(rel!==-1){anchor_start=official_start+rel;anchor_end=anchor_start+row.anchor_quote.length;}
   }
   const anchor=referencedSlice(officialText,anchor_start,anchor_end);
   const owner=input.blueprint.grade_contributions.find(item=>item.contribution_id===row.contribution_id&&item.grade===pda?.grade&&item.pda_ids.includes(pda?.pda_id));
   const stage=stages.get(row.stage_id);
   const stageOwned=input.blueprint.session_progression.some(session=>session.pda_focus.includes(pda?.pda_id)&&session.expected_output_artifact_ids.includes(stage?.output_artifact_id));
   const opAllowed=stageOwned&&check.stage_ids?.includes(row.stage_id)&&check.artifact_ids?.includes(stage?.output_artifact_id);
   let effectiveAnchor=anchor;
   if(span&&anchor&&opAllowed&&owner){
    const spanTrimmed=span.trim().replace(/^[.,;:\s]+|[.,;:\s]+$/g,'');
    if(spanTrimmed.length>anchor.length&&span.includes(spanTrimmed)&&containsAnchor(owner.project_contribution,spanTrimmed)&&containsAnchor(stage?.student_operation,spanTrimmed)&&containsAnchor(owner.expected_evidence,spanTrimmed)){
     const rel=span.indexOf(spanTrimmed);
     if(rel!==-1){anchor_start=official_start+rel;anchor_end=anchor_start+spanTrimmed.length;effectiveAnchor=referencedSlice(officialText,anchor_start,anchor_end);}
    }
   }
   const contribOff=findExactQuoteOffset(owner?.project_contribution,row.contribution_quote);
   const opOff=opAllowed?findExactQuoteOffset(stage?.student_operation,row.operation_quote):{start:-1,end:-1};
   const evOff=findExactQuoteOffset(owner?.expected_evidence,row.evidence_quote);
   const code=row.component_type;
   return {
    ...row,
    component_type:Number.isInteger(code)?(PDA_COMPONENT_TYPE_BY_CODE[code]??code):code,
    official_start,official_end,
    anchor_start,anchor_end,
    contribution_start:contribOff.start,contribution_end:contribOff.end,
    operation_start:opOff.start,operation_end:opOff.end,
    evidence_start:evOff.start,evidence_end:evOff.end,
    official_span:span,
    anchor_quote:effectiveAnchor,
    contribution_quote:referencedSlice(owner?.project_contribution,contribOff.start,contribOff.end),
    operation_quote:referencedSlice(stage?.student_operation,opOff.start,opOff.end),
    evidence_quote:referencedSlice(owner?.expected_evidence,evOff.start,evOff.end),
   };
  })};
 })};
}

export function buildApprovedBlueprintPreservation(input,audit){
 const stages=new Map(input.blueprint.project_stages.map(stage=>[stage.stage_id,stage]));
 const selected=input.curriculum.pdas.filter(pda=>input.constraints.selected_pda_ids.includes(pda.pda_id));
 const approved_pda_ids=[],approved_grades=new Set(),approved_contribution_ids=new Set(),approved_stage_ids=new Set();
 for(const pda of selected){
  const checks=(audit?.pda_checks||[]).filter(row=>row?.pda_id===pda.pda_id),check=checks.length===1?checks[0]:null;
  if(!check||check.bps004!=='PASS'||check.bps005!=='PASS')continue;
  const diagnostics=pdaComponentDiagnostics(input,pda,check,stages);
  if(diagnostics.status!=='PASS')continue;
  approved_pda_ids.push(pda.pda_id);
  approved_grades.add(pda.grade);
  for(const id of check.contribution_ids||[])approved_contribution_ids.add(id);
  for(const id of check.stage_ids||[])approved_stage_ids.add(id);
 }
 return {
  approved_pda_ids,
  approved_grades:[...approved_grades].sort((a,b)=>a-b),
  approved_contribution_ids:[...approved_contribution_ids],
  approved_stage_ids:[...approved_stage_ids],
 };
}

// Produces source-bound work items for the existing one-revision Blueprint repair.
// It diagnoses evidence gaps and never changes a gate or approves a claim.
export function buildPdaCoverageRepairTargets(input,audit){
 const stages=new Map(input.blueprint.project_stages.map(stage=>[stage.stage_id,stage]));
 const selected=input.curriculum.pdas.filter(pda=>input.constraints.selected_pda_ids.includes(pda.pda_id));
 return selected.flatMap(pda=>{
  const checks=(audit?.pda_checks||[]).filter(row=>row?.pda_id===pda.pda_id),check=checks.length===1?checks[0]:null;
  const baseDiag=check?pdaComponentDiagnostics(input,pda,check,stages):{status:'NOT_EVALUABLE',reasons:[checks.length?'PDA_REVIEW_ROW_DUPLICATE':'PDA_REVIEW_ROW_MISSING'],component_diagnostics:[],unanchored_official_terms:[...(pda.pda_official||'').matchAll(/[\p{L}\p{N}]+/gu)].map(match=>({term:match[0],offset:match.index})),passed_component_indices:[]};
  const diagnostics=check?baseDiag:{...baseDiag,...classifyPdaFailureCategory(input,pda,stages,baseDiag)};
  const reviewerStatus=check?{bps004:check.bps004??null,bps005:check.bps005??null}:{bps004:null,bps005:null};
  if(diagnostics.status==='PASS'&&reviewerStatus.bps004==='PASS'&&reviewerStatus.bps005==='PASS')return [];
  const ownerContributions=input.blueprint.grade_contributions.filter(row=>row.grade===pda.grade&&row.pda_ids.includes(pda.pda_id)).map(row=>({contribution_id:row.contribution_id,project_contribution:row.project_contribution,expected_evidence:row.expected_evidence}));
  const focusedSessions=input.blueprint.session_progression.filter(session=>session.pda_focus.includes(pda.pda_id));
  const eligibleStageIds=new Set(focusedSessions.flatMap(session=>session.expected_output_artifact_ids||[]).flatMap(artifactId=>[...stages.values()].filter(stage=>stage.output_artifact_id===artifactId).map(stage=>stage.stage_id)));
  const eligibleStages=[...eligibleStageIds].map(stageId=>{const stage=stages.get(stageId);return {stage_id:stage.stage_id,output_artifact_id:stage.output_artifact_id,student_operation:stage.student_operation,expected_output:stage.expected_output,acceptance_criteria:stage.acceptance_criteria};});
  const required_field_updates=[
   ...(diagnostics.missing_in_contribution?.length?[{field:'grade_contributions.project_contribution',missing_terms:diagnostics.missing_in_contribution}]:[]),
   ...(diagnostics.missing_in_evidence?.length?[{field:'grade_contributions.expected_evidence',missing_terms:diagnostics.missing_in_evidence}]:[]),
   ...(diagnostics.missing_in_operation?.length?[{field:'project_stages.student_operation',missing_terms:diagnostics.missing_in_operation}]:[]),
  ];
  const reviewer_overridden_by_local_evidence=reviewerStatus.bps004==='PASS'&&reviewerStatus.bps005==='PASS'&&diagnostics.status!=='PASS';
  return [{target_id:`PDA_COVERAGE:${pda.pda_id}:GRADE_${pda.grade}`,pda_id:pda.pda_id,owner_grade:pda.grade,official_text:pda.pda_official,reviewer_status:reviewerStatus,reviewer_overridden_by_local_evidence,local_status:diagnostics.status,local_reasons:diagnostics.reasons,failure_category:diagnostics.failure_category,representation_only:diagnostics.representation_only===true,missing_in_contribution:diagnostics.missing_in_contribution||[],missing_in_operation:diagnostics.missing_in_operation||[],missing_in_evidence:diagnostics.missing_in_evidence||[],required_field_updates,preserved_component_indices:diagnostics.passed_component_indices||[],unanchored_official_terms:(diagnostics.unanchored_official_terms||[]).slice(0,64),component_targets:(diagnostics.component_diagnostics||[]).filter(row=>row.missing_requirements.length||row.reviewer_status.bps004!=='PASS'||row.reviewer_status.bps005!=='PASS').slice(0,32),owner_contributions:ownerContributions,eligible_stage_evidence:eligibleStages}];
 });
}
// Aggregates explicit local judgements. Never infers pedagogy from verb keywords.
export function applyEvidenceAudit(input,output){
 const b=input.blueprint,stages=new Map(b.project_stages.map(s=>[s.stage_id,s]));
 const quoteValid=(ids,q)=>typeof q==='string'&&q.trim().length>0&&ids.some(id=>stages.get(id)?.student_operation.includes(q));
 const artifactsValid=(ids,artifacts)=>artifacts.length>0&&artifacts.every(id=>ids.some(s=>stages.get(s)?.output_artifact_id===id));
 const aggregate=(rule,units,checks,idKey,judge,validate)=>{
  const results=units.map(unit=>{
   const rows=(checks||[]).filter(c=>c[idKey]===unit[idKey]);
   if(rows.length!==1)return 'NOT_EVALUABLE';
   const c=rows[0];if(!['PASS','FAIL','NOT_EVALUABLE'].includes(c[judge]))return 'NOT_EVALUABLE';
   if(c[judge]!=='PASS')return c[judge];
   const validation=validate(c,unit);
   if(validation==='FAIL')return 'FAIL';
   return c[judge]==='PASS'&&validation!==true?'NOT_EVALUABLE':c[judge];
  });
  const result=results.includes('FAIL')?'FAIL':results.includes('NOT_EVALUABLE')||!results.length?'NOT_EVALUABLE':'PASS';
  const previous=output.findings?.find(f=>f.rule_id===rule);
  // An existing FAIL can never be washed out by an audit summary PASS.
  return {rule_id:rule,severity:'CRITICAL',status:previous?.status==='FAIL'?'FAIL':result,scope:rule==='BPS-004'||rule==='BPS-005'?'pda_checks':rule==='BPS-007'?'stage_checks':'methodology_checks',observed:JSON.stringify(checks||[]),expected:BPS[rule]};
 };
 const pdaUnits=input.curriculum.pdas.filter(p=>input.constraints.selected_pda_ids.includes(p.pda_id));
 const validatePda=(c,p)=>{
  const componentAudit=pdaComponentDiagnostics(input,p,c,stages);
  const contributionIds=Array.isArray(c.contribution_ids)?c.contribution_ids:[],stageIds=Array.isArray(c.stage_ids)?c.stage_ids:[],artifactIds=Array.isArray(c.artifact_ids)?c.artifact_ids:[];
  const detail={
   pda_id:p.pda_id,
   grade_match:c.grade===p.grade,
   contributions_present:contributionIds.length>0,
   contributions_valid:contributionIds.every(id=>b.grade_contributions.some(g=>g.contribution_id===id&&g.grade===p.grade&&g.pda_ids.includes(p.pda_id))),
   stages_valid:stageIds.length>0&&stageIds.every(id=>stages.has(id)),
   quote_valid:quoteValid(stageIds,c.operation_quote),
   artifacts_valid:artifactsValid(stageIds,artifactIds),
   evidence_reason_present:typeof c.evidence_reason==='string'&&c.evidence_reason.trim().length>0,
   component_audit:componentAudit.status
  };
  const valid=detail.grade_match&&detail.contributions_present&&detail.contributions_valid&&detail.stages_valid&&detail.quote_valid&&detail.artifacts_valid&&detail.evidence_reason_present&&componentAudit.status==='PASS';
  if(componentAudit.status==='FAIL')return 'FAIL';
  if(!valid)console.error('[BLUEPRINT_PDA_EVIDENCE_INVALID]',JSON.stringify({...detail,component_reasons:componentAudit.reasons}));
  return valid;
 };
 const findings=(output.findings||[]).filter(f=>!['BPS-004','BPS-005','BPS-007','BPS-008'].includes(f.rule_id));
 findings.push(aggregate('BPS-004',pdaUnits,output.pda_checks,'pda_id','bps004',validatePda),aggregate('BPS-005',pdaUnits,output.pda_checks,'pda_id','bps005',validatePda));
 findings.push(aggregate('BPS-007',b.project_stages,output.stage_checks,'stage_id','bps007',(c,s)=>quoteValid([s.stage_id],c.operation_quote)&&c.artifact_id===s.output_artifact_id&&c.criteria_quote.trim().length>0&&s.acceptance_criteria.some(a=>a.includes(c.criteria_quote))&&c.consumed_by.length>0&&c.consumed_by.every(id=>s.consumed_by.includes(id))&&c.outcome_link.trim().length>0));
 const diagnostics=stageCheckDiagnostics(input,output.stage_checks);
 const affected=diagnostics.filter(x=>x.status!=='PASS');
 findings.find(x=>x.rule_id==='BPS-007').observed=JSON.stringify({
  pass_count:diagnostics.filter(x=>x.status==='PASS').length,
  fail_count:diagnostics.filter(x=>x.status==='FAIL').length,
  not_evaluable_count:diagnostics.filter(x=>x.status==='NOT_EVALUABLE').length,
  global_fail_preserved:output.findings?.some(x=>x.rule_id==='BPS-007'&&x.status==='FAIL')||false,
  stage_diagnostics:affected.slice(0,24),omitted_count:Math.max(0,affected.length-24)
 });
 findings.push(aggregate('BPS-008',input.methodology.required_operations.map(operation_id=>({operation_id})),output.methodology_checks,'operation_id','bps008',(c,u)=>c.stage_ids.length>0&&c.stage_ids.every(id=>stages.get(id)?.methodology_operations.includes(u.operation_id))&&quoteValid(c.stage_ids,c.operation_quote)&&artifactsValid(c.stage_ids,c.artifact_ids)&&c.evidence_reason.trim().length>0));
 return findings;
}
export const EVIDENCE_INSTRUCTIONS=`Principio obligatorio: una declaración no constituye evidencia de su propio cumplimiento.
Antes de resumir hallazgos completa pda_checks para CADA PDA, stage_checks para CADA etapa y methodology_checks para CADA operación requerida. Cita fragmentos literales de student_operation y acceptance_criteria; no inventes citas. Evalúa cada regla independientemente: un mismo defecto puede fallar varias reglas.
BPS-004/005 PDA: para cada PDA, divide official_text en component_checks ordenados que cubran el texto COMPLETO carácter por carácter; official_span concatenados deben ser exactamente official_text, sin omisiones, reordenamientos ni texto añadido. Separa cada acción, objeto, cantidad/límite, condición, regularidad, relación y finalidad sustantivos; no agrupes acciones cognitivas independientes en una sola cita. Para cada componente, anchor_quote debe ser una subcadena literal de official_span y aparecer carácter por carácter en la project_contribution Y expected_evidence de la aportación del grado propietario, así como en una student_operation de una etapa citada; contribution_quote, operation_quote y evidence_quote deben ser citas literales verificables de esos campos. La etapa y el contribution_id deben pertenecer al PDA/grado auditado. Evalúa BPS-004 y BPS-005 por componente; un PASS de PDA sólo es válido si cada componente tiene citas completas, propias y pertinentes y ambos juicios son PASS. Una cita parcial de la operación, una razón afirmativa o el PASS global no sustituyen esta matriz. No transfieras a este grado la investigación de otro grado ni la intención global. Generaliza a cualquier desempeño, no a una lista fija de verbos. Si el esquema no puede demostrar cada vínculo, usa NOT_EVALUABLE; si evidencia contradice o no ejecuta un componente, FAIL.
BPS-004 LOCAL: PDA oficial completo -> acción cognitiva -> aportación DEL MISMO GRADO que posee ese PDA -> operación de ese grado en student_operation -> artefacto/evidencia. No transfieras a este grado la investigación de otro grado ni la intención global. Una aportación concreta que no realiza el desempeño falla BPS-004 aunque pda_analysis o el resto del proyecto lo prometa. BPS-005 contrasta evidencia del MISMO GRADO con ese desempeño.
BPS-007: por etapa sigue acción observable -> artefacto -> criterio/evidencia -> consumidor -> condición del resultado. Si expected_output promete algo que student_operation no produce, FAIL aunque exista output_artifact_id y orden correcto. Compara contradicciones entre intención y operación. No confundas el nombre de un artefacto con su realización.
BPS-008: por cada operación del catálogo identifica acción observable y resultado verificable, no uses metodología_operations como prueba. Reflexión no es intervención; difusión necesita comunicar a destinatarios; servicio requiere prestación; indagación requiere obtención/análisis de evidencia; presentación/aplicación debe realizarse. Una etapa puede realizar varias operaciones con una acción integrada viable: no exijas una sesión o artefacto separado por cada etiqueta. Si la acción explícitamente excluye el desempeño o sólo declara un resultado, FAIL. No apruebes por propósito futuro.
Si una condición no puede comprobarse, NOT_EVALUABLE; si está contradicha o ausente, FAIL. Cada cita debe ser literal de los datos originales. Para FAIL puedes dejar las citas/IDs que no existen vacíos, explica lo que falta. Devuelve el schema de revisión completo; no reescribas el Blueprint.`;
