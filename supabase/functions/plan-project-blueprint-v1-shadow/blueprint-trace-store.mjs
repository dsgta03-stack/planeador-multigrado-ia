const safe=id=>typeof id==='string'&&/^[a-zA-Z0-9-]{12,100}$/.test(id);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function blueprintTraceStore(store){
 return {
  async write({owner_id,run_id,trace}={}){
   if(!UUID.test(owner_id??'')||!UUID.test(run_id??'')||trace?.trace_version!=='BLUEPRINT_EVIDENCE_TRACE_V1'||!safe(trace.blueprint_id)||![1,2].includes(trace.blueprint_revision)||trace.run_id!==run_id||[trace.composition_id,trace.run_id].some(id=>id!==null&&!safe(id)))throw Error('BLUEPRINT_TRACE_SCOPE_INVALID');
   // The run-scoped object key makes cross-run lookups impossible even for
   // callers that can guess a blueprint or composition identifier.
   await store.put({owner_id,run_id,id:run_id,part:`trace-${trace.blueprint_id}-r${trace.blueprint_revision}`,data:trace});
  },
  async recover({owner_id,run_id,composition_id,blueprint_id}={}){
   if(!UUID.test(owner_id??'')||!UUID.test(run_id??'')||[composition_id,blueprint_id].some(id=>id!=null&&!safe(id)))throw Error('BLUEPRINT_TRACE_LOOKUP_INVALID');
   const files=await store.list({owner_id,run_id,id:run_id}),traces=[];
   for(const file of files){
    if(!/^trace-[a-zA-Z0-9-]{12,100}-r[12]\.json$/.test(file.name))continue;
    const trace=await store.get({owner_id,run_id,id:run_id,part:file.name.slice(0,-5)});
    if(!trace)throw Error('BLUEPRINT_TRACE_REFERENCE_MISSING');
    if(trace.run_id!==run_id||composition_id&&trace.composition_id!==composition_id||blueprint_id&&trace.blueprint_id!==blueprint_id)continue;
    traces.push(trace);
   }
   return traces.sort((a,b)=>a.blueprint_id.localeCompare(b.blueprint_id)||a.blueprint_revision-b.blueprint_revision);
  }
 };
}
