import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCriticalClaimsReviewRequest,criticalClaimsGate} from '../critical-audit.mjs';
import {workedSemanticMissing} from '../../session-graph-v1/authoring.mjs';
import {workedApplicability} from '../worked-applicability.mjs';
import {createSplitCriticalReview} from '../session-provider-split-critical.mjs';

const F4='Indaga en fuentes primarias o secundarias bibliográficas, orales, hemerográficas, digitales, iconográficas, materiales (objetos de uso cotidiano, edificaciones), sobre pueblos originarios que habitaron lo que hoy es el territorio nacional, antes de la primera invasión europea, por ejemplo, Olmecas, Teotihuacanos, Mayas, Zapotecas, Toltecas, Mixtecas y Mexicas. Si es el caso, identifica los pueblos originarios que habitaban el territorio que hoy ocupa su entidad antes de la primera invasión europea.';
const F5='Argumenta por qué la megadiversidad de México es parte de su patrimonio biocultural, para comprender su estrecha vinculación con el desarrollo social, la salud y el bienestar de la población, y ejemplifica elementos del patrimonio biocultural de México reconocidos a nivel mundial.';
const inputFor=(official,action='Investiga.',pda_id=official===F4?'F4-ENS-3-026':'F5-ENS-6-008')=>({blueprint:{final_outcome:{functional_requirements:[]}},curriculum:{pdas:[{pda_id,grade:official===F4?3:6,pda_official:official}]},graph:{sessions:[{session_number:1,stage_ids:[],activities:[{activity_id:'a',evidence:'registro',grade_participation:[{grade:official===F4?3:6,student_action:action,evidence:'registro',pda_mobilization:[{pda_id,status:'WORKED'}]}],assessment_criteria:[]}]}]}});

for(const [name,official] of [['F4',F4],['F5',F5]])test(`${name}: reviewer receives authoritative applicability rather than narrative examples`,()=>{
 const request=buildCriticalClaimsReviewRequest(inputFor(official));
 assert.ok(request.claims.worked[0].applicability,'WORKED claim has no applicability contract');
 assert.match(request.instruction,/NUNCA crean componentes nuevos/);
});

test('F4 local rules already exclude communication and preserve inquiry guardrails',()=>{
 const missing=workedSemanticMissing(F4,'Investiga.');
 assert.deepEqual(missing,['INDAGA_SOURCE_OR_OBSERVATION','INDAGA_PROCESS_OR_CONTRAST','INDAGA_TRACEABLE_RECORD']);
 assert.ok(!missing.includes('SHARE_OR_COMMUNICATE_PURPOSE'));
});

// Reproduces the downstream failure with the two provider judgments reported
// by the real run. This is an injected audit, not a live-provider reproduction.
for(const [official,component] of [[F4,'SHARE_OR_COMMUNICATE_PURPOSE'],[F5,'PROPONE_LOCAL_ACTION']])test(`reported false component ${component} blocks the current gate`,()=>{
 const input=inputFor(official),request=buildCriticalClaimsReviewRequest(input),claim=request.claims.worked[0];
 const audit={input_hash:request.input_hash,worked_audits:[{activity_id:claim.activity_id,grade:claim.grade,pda_id:claim.pda_id,status:'FAIL',reason:'Reported reviewer requirement',component_checks:[{component,satisfied:false,exact_quote:''}]}],methodology_link_audits:[],functional_link_audits:[]};
 assert.equal(criticalClaimsGate(input,audit).status,'FAIL');
});

test('F4 official activates inquiry, scope and conditional local identification, never socialization',()=>{
 const a=workedApplicability(F4);
 assert.deepEqual(a.engine_requirements,['INDAGA_SOURCE_OR_OBSERVATION','INDAGA_PROCESS_OR_CONTRAST','INDAGA_TRACEABLE_RECORD','INDAGA_OFFICIAL_SCOPE']);
 assert.ok(!JSON.stringify(a).includes('SOCIALIZA_RESULTS'));
 assert.ok(!JSON.stringify(a).includes('SHARE_OR_COMMUNICATE_PURPOSE'));
 assert.equal(a.official_components.join(' '),F4);
 assert.ok(a.official_components.some(c=>c.startsWith('Si es el caso, identifica')));
});

test('F5 official preserves argumentation, social/health/wellbeing links and examples without a proposal',()=>{
 const a=workedApplicability(F5);
 assert.deepEqual(a.engine_requirements,[]);
 assert.equal(a.official_components.join(' '),F5);
 for(const text of ['Argumenta por qué','desarrollo social','la salud y el bienestar','ejemplifica elementos del patrimonio biocultural'])assert.ok(a.official_components.some(c=>c.includes(text)));
 assert.ok(!JSON.stringify(a).includes('PROPONE_LOCAL_ACTION'));
});

for(const verb of ['comparte','socializa','comunica'])test(`official ${verb} still requires communication`,()=>{
 assert.ok(workedApplicability(`Indaga los acuerdos y ${verb} sus resultados.`).engine_requirements.includes('SHARE_OR_COMMUNICATE_PURPOSE'));
});
test('official propone still requires an executed proposal',()=>{
 assert.ok(workedApplicability('Explica el conflicto y propone un acuerdo.').engine_requirements.includes('PROPONE_LOCAL_ACTION'));
 assert.ok(workedSemanticMissing('Explica el conflicto y propone un acuerdo.','Explica el conflicto.').includes('PROPONE_LOCAL_ACTION'));
});

const f4Action='Consultan fuentes bibliográficas y testimonios sobre pueblos originarios anteriores a la primera invasión europea; comparan las formas de vida de Mayas y Mexicas y registran en fichas la información con su fuente. Identifican en un mapa los pueblos originarios que habitaban su entidad antes de la invasión europea cuando corresponde.';
test('F4 sufficient local inquiry needs no communication',()=>{
 assert.deepEqual(workedSemanticMissing(F4,f4Action),[]);
});
for(const [action,missing] of [
 ['Investigan pueblos originarios.','INDAGA_SOURCE_OR_OBSERVATION'],
 ['Comparan pueblos originarios y registran diferencias.','INDAGA_SOURCE_OR_OBSERVATION'],
 ['Consultan libros sobre pueblos originarios y registran información.','INDAGA_PROCESS_OR_CONTRAST'],
 ['Consultan libros sobre pueblos originarios y contrastan la información.','INDAGA_TRACEABLE_RECORD'],
 ['Consultan el menú del comedor; comparan alimentos y registran cantidades.','INDAGA_OFFICIAL_SCOPE']
])test(`F4 local preflight remains fail-closed: ${missing}: ${action}`,()=>{
 assert.ok(workedSemanticMissing(F4,action).includes(missing));
});

// These are explicit semantic-audit fixtures. They test the gate's handling of
// genuine component failures, not the provider's ability to judge pedagogy.
const auditedGate=(official,action,checks)=>{
 const input=inputFor(official,action),request=buildCriticalClaimsReviewRequest(input),c=request.claims.worked[0];
 return criticalClaimsGate(input,{input_hash:request.input_hash,worked_audits:[{activity_id:c.activity_id,grade:c.grade,pda_id:c.pda_id,status:checks.every(x=>x.satisfied)?'PASS':'FAIL',component_checks:checks,reason:'Explicit semantic audit fixture'}],methodology_link_audits:[],functional_link_audits:[]});
};
const check=(component,exact_quote='')=>({component,satisfied:!!exact_quote,exact_quote});
test('F4 genuine complete audit passes without a communication component',()=>{
 assert.equal(auditedGate(F4,f4Action,[check('INDAGA_SOURCE_OR_OBSERVATION','Consultan fuentes bibliográficas y testimonios sobre pueblos originarios'),check('INDAGA_PROCESS_OR_CONTRAST','comparan las formas de vida de Mayas y Mexicas'),check('INDAGA_TRACEABLE_RECORD','registran en fichas la información con su fuente'),check('INDAGA_OFFICIAL_SCOPE','sobre pueblos originarios anteriores a la primera invasión europea'),check('identifica los pueblos originarios que habitaban el territorio que hoy ocupa su entidad','Identifican en un mapa los pueblos originarios que habitaban su entidad antes de la invasión europea cuando corresponde')]).status,'PASS');
});
test('F4 missing applicable local identification still fails the semantic gate',()=>{
 assert.equal(auditedGate(F4,'Consultan libros sobre pueblos originarios; comparan y registran información.',[check('identifica los pueblos originarios que habitaban el territorio que hoy ocupa su entidad')]).status,'FAIL');
});
const f5Witnesses=[['Argumenta','Argumentan que la milpa pertenece al patrimonio biocultural porque integra diversidad de maíz y conocimientos agrícolas transmitidos'],['desarrollo social','Relacionan el intercambio de semillas con la cooperación y el desarrollo social'],['salud y bienestar','Justifican que una alimentación diversa favorece la salud y el bienestar de la población'],['ejemplifica','Ejemplifican con la cocina tradicional mexicana reconocida a nivel mundial']];
const f5Action=f5Witnesses.map(x=>x[1]).join('. ')+'.';
for(const [component] of f5Witnesses)test(`F5 absence of genuine ${component} blocks approval`,()=>{
 const checks=f5Witnesses.map(([name,q])=>check(name,name===component?'':q));
 assert.equal(auditedGate(F5,f5Action,checks).status,'FAIL');
});
for(const action of ['Registran los acuerdos del grupo.','Describen la biodiversidad de México.'])test(`F5 insufficient semantic audit fails: ${action}`,()=>{
 assert.equal(auditedGate(F5,action,f5Witnesses.map(([name])=>check(name))).status,'FAIL');
});
test('F5 complete genuine audit passes without an agreement or proposal',()=>{
 assert.equal(auditedGate(F5,f5Action,f5Witnesses.map(([name,q])=>check(name,q))).status,'PASS');
});
test('gate still rejects absent audit and fabricated evidence',()=>{
 const input=inputFor(F5,f5Action);
 assert.equal(criticalClaimsGate(input).status,'NOT_EVALUABLE');
 assert.equal(auditedGate(F5,f5Action,[check('Argumenta','Cita inventada')]).status,'NOT_EVALUABLE');
});

test('split reviewer transports applicable contracts and examples cannot select requirements',async()=>{
 const input=inputFor(F4,f4Action),request=structuredClone(buildCriticalClaimsReviewRequest(input));
 request.instruction+=' Ejemplo ajeno: proponer acuerdos y socializar resultados.';
 const sent=[];
 const driver=createSplitCriticalReview({endpoint:'https://example.invalid/review',token:'x'.repeat(64),durableEvidence:false,minIntervalMs:0,fetchImpl:async(_u,init)=>{
  const body=JSON.parse(init.body);sent.push(body);
  const key={WORKED:'worked_audits',METHODOLOGY:'methodology_link_audits',FUNCTIONAL:'functional_link_audits'}[body.prompt.review_focus];
  return new Response(JSON.stringify({output:{input_hash:request.input_hash,[key]:[]}}),{status:200});
 }});
 await driver.sessionCriticalReview({input,request});
 const body=sent[0];
 assert.deepEqual(body.prompt.claims.worked[0].applicability,workedApplicability(F4));
 assert.match(body.prompt.instruction,/NUNCA crean componentes nuevos/);
 assert.ok(!body.prompt.instruction.includes('Ejemplo ajeno'));
 assert.ok(!body.prompt.instruction.includes('socialización explícita'));
 assert.ok(!body.prompt.instruction.includes('acuerdo concreto'));
});
