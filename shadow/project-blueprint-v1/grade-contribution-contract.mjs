// Provider instructions only. The compiler remains the authority for BPD-002
// and supplies curriculum bindings; no pedagogical contributions are generated here.
export function gradeContributionContract(plan,schema){
 return {
  expected_grades:plan.grade_bindings.map(row=>row.grade),
  required_row_count:plan.grade_bindings.length,
  authored_fields:[...schema.properties.grade_contributions.items.required],
  compiler_owned_fields:['contribution_id','pda_ids','curriculum_mode','integration_destination'],
  bindings:plan.grade_bindings.map(row=>({grade:row.grade,authorized_pda_ids:[...row.pda_ids],curriculum_mode:row.pda_ids.length?'PDA_SELECTED':'TRANSVERSAL_PROJECT'})),
  instruction:'grade_contributions debe contener exactamente una fila por CADA construction_plan.grade_bindings, incluso cuando pda_ids este vacio. No limites las filas a los grados con PDA seleccionado. Usa los authored_fields del schema: grade identifica el grado; learning_role explica su aprendizaje o participacion; project_contribution describe la aportacion concreta que produce para el MISMO proyecto y resultado; expected_evidence permite observar esa aportacion; complexity_level y support_need se ajustan al grado y las restricciones docentes. Para cada grado con PDA seleccionado, tanto project_contribution como expected_evidence deben nombrar explícitamente y con los términos literales del PDA oficial la acción cognitiva (por ejemplo, "indaga" o "registros de indagación") y TODOS los objetos, fuentes, fenómenos, condiciones y finalidades que acreditan el producto o registro observable de ese grado (no resumas expected_evidence con fórmulas genéricas como "la información encontrada" o "condiciones del siglo XIX"). Para un grado TRANSVERSAL_PROJECT diseña una accion pedagogica concreta, accesible y necesaria para el proyecto, con evidencia propia y vinculacion al producto compartido; no uses relleno generico ni copies mecanicamente la aportacion de otro grado. No inventes PDA ni atribuyas los de otro grado. Las bindings son autoridad de entrada, NO filas de salida: no escribas los compiler_owned_fields en la propuesta compacta; el compilador los completara desde el plan. Antes de responder comprueba que los grados de grade_contributions coincidan exactamente con expected_grades, sin faltantes, extras ni duplicados. La reparacion debe devolver la propuesta completa, no solo las filas faltantes.'
 };
}
export function gradeContributionRepair(proposal,plan,error){
 if(error?.rule!=='BPD-002'||!String(error?.message).includes('exact grade coverage required'))return null;
 const expected=plan.grade_bindings.map(row=>row.grade);
 const received=Array.isArray(proposal?.grade_contributions)?proposal.grade_contributions.map(row=>row?.grade):[];
 const unique=rows=>[...new Set(rows)];
 return {
  expected_grades:expected,
  received_grades:received,
  missing_grades:expected.filter(grade=>!received.includes(grade)),
  extra_grades:unique(received.filter(grade=>!expected.includes(grade))),
  duplicated_grades:unique(received.filter((grade,index)=>received.indexOf(grade)!==index))
 };
}
