// Diagnostics only: no proposal text, source payload, credentials or coercion.
const type=value=>value===null?'null':Array.isArray(value)?'array':typeof value;
const state=(owner,key)=>!Object.hasOwn(owner||{},key)?'missing':owner[key]===null?'null':type(owner[key]);
const safeGrade=value=>{
 if(value===undefined)return {state:'undefined'};
 if(value===null||typeof value==='boolean')return value;
 if(typeof value==='number')return Number.isFinite(value)?value:{type:'number',state:String(value)};
 if(typeof value==='string'&&/^[+-]?\d+(?:\.\d+)?$/.test(value))return value;
 // Arbitrary invalid strings/objects could contain names or credentials.
 return {type:type(value),state:'redacted_invalid_value'};
};
const safeId=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value:null;
export function traceGradeCoverage({phase,revision,correlation_id,composition_id,telemetry,proposal,plan,error}){
 try{
  const rows=proposal?.grade_contributions;
  const expected=Array.isArray(plan?.grade_bindings)?plan.grade_bindings.map(row=>row?.grade):[];
  const received=Array.isArray(rows)?rows.map(row=>row?.grade):[];
  const has=(values,value)=>values.some(item=>item===value);
  const unique=values=>values.filter((value,index)=>values.findIndex(item=>item===value)===index);
  const duplicates=unique(received.filter((value,index)=>received.some((item,i)=>i!==index&&item===value)));
  const exact=Array.isArray(rows)&&rows.length===expected.length&&
   new Set(received).size===expected.length&&expected.every(value=>has(received,value));
  const grade_types=Array.isArray(rows)?rows.map((row,index)=>({index,row_type:type(row),
   grade_state:row&&typeof row==='object'?state(row,'grade'):'missing',grade_type:type(row?.grade)})):[];
  console.error(phase==='rejected'?'[BPD002_GRADE_COVERAGE_REJECTED]':'[BLUEPRINT_GRADE_COVERAGE_INPUT]',JSON.stringify({
   revision,correlation_id:safeId(correlation_id),composition_id:safeId(composition_id),
   request_ids:(Array.isArray(telemetry?.attempts)?telemetry.attempts:[]).map(row=>safeId(row.request_id)).filter(Boolean),
   grade_contributions_state:state(proposal,'grade_contributions'),
   expected_grades:expected.map(safeGrade),received_grades:Array.isArray(rows)?received.map(safeGrade):null,
   missing_grades:unique(expected.filter(value=>!has(received,value))).map(safeGrade),
   extra_grades:unique(received.filter(value=>!has(expected,value))).map(safeGrade),
   duplicated_grades:duplicates.map(safeGrade),grade_types,exact_grade_coverage:exact,
   rejection_rule:phase==='rejected'&&error?.rule==='BPD-002'?'BPD-002':null
  }));
 }catch{/* A telemetry failure must never affect construction, repair or validation. */}
}
