export const HISTORY_UI = String.raw`
<style id="mp-history-style">
#mpHistoryView{display:none}.mp-history-head{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;margin-bottom:18px}.mp-history-head h2{margin:0 0 6px;font-size:26px}.mp-history-head p{margin:0;color:var(--muted,#6f7f92)}.mp-history-refresh{border:1px solid #d9e4ee;background:#fff;color:#29425e;border-radius:10px;padding:10px 14px;font-weight:800;cursor:pointer}.mp-history-state{padding:34px;text-align:center;background:#fff;border:1px solid var(--line,#dfe7f1);border-radius:18px;color:var(--muted,#6f7f92)}.mp-history-list{display:grid;gap:12px}.mp-history-card{background:#fff;border:1px solid var(--line,#dfe7f1);border-radius:17px;padding:18px 19px;box-shadow:0 8px 22px rgba(26,58,92,.05);display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px;align-items:center}.mp-history-card h3{margin:0 0 7px;font-size:17px;color:#10233c}.mp-history-meta{display:flex;gap:7px;flex-wrap:wrap;color:#617286;font-size:12px}.mp-history-tag{padding:4px 8px;border-radius:999px;background:#f1f6fb;border:1px solid #e0e9f2}.mp-history-status{font-weight:800}.mp-history-status.ok{color:#137553;background:#eaf8f2;border-color:#ccecdf}.mp-history-status.review{color:#946000;background:#fff6dc;border-color:#f2df9c}.mp-history-status.pending{color:#53677c}.mp-history-open{border:0;border-radius:10px;background:linear-gradient(90deg,#0f62cc,#1674e8);color:#fff;padding:10px 14px;font-weight:800;cursor:pointer}.mp-history-open:disabled{opacity:.45;cursor:not-allowed}.mp-history-back{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 14px;padding:12px 14px;background:#eef6ff;border:1px solid #d8e8f8;border-radius:12px}.mp-history-back button{border:0;background:#fff;color:#145eaa;border-radius:9px;padding:8px 11px;font-weight:800;cursor:pointer}.mp-history-back span{font-size:13px;color:#315c83;font-weight:700}.mp-history-empty-icon{font-size:28px;margin-bottom:8px}
@media(max-width:760px){.mp-history-head{display:block}.mp-history-refresh{margin-top:12px}.mp-history-card{grid-template-columns:1fr}.mp-history-open{width:100%}.mp-nav{grid-template-columns:repeat(6,1fr)!important}}
</style>
<script id="mp-history-script">(()=>{
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const methodology={abp:'Aprendizaje Basado en Problemas',steam:'Indagación STEAM',aprendizaje_servicio:'Aprendizaje Servicio',proyectos_comunitarios:'Proyectos Comunitarios'};
  let loaded=false;
  let items=[];
  let lastTitle='Planeación guardada';

  function dateLabel(value){try{return new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value))}catch{return String(value||'')}}
  function statusInfo(value){const status=String(value||'').toUpperCase();if(status==='DIRECT_PENDING')return{label:'Generación directa pendiente',className:'pending'};if(status==='DIRECT_UNCERTAIN')return{label:'Resultado sin confirmar',className:'review'};if(status==='DIRECT_RECOVERABLE')return{label:'Recuperable · evidencia guardada',className:'pending'};if(status==='APROBADO'||status==='READY_FOR_TEACHER')return{label:'Lista',className:'ok'};if(status==='R5_INCOMPLETE')return{label:'Incompleta · avance guardado',className:'pending'};if(status==='R5_WINDOW_CLOSED')return{label:'Ventana R5 cerrada · avance conservado',className:'pending'};if(status==='R5_VERSION_INCOMPATIBLE')return{label:'Versión anterior · solo consulta',className:'review'};if(status==='R5_RECOVERY_BLOCKED')return{label:'Detenida por validación',className:'review'};if(status==='R5_RECOVERY_UNAVAILABLE')return{label:'Sin recuperación verificada',className:'review'};if(status==='NEEDS_ADJUSTMENT'||status==='REVISAR')return{label:'Requiere ajuste pedagógico',className:'review'};if(status==='ERROR'||status==='REPROBADO'||status==='FAILED')return{label:'No disponible',className:'review'};return{label:'En proceso',className:'pending'}}
  function gradeLabel(value){const grades=Array.isArray(value)?value:[];return grades.length?grades.map(g=>g+'.º').join(', '):'Grados no registrados'}
  function planTitle(item){const raw=String(item.title||'').trim();if(raw)return raw.charAt(0).toUpperCase()+raw.slice(1);return 'Planeación del '+dateLabel(item.created_at)}
  function methodLabel(item){return item.methodology_label||methodology[item.methodology_id]||'Metodología registrada'}
  function recoveryStageLabel(value){return ({PROJECT_COMPOSITION:'Integración del proyecto',PROJECT_BLUEPRINT:'Diseño del proyecto',SESSION_AUTHORING:'Diseño de sesiones',SESSION_REPAIR:'Ajuste de sesiones',SESSION_REVIEW:'Validación pedagógica'})[value]||''}

  function shellReady(){
    if(document.getElementById('mpHistoryView'))return;
    const sidebar=document.getElementById('mpSidebar'),main=document.getElementById('mpMain'),legacy=document.getElementById('mpLegacyMain');
    if(!sidebar||!main||!legacy)return setTimeout(shellReady,80);
    const nav=sidebar.querySelector('.mp-nav');
    const link=document.createElement('a');link.href='#mis-planeaciones';link.id='mpHistoryNav';link.innerHTML='<span class="mp-icon">◷</span><span>Mis planeaciones</span>';
    const links=nav.querySelectorAll('a');(links[1]||links[links.length-1])?.insertAdjacentElement('afterend',link);
    const view=document.createElement('section');view.id='mpHistoryView';view.innerHTML='<div class="mp-history-head"><div><h2>Mis planeaciones</h2><p>Consulta las planeaciones vinculadas con tu cuenta.</p></div><button class="mp-history-refresh" id="mpHistoryRefresh">Actualizar</button></div><div id="mpHistoryContent" class="mp-history-state">Cargando tus planeaciones…</div>';
    main.insertBefore(view,legacy);
    link.addEventListener('click',event=>{event.preventDefault();showHistory();});
    document.getElementById('mpHistoryRefresh').addEventListener('click',()=>loadHistory(true));
    nav.querySelectorAll('a:not(#mpHistoryNav)').forEach(a=>a.addEventListener('click',()=>restorePlanner()));
  }

  function showHistory(){
    document.querySelectorAll('.mp-nav a').forEach(a=>a.classList.toggle('active',a.id==='mpHistoryNav'));
    document.getElementById('mpHero')?.style.setProperty('display','none');
    document.querySelector('.mp-kpis')?.style.setProperty('display','none');
    document.getElementById('mpLegacyMain')?.style.setProperty('display','none');
    document.getElementById('mpHistoryView')?.style.setProperty('display','block');
    document.getElementById('mpHistoryView')?.scrollIntoView({behavior:'smooth',block:'start'});
    if(!loaded)loadHistory();
  }

  function restorePlanner(){
    document.getElementById('mpHistoryView')?.style.setProperty('display','none');
    document.getElementById('mpHero')?.style.removeProperty('display');
    document.querySelector('.mp-kpis')?.style.removeProperty('display');
    document.getElementById('mpLegacyMain')?.style.removeProperty('display');
  }

  function renderList(){
    const root=document.getElementById('mpHistoryContent');if(!root)return;
    if(!items.length){root.className='mp-history-state';root.innerHTML='<div class="mp-history-empty-icon">▤</div><b>Aún no hay planeaciones guardadas.</b><div style="margin-top:6px">Cuando generes una, aparecerá aquí automáticamente.</div>';return;}
    root.className='mp-history-list';
    root.innerHTML=items.map(item=>{const status=statusInfo(item.status),title=planTitle(item),sessions=Number(item.recovery_available?item.session_count:0),stage=recoveryStageLabel(item.last_confirmed_stage),revTag=Number.isSafeInteger(item.recovery_revision)?'Rev. '+item.recovery_revision:'',progress=item.recovery_available?(stage?'Último avance confirmado: '+stage:'Contexto y ejecución inicial confirmados'):(stage?'Avance guardado: '+stage+(revTag?' ('+revTag+')':''):revTag);return '<article class="mp-history-card"><div><h3>'+esc(title)+'</h3><div class="mp-history-meta"><span class="mp-history-tag">'+esc(dateLabel(item.created_at))+'</span><span class="mp-history-tag">'+esc(gradeLabel(item.grades))+'</span><span class="mp-history-tag">'+esc(methodLabel(item))+'</span>'+(sessions?'<span class="mp-history-tag">'+sessions+' sesión'+(sessions===1?'':'es')+' verificadas</span>':'')+(progress?'<span class="mp-history-tag">'+esc(progress)+'</span>':'')+'<span class="mp-history-tag mp-history-status '+status.className+'">'+esc(status.label)+'</span></div></div><button class="mp-history-open" data-run="'+esc(item.run_id)+'" data-title="'+esc(title)+'" '+(item.has_output?'':'disabled')+'>'+(item.has_output?'Ver planeación':'Sin resultado')+'</button></article>'}).join('');
    root.querySelectorAll('[data-run]').forEach(button=>button.addEventListener('click',()=>openPlan(button.dataset.run,button.dataset.title)));
  }

  // R5 resume is an explicit teacher action. It is offered only for owned
  // pending rows returned by the LAB RLS history query; no request is sent on
  // page load, login, or history refresh.
  const renderHistoryBeforeResume=renderList;
  renderList=function(){
    renderHistoryBeforeResume();
    if(!window.MultiplanPlanRunInitialization||!items.length)return;
    const cards=[...document.querySelectorAll('#mpHistoryContent .mp-history-card')];
    items.forEach((item,index)=>{
      if(item.recovery_available!==true||!['DIRECT_PENDING','DIRECT_UNCERTAIN','DIRECT_RECOVERABLE','R5_INCOMPLETE','GENERATING','PENDING','QUEUED','PREPARED','INITIALIZING'].includes(String(item.status||'').toUpperCase()))return;
      const card=cards[index],current=card?.querySelector('[data-run]');if(!card||!current)return;
      let controls=card.querySelector('.mp-history-actions');if(!controls){controls=document.createElement('div');controls.className='mp-history-actions';current.replaceWith(controls);controls.appendChild(current);}
      const button=document.createElement('button');button.type='button';button.className='mp-history-open';button.textContent='Reanudar';button.dataset.resumeRun=String(item.run_id||'');
      button.addEventListener('click',()=>resumePlan(button.dataset.resumeRun,button));controls.prepend(button);
    });
  };

  function resumeMessage(code){
    if(code==='DIRECT_LIMIT_REACHED')return 'Se alcanzó el límite de solicitudes. Espera y reanuda el mismo intento.';
    if(code==='DIRECT_RESULT_UNCERTAIN'||code==='DIRECT_RESULT_UNCONFIRMED')return 'Todavía no hay una respuesta confirmada. Se conserva el intento y no se vuelve a solicitar a Gemini.';
    if(code==='DIRECT_NOT_DISPATCHED')return 'La solicitud aún no se ha enviado. Puedes reanudar el mismo intento.';
    if(code==='DIRECT_PENDING'||code==='DIRECT_TRANSPORT_UNCERTAIN'||code==='DIRECT_PERSISTENCE_UNCONFIRMED')return 'La respuesta o el guardado sigue pendiente. Reanuda este mismo intento.';
    if(String(code).startsWith('DIRECT_'))return 'No se pudo completar esta planeación directa. Se conserva el intento y su respuesta si se recibió.';
    if(code==='R5_ACCEPTANCE_CHECKPOINT_PAUSED')return 'Pausa controlada confirmada: se guardó el primer avance durable. Actualiza el historial y pulsa Reanudar para continuar desde el último checkpoint.';
    if(code==='R5_RECOVERY_PENDING_EVIDENCE')return 'Hay una operación pendiente sin resultado durable confirmado. Se conservó su identificador y no se volvió a enviar; actualiza más tarde para reconciliarla.';
    if(code==='R5_RECOVERY_LEASE_BUSY')return 'La recuperación ya está en curso en otra solicitud activa. Espera unos segundos y actualiza el historial antes de volver a intentarlo.';
    if(code==='R5_TERMINAL_WRITE_UNCONFIRMED')return 'No se confirmó el registro del resultado. Actualiza el historial antes de reintentar.';
    if(code==='R5_RECOVERY_INTEGRITY_BLOCKED'||code==='R5_VERSION_INCOMPATIBLE')return 'La versión o la integridad del avance no coinciden. El original se conserva.';
    if(code==='R5_TERMINAL_FAILED')return 'La ejecución terminó con error. Se conservan sus avances para revisión.';
    if(code==='R5_REVIEW_UNVERIFIABLE')return 'La revisión terminó sin evidencia verificable. Se conservan los avances. No se aprobó la planeación.';
    if(code==='R5_PIPELINE_PEDAGOGICAL_REJECTED')return 'Se recuperó el avance, pero la planeación requiere ajustes pedagógicos antes de poder entregarse. Tu avance sigue guardado.';
    if(code==='LAB_EVIDENCE_BLOCKED')return 'La recuperación quedó detenida por validación de evidencia durable (LAB_EVIDENCE_BLOCKED). El avance confirmado se conserva.';
    return 'La recuperación no fue confirmada'+(code&&code!=='RESUME_NOT_CONFIRMED'?' ('+code+')':'')+'. El estado durable se conserva; actualiza el historial antes de volver a intentarlo.';
  }

  async function resumePlan(runId,button){
    if(!window.MultiplanPlanRunInitialization||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(runId||''))return;
    button.disabled=true;button.textContent='Recuperando…';
    try{
      const response=await fetch('/api/v0125/unified-plan',{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({plan_run_mode:'RESUME',run_id:runId})});
      const data=await response.json();
      if(!response.ok||data?.status!=='READY_FOR_TEACHER'||data?.snapshot_persistence?.status!=='PERSISTED')throw new Error(data?.code||'RESUME_NOT_CONFIRMED');
      loaded=false;await loadHistory(true);
      const item=items.find(row=>row.run_id===runId);await openPlan(runId,planTitle(item||{title:'Planeación recuperada'}));
    }catch(error){
      const code=String(error?.message||'RESUME_NOT_CONFIRMED');
      if(code==='R5_ACCEPTANCE_CHECKPOINT_PAUSED'){loaded=false;await loadHistory(true);}
      else{button.disabled=false;button.textContent='Reanudar';}
      const root=document.getElementById('mpHistoryContent');if(root){root.querySelectorAll('.mp-history-resume-note').forEach(el=>el.remove());const note=document.createElement('div');note.className='mp-history-state mp-history-resume-note';note.textContent=resumeMessage(code);root.prepend(note);}
    }
  }

  async function loadHistory(force=false){
    if(loaded&&!force){renderList();return;}
    const root=document.getElementById('mpHistoryContent');if(root){root.className='mp-history-state';root.textContent='Cargando tus planeaciones…';}
    try{
      const response=await fetch('/api/history',{headers:{accept:'application/json'}});const data=await response.json();
      if(!response.ok)throw new Error(data.code==='AUTH_REQUIRED'?'Inicia sesión para consultar tu historial.':'No fue posible consultar el historial.');
      items=Array.isArray(data.items)?data.items:[];loaded=true;renderList();
    }catch(error){if(root){root.className='mp-history-state';root.innerHTML='<b>No fue posible cargar tus planeaciones.</b><div style="margin-top:7px">'+esc(error.message||error)+'</div>';}}
  }

  function renderSavedPlan(row,title){
    const data=row.model_output_json||{};
    const plan=document.getElementById('plan');
    if(!plan)throw new Error('La vista de planeación no está disponible.');
    try{state.latestPlanData=data;if(row.canonical_plan_hash)state.canonicalPlanHash=row.canonical_plan_hash;}catch{}
    let banner=document.getElementById('mpHistoryBackBanner');
    if(!banner){banner=document.createElement('div');banner.id='mpHistoryBackBanner';banner.className='mp-history-back';plan.prepend(banner);}
    banner.innerHTML='<button id="mpBackToHistory">← Mis planeaciones</button><span>'+esc(title)+'</span>';
    document.getElementById('mpBackToHistory').onclick=showHistory;
    const set=(id,html)=>{const el=document.getElementById(id);if(el)el.innerHTML=html};
    set('diagnosis',esc(data.diagnosis||'Sin diagnóstico registrado.'));
    const question=document.getElementById('question');if(question)question.textContent=data.guiding_question||'Sin pregunta guía registrada.';
    set('axes',(data.axes||[]).length?(data.axes||[]).map(axis=>'<div class="gradeBlock"><b>'+esc(axis.name||'Eje articulador')+'</b><br><span class="muted">'+esc(axis.reason||'')+'</span>'+(axis.action_in_sequence?'<br><b>Aplicación:</b> '+esc(axis.action_in_sequence):'')+'</div>').join(''):'<p class="muted">No se registraron ejes articuladores.</p>');
    const diff=(data.differentiation||[]).map(item=>'<div class="gradeBlock"><b>'+esc(item.grade||'')+'.º grado</b><br>'+esc(item.guidance||'')+'</div>').join('');
    set('organization','<p>'+esc(data.organization_multigrade||'')+'</p>'+(data.context_application?'<div class="notice"><b>Aplicación del contexto:</b> '+esc(data.context_application)+'</div>':'')+(diff?'<h4>Diferenciación por grado</h4>'+diff:''));
    if(typeof renderSessions==='function')renderSessions(data);

    const products=(data.products||[]).map(product=>'<div class="gradeBlock"><b>'+esc(product.grade||'')+'.º grado</b><br><b>Productos parciales:</b> '+esc((product.partial_products||[]).join(' · ')||'No registrados')+'<br><b>Evidencia final:</b> '+esc(product.final_evidence||'')+'</div>').join('');
    const evaluation=(data.evaluation||[]).map(item=>'<div class="gradeBlock"><b>'+esc(item.grade?item.grade+'.º · ':'')+esc(item.pda_id||'Evaluación')+'</b><br><b>Criterio:</b> '+esc(item.criterion||'')+'<br><b>Evidencia:</b> '+esc(item.evidence||'')+'<br><b>Instrumento:</b> '+esc(item.instrument||'')+'</div>').join('');
    set('evaluation',(products?'<h4>Productos y evidencias</h4>'+products:'')+(evaluation?'<h4>Evaluación alineada</h4>'+evaluation:'<p class="muted">No se registró evaluación.</p>'));
    set('ltgPlan',(data.ltg_use||[]).map(item=>'<div class="notice"><b>Uso del LTG para '+esc(item.pda_id||'el proyecto')+':</b> '+esc(item.usage||'')+(item.adaptation?'<br><b>Adaptación:</b> '+esc(item.adaptation):'')+'</div>').join('')||'<p class="muted">No se registró uso de LTG.</p>');
    const warnings=(data.warnings||[]).map(value=>'<div class="notice warn">'+esc(value)+'</div>').join('');
    const viability=data.viability?'<div class="notice"><b>Viabilidad pedagógica: '+esc(data.viability.level||'registrada')+'</b><br>'+esc(data.viability.reason||'')+'</div>':'';
    set('warnings',viability+warnings);
    if(data.teacher_presentation&&typeof window.mpRenderTeacherPlan==='function')window.mpRenderTeacherPlan(data);
    document.getElementById('mpHistoryView')?.style.setProperty('display','none');
    document.getElementById('mpHero')?.style.setProperty('display','none');
    document.querySelector('.mp-kpis')?.style.setProperty('display','none');
    document.getElementById('mpLegacyMain')?.style.removeProperty('display');
    plan.classList.remove('hidden');
    plan.scrollIntoView({behavior:'smooth',block:'start'});
  }

  async function openPlan(runId,title){
    lastTitle=title||lastTitle;
    const root=document.getElementById('mpHistoryContent');if(root){root.className='mp-history-state';root.textContent='Abriendo la planeación…';}
    try{
      const response=await fetch('/api/history/'+encodeURIComponent(runId),{headers:{accept:'application/json'}});const row=await response.json();
      if(!response.ok)throw new Error(row.code==='PLAN_NOT_FOUND'?'La planeación no existe o no pertenece a esta cuenta.':'No fue posible abrir la planeación.');
      if(!row.model_output_json)throw new Error('Esta ejecución no tiene un resultado disponible.');
      renderSavedPlan(row,lastTitle);
    }catch(error){if(root){root.className='mp-history-state';root.innerHTML='<b>No fue posible abrir la planeación.</b><div style="margin-top:7px">'+esc(error.message||error)+'</div><button class="mp-history-refresh" id="mpHistoryRetry" style="margin-top:12px">Volver al historial</button>';document.getElementById('mpHistoryRetry').onclick=()=>{renderList()};}}
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',shellReady);else shellReady();
})();</script>`;
