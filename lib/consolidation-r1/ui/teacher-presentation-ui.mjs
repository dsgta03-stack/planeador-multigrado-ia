export function renderTeacherActivity(block){
 const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
 const arr=v=>Array.isArray(v)?v:[];
 const field=(label,value)=>value?'<p><b>'+esc(label)+':</b> '+esc(value)+'</p>':'';
 const list=(label,values)=>arr(values).length?'<div><b>'+esc(label)+':</b><ul>'+values.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul></div>':'';
 const e=block.execution;
 let body='';
 if(e){
  body=field('Desarrollo',block.development);
  let procedure=field('Preparación',e.preparation)+field('Consigna',e.instruction)+field('Organización',e.grouping);
  procedure+='<ol>'+arr(e.student_steps).map(step=>'<li>'+esc(step)+'</li>').join('')+'</ol>'+field('Acción docente',block.teacher_role)+list('Preguntas y modelado',e.guidance);
  body+=arr(block.grade_participation).map(g=>'<section class="mpTeacherGrade"><b>'+esc(g.grade)+'.º grado</b>'+field('Acción',g.student_action)+field('Diferenciación',g.differentiation)+field('Evidencia por grado',g.evidence)+'</section>').join('');
  procedure+=list('Materiales y uso',arr(e.resource_use).map(r=>r.resource+': '+r.use))+list('Apoyos autorizados',block.supports)+field('Si no avanza',e.contingency);
  body+=field('Producto',block.output)+field('Evidencia',block.evidence)+list('Criterios',block.assessment_criteria);
  body+='<details class="mpTeacherProcedure" open><summary>Preparación, acompañamiento y recursos</summary>'+procedure+'</details>';
  body+=arr(block.ltg_use).map(u=>{const r=u.reference||{},pages=r.pages?String(r.pages.start)+'–'+String(r.pages.end):'';return '<section class="mpTeacherLTG"><b>Uso LTG</b>'+field('Libro/proyecto',[r.book,r.project].filter(Boolean).join(' · '))+field('Grado',r.grade)+field('Páginas verificadas',pages)+field('Actividad verificada',r.verified_activity?.summary)+field('Acción del alumnado',u.student_action)+field('Momento',u.moment)+field('Aporte al PDA/proyecto',u.purpose)+'</section>';}).join('');
  body+=field('Cierre/conexión',e.connection);
 }else{
  body=field('Desarrollo',block.narrative)+field('Acción docente',block.teacher_role)+list('Materiales',block.resources)+list('Apoyos',block.supports)+field('Evidencia',block.evidence)+list('Criterios',block.assessment_criteria);
 }
 if(block.kind==='rotation'){
  const modeLabel=m=>m==='directo'?'Uso directo':m==='adaptado'?'Uso adaptado':m==='complementario'?'Uso complementario':'';
  const taskHtml=arr(block.direct_tasks).map(t=>'<section class="mpTeacherGrade"><b>'+esc(t.grade)+'.º grado'+(arr(t.pda_ids).length?' · '+esc(t.pda_ids.join(', ')):' · Sin PDA asociado')+'</b>'+field('Actividad',t.accion)+field('Evidencia específica',t.evidencia)+field('Criterio observable',t.criterio)+field('Orientación de retroalimentación',t.retro)+'</section>').join('');
  const ltgHtml=arr(block.ltg_items).map(l=>'<section class="mpTeacherLTG"><b>LTG'+(modeLabel(l.mode)?' · '+esc(modeLabel(l.mode)):'')+' · '+esc(l.grade)+'.º'+(arr(l.pda_ids).length?' · '+esc(l.pda_ids.join(', ')):'')+'</b>'+field('Referencia',l.usage)+field('Adaptación',l.adaptation)+'</section>').join('');
  const autoHtml=arr(block.active_autonomous).length
   ?'<section class="mpTeacherGrade"><b>Trabajo autónomo activo</b><ul>'+block.active_autonomous.map(a=>'<li><b>'+esc(a.grades.map(g=>g+'.º').join(', '))+'</b> → '+esc(a.mission_id+' · '+a.titulo+(a.continuing?' (continúa)':''))+'</li>').join('')+'</ul></section>'
   :(arr(block.autonomous_grades).length&&block.autonomous?'<section class="mpTeacherGrade"><b>Trabajo autónomo simultáneo · '+esc(block.autonomous_grades.map(g=>g+'.º').join(', '))+'</b><p>'+esc(block.autonomous)+'</p></section>':'');
  return '<div class="mpTeacherBlock"><h5>'+esc(block.label||'Rotación')+(arr(block.grades).length?' · '+esc(block.grades.map(g=>g+'.º').join(', ')):'')+'</h5>'+field('Guía docente',block.narrative)+taskHtml+ltgHtml+autoHtml+'</div>';
 }
 return '<div class="mpTeacherBlock"><h5>'+esc(block.label||'Actividad')+(arr(block.grades).length?' · '+esc(block.grades.map(g=>g+'.º').join(', ')):'')+(block.minutes?' · '+esc(block.minutes)+' min':'')+'</h5>'+body+'</div>';
}
export function renderTeacherSessions(presentation){
 const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
 const direct=presentation.direct;
 const formatInstrument=inst=>{
  if(!inst)return '';
  if(typeof inst==='string')return '<p>'+esc(inst)+'</p>';
  if(typeof inst==='object'&&Array.isArray(inst.criterios)){
   return '<p><b>'+esc(inst.titulo||'Instrumento de evaluación')+'</b> ('+esc(inst.tipo||'Rúbrica')+')</p>'+
    '<table><thead><tr><th>Criterio</th><th>Inicial</th><th>En desarrollo</th><th>Logrado</th><th>Destacado</th></tr></thead><tbody>'+
    inst.criterios.map(r=>'<tr><td><b>'+esc(r.criterio)+'</b><br><small>'+esc((r.grados||[]).map(g=>g+'.º').join(', '))+(Array.isArray(r.pda_ids)&&r.pda_ids.length?' · '+esc(r.pda_ids.join(', ')):'')+'</small></td><td>'+esc(r.inicial)+'</td><td>'+esc(r.en_desarrollo)+'</td><td>'+esc(r.logrado)+'</td><td>'+esc(r.destacado)+'</td></tr>').join('')+
    '</tbody></table>';
  }
  return '';
 };
 const scopeHtml=direct&&Array.isArray(direct.curriculum_scope)&&direct.curriculum_scope.length?'<div class="mpTeacherBlock"><h5>Alcance curricular del proyecto</h5>'+direct.curriculum_scope.map(x=>'<p><b>'+esc(x.grade)+'.º · '+esc(x.pda_id)+'</b><br>Trabajado: '+esc(x.trabajado_en_proyecto)+'<br>Continuidad posterior: '+esc(x.continuidad_posterior)+'</p>').join('')+'</div>':'';
 const summary=direct?'<div class="mpTeacherBlock"><h5>Propósito y producto esperado</h5><p>'+esc(presentation.project_mission)+'</p><p><b>Producto o servicio esperado:</b> '+esc(presentation.project_final_product)+'</p>'+(direct.beneficiaries?'<p><b>Destinatarios:</b> '+esc(direct.beneficiaries)+'</p>':'')+'</div>'+scopeHtml:'';
 const assessment=direct?'<div class="mpTeacherBlock"><h5>Evaluación formativa</h5>'+formatInstrument(direct.instrument)+'<p><b>Valoración de impacto y barreras:</b> '+esc(direct.impact)+'</p>'+(direct.observations||[]).map(x=>'<p>'+esc(x)+'</p>').join('')+'</div>':'';
 const renderMatrix=matrix=>{
  if(!Array.isArray(matrix)||!matrix.length)return '';
  return '<div class="mpTeacherBlock"><h5>Vista rápida de la sesión (Matriz operativa)</h5><table><thead><tr><th>Bloque y tiempo</th><th>Atención directa</th><th>Trabajo autónomo activo</th></tr></thead><tbody>'+
   matrix.map(m=>'<tr><td><b>'+esc(m.label+' · '+m.minutes+' min')+'</b>'+(m.kind==='rotation'&&Array.isArray(m.direct_grades)&&m.direct_grades.length?'<br><small>Directa: '+esc(m.direct_grades.map(g=>g+'.º').join(', '))+'</small>':'')+'</td><td>'+esc(m.direct_summary)+'</td><td>'+esc(Array.isArray(m.autonomous_assignments)&&m.autonomous_assignments.length?m.autonomous_assignments.map(a=>a.grades.map(g=>g+'.º').join(', ')+' → '+a.mission_id+' · '+a.titulo+(a.continuing?' (continúa)':'')).join(' | '):m.autonomous_summary)+'</td></tr>').join('')+
   '</tbody></table></div>';
 };
 const renderMissions=missions=>{
  if(!Array.isArray(missions)||!missions.length)return '';
  return '<div class="mpTeacherBlock"><h5>Misiones de trabajo autónomo</h5>'+missions.map(m=>'<section class="mpTeacherGrade"><b>'+esc(m.mission_id+' · '+m.titulo+' ('+((m.grados||[]).map(g=>g+'.º').join(', '))+')')+'</b>'+(Array.isArray(m.active_rotations)&&m.active_rotations.length?'<p><small>Activa en rotación '+esc(m.active_rotations.join(', '))+'</small></p>':'')+'<p><b>Agrupamiento:</b> '+esc(m.agrupamiento)+'</p><p><b>Consigna:</b> '+esc(m.consigna)+'</p><p><b>Materiales:</b> '+esc((m.materiales||[]).join(' · '))+'</p><p><b>Horario y continuidad:</b> '+esc(m.horario_efectivo||m.inicio_y_continuidad||'')+'</p><p><b>Evidencia:</b> '+esc(m.evidencia)+'</p><p><b>Si terminan antes:</b> '+esc(m.extension)+'</p><p><b>Apoyo rezago / lectoescritura:</b> '+esc(m.apoyo_rezago)+'</p></section>').join('')+'</div>';
 };
 return summary+presentation.sessions.map(s=>'<div class="mpTeacherSession">'+(s.phase?'<span class="mpTeacherPhase">'+esc(s.phase)+'</span>':'')+'<h4>Sesión '+esc(s.session_number)+'</h4>'+(s.purpose?'<p><b>Propósito:</b> '+esc(s.purpose)+'</p>':'')+(Array.isArray(s.resources)&&s.resources.length?'<p><b>Recursos:</b> '+esc(s.resources.join(' · '))+'</p>':'')+renderMatrix(s.schedule_matrix)+((s.activity_blocks||[]).some(b=>b.execution)||Array.isArray(s.schedule_matrix)&&s.schedule_matrix.length?'':(s.teacher_narrative?'<p class="mpTeacherNarrative">'+esc(s.teacher_narrative)+'</p>':''))+(s.activity_blocks||[]).map(renderTeacherActivity).join('')+renderMissions(s.autonomous_missions)+(s.ltg_decisions||[]).map(d=>'<p class="mpTeacherLTG"><b>Decisión LTG '+esc(d.project_id)+' · '+esc(d.decision)+':</b> '+esc(d.reason)+'</p>').join('')+(s.closure_narrative&&s.closure_narrative!==(s.activity_blocks||[]).at(-1)?.execution?.connection&&!(Array.isArray(s.schedule_matrix)&&s.schedule_matrix.length)?'<p class="mpTeacherNarrative"><b>Cierre:</b> '+esc(s.closure_narrative)+'</p>':'')+(direct&&(s.project_advance||s.partial_product)?'<p><b>Avance esperado:</b> '+esc(s.project_advance||s.partial_product)+'</p>':'')+(direct&&s.prepares_next?'<p><b>Prepara la siguiente sesión:</b> '+esc(s.prepares_next)+'</p>':'')+'</div>').join('')+assessment;
}

export const TEACHER_PRESENTATION_UI=String.raw`
<style id="mp-teacher-style">
#mpTeacherVoiceNote{margin:10px 0;padding:10px 12px;border-radius:10px;background:#f0faf7;border:1px solid #cfe7df;color:#235a4a;font-size:13px;line-height:1.45}.mpTeacherSession{padding:15px 0;border-bottom:1px solid #dfe7f1}.mpTeacherSession:last-child{border-bottom:0}.mpTeacherSession h4{margin:0 0 8px;font-size:17px}.mpTeacherNarrative{line-height:1.62;color:#20354d}.mpTeacherBlock{margin:9px 0;padding:11px 13px;border-left:3px solid #19a990;background:#f7fbfa;border-radius:8px;line-height:1.55}.mpTeacherBlock h5{margin:0 0 8px;font-size:15px}.mpTeacherBlock p{margin:7px 0}.mpTeacherGrade,.mpTeacherLTG{padding:8px 10px;margin:8px 0;border:1px solid #dfe7f1;border-radius:8px}.mpTeacherBlock ol,.mpTeacherBlock ul{padding-left:22px}.mpTeacherPhase{display:inline-block;margin-bottom:8px;padding:5px 8px;border-radius:8px;background:#eaf4ff;color:#145eaa;font-size:12px;font-weight:850}#mpTechnicalTrace{margin-top:18px;border:1px solid #dfe7f1;border-radius:11px;padding:10px 12px;background:#fafcfe}#mpTechnicalTrace summary{cursor:pointer;font-weight:800;color:#536b82}
</style>
<script id="mp-teacher-script">
(()=>{
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const renderTeacherActivity=${renderTeacherActivity.toString()};
const renderTeacherSessions=${renderTeacherSessions.toString()};
function renderTeacher(data){
 const p=data?.teacher_presentation;if(!p||!Array.isArray(p.sessions)||!p.sessions.length)return;
 const plan=document.getElementById('plan');const seq=document.getElementById('sessionsPlan');if(!plan||!seq)return;
 let header=document.getElementById('mpPlanMethodHeader');if(!header){header=document.createElement('div');header.id='mpPlanMethodHeader';header.className='mpPlanMethodHeader';plan.insertBefore(header,plan.firstChild)}
 const existingMeta=header.querySelector('.meta')?.outerHTML||'';const phaseLine=header.querySelector('.mpMethodPhases')?.outerHTML||'';
 header.innerHTML='<div class="muted">Proyecto generado por Multiplan</div><h2>'+esc(p.project_title||'Proyecto')+'</h2>'+existingMeta+'<div id="mpTeacherVoiceNote"><b>Guía docente:</b> '+(p.direct?'Generación directa. Revisa las actividades y evidencias antes de aplicarlas.':'Procedimiento, diferenciación, evidencias y referencias aprobadas.')+' Los PDA y referencias curriculares oficiales no se reescriben.</div>'+phaseLine;
 let detail=document.getElementById('mpTechnicalTrace');if(!detail){detail=document.createElement('details');detail.id='mpTechnicalTrace';seq.insertAdjacentElement('afterend',detail)}detail.innerHTML='<summary>Ver detalle técnico y trazabilidad original</summary><pre>'+esc(JSON.stringify({sessions:data.sessions,traceability:data.traceability,source_trace:data.source_trace},null,2))+'</pre>';
 if(p.direct){
  // Replace all provisional form values with the persisted direct plan.
  const set=(id,html)=>{const node=document.getElementById(id);if(node)node.innerHTML=html};
  set('diagnosis',esc(data.context));
  set('question',esc(data.problem));
  set('axes','');
  set('selectedPlan',(data.selected_pdas||[]).map(x=>'<div class="gradeBlock"><b>'+esc(x.grade)+'.º · '+esc(x.field)+' · '+esc(x.pda_id)+'</b><br>'+esc(x.content_official)+'<br>'+esc(x.pda_official)+'</div>').join(''));
  set('evaluation','<h4>Instrumento</h4>'+(typeof p.direct.instrument==='string'?'<p>'+esc(p.direct.instrument)+'</p>':'<p><b>'+esc(p.direct.instrument?.titulo||'Instrumento')+'</b> ('+esc(p.direct.instrument?.tipo||'Rúbrica')+')</p>'+((p.direct.instrument?.criterios||[]).map(r=>'<div class="gradeBlock"><b>'+esc(r.criterio)+'</b><br>Inicial: '+esc(r.inicial)+'<br>En desarrollo: '+esc(r.en_desarrollo)+'<br>Logrado: '+esc(r.logrado)+'<br>Destacado: '+esc(r.destacado)+'</div>').join('')))+(data.evaluation||[]).map(x=>'<div class="gradeBlock"><b>Sesión '+esc(x.session_number)+' · '+esc(x.grade)+'.º · '+esc(x.pda_id)+'</b><br>Criterio: '+esc(x.criterion)+'<br>Evidencia: '+esc(x.evidence)+'<br>Orientación de retroalimentación: '+esc(x.feedback)+'</div>').join(''));
  set('ltgPlan',(data.ltg_use||[]).map(x=>'<p><b>'+esc(x.pda_id)+'</b> '+esc(x.usage)+'<br>'+esc(x.adaptation)+'</p>').join('')||(p.direct.no_catalog_ltg_links?'Sin vínculos LTG catalogados.':'Sin libros seleccionados.'));
  const noticeEl=plan.querySelector(':scope > .notice');
  if(noticeEl){
   noticeEl.className='notice';
   noticeEl.textContent='Planeación generada y guardada en tu historial. Pendiente de revisión pedagógica del docente antes de aplicarla en aula.';
  }
  const statusEl=document.getElementById('status');
  if(statusEl){
   if(statusEl.previousElementSibling)statusEl.previousElementSibling.textContent='Estado de la planeación';
   statusEl.textContent='✅ Planeación generada y guardada';
   statusEl.style.color='#1d6a45';
  }
  const checksEl=document.getElementById('checks');
  if(checksEl){
   const sc=Array.isArray(data.sessions)?data.sessions.length:(Array.isArray(p.sessions)?p.sessions.length:0);
   const pc=Array.isArray(data.selected_pdas)?data.selected_pdas.length:0;
   checksEl.innerHTML=[
    '✔ Planeación generada y guardada correctamente en tu historial'+(sc||pc?' ('+sc+' sesión'+(sc===1?'':'es')+', '+pc+' PDA, 1 docente)':''),
    '📝 Revisión pedagógica docente pendiente antes de aplicar en aula',
    '✔ Disponible para revisar y descargar en Word editable (.docx)'
   ].map(x=>'<div>'+esc(x)+'</div>').join('');
  }
  const obs=Array.isArray(p.direct.observations)?p.direct.observations:[];
  set('warnings',obs.length?obs.map(x=>'<div class="notice warn">⚠ '+esc(x)+'</div>').join(''):'<p class="muted">Sin observaciones técnicas pendientes. Revisa las actividades, tiempos y evidencias antes de aplicar la planeación con tu grupo.</p>');
 }
 seq.innerHTML=renderTeacherSessions(p);
 setTimeout(()=>header.scrollIntoView({behavior:'smooth',block:'start'}),80);
}
window.mpRenderTeacherPlan=renderTeacher;
function wrap(){const prior=window.fetch.bind(window);window.fetch=async function(input,init={}){const url=typeof input==='string'?input:(input?.url||'');const r=await prior(input,init);if(url.includes('/api/gemini-plan')){const c=r.clone();c.json().then(d=>{if(r.ok&&d.teacher_presentation)setTimeout(()=>renderTeacher(d),220)}).catch(()=>{})}return r}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wrap);else wrap();
})();
</script>`;
