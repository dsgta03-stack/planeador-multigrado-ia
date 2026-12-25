// Only the provider projection is reduced. Authoritative sources and their
// hashes are never mutated. Without a binding selection retain the catalog.
export function providerContext(input,composition=null){
 const projects=input?.curriculum?.ltg;
 if(!Array.isArray(projects)||!projects.length)return input;
 const selections=input.blueprint?.ltg_strategy?.selections;
 const approved=Array.isArray(selections);
 const bound=approved?selections:composition?.base?[composition.base,...(composition.enrichments||[]),...(composition.references||[])]:null;
 if(!bound)return input;
 const explicit=input.constraints?.explicit_ltg_selections||[];
 const id=x=>typeof x==='string'?x:x?.project_id;
 if(!Array.isArray(explicit)||explicit.some(x=>!id(x)))return input;
 const keep=new Set([...explicit,...bound].map(id).filter(Boolean));
 if(!approved&&!keep.size)return input;
 const selected=projects.filter(project=>keep.has(project.project_id)).map(project=>{
  if(!approved||explicit.some(x=>id(x)===project.project_id))return project;
  const rows=bound.filter(row=>id(row)===project.project_id);
  if(!Array.isArray(project.verified_activities)||!rows.every(row=>Array.isArray(row.activity_ids)))return project;
  const ids=new Set(rows.flatMap(row=>row.activity_ids));
  return {...project,verified_activities:project.verified_activities.filter(a=>ids.has(a.activity_id))};
 });
 return {...input,curriculum:{...input.curriculum,ltg:selected}};
}
