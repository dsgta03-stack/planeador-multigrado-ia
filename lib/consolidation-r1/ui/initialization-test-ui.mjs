export const INITIALIZATION_TEST_UI=`<section id="mp-initialization-test"><p>Prueba sintética de persistencia. No genera planeaciones.</p><button type="button" id="mp-init-prepare">Preparar identificadores (sin enviar)</button><button type="button" id="mp-init-send">Enviar / repetir mismo intento</button><button type="button" id="mp-init-discard">Enviar descartando respuesta</button><button type="button" id="mp-init-conflict">Comprobar conflicto</button><button type="button" id="mp-init-recover">Consultar intento existente (sólo lectura)</button><pre id="mp-init-result"></pre></section><script>
(()=>{
 const key='multiplan-initialization-test-v1';
 const prepare=()=>{
  const session=window.MultiplanAuth?.getSession();
  if(!session?.user?.id){document.getElementById('mp-init-result').textContent='Inicie sesión primero';return;}
  let id=sessionStorage.getItem(key);if(!id){id=crypto.randomUUID();sessionStorage.setItem(key,id);}
  document.getElementById('mp-init-result').textContent=JSON.stringify({teacher_uuid:session.user.id,initialization_id:id,note:'Identidad mostrada para configuración; Supabase Auth la validará en servidor. No se envió inicialización.'});
 };
 async function send(discard,conflict=false){
  const out=document.getElementById('mp-init-result');
  if(!window.MultiplanAuth?.getSession()){out.textContent='Sesión docente requerida';return;}
  let id=sessionStorage.getItem(key);
  if(!id){id=crypto.randomUUID();sessionStorage.setItem(key,id);}
  // Existing /api/ fetch wrapper attaches authentication; never read/copy token here.
  // Persist uncertainty BEFORE dispatch. Reload cannot turn an ambiguous write into NEW.
  const uncertaintyKey=key+'.uncertain.'+id,uncertain=sessionStorage.getItem(uncertaintyKey)==='1';
  sessionStorage.setItem(uncertaintyKey,'1');
  try{const r=await window.fetch('/api/initialization-persistence-test',{method:'POST',headers:{'content-type':'application/json',...(uncertain?{'x-multiplan-initialization-uncertain':'1'}:{})},body:JSON.stringify({initialization_id:id,discard_response:discard,conflict_probe:conflict})});const b=await r.json();out.textContent=JSON.stringify({initialization_id:id,http_status:r.status,code:b.code,run_id:b.run_id});}
  catch{out.textContent=JSON.stringify({initialization_id:id,code:'TEST_RESPONSE_UNKNOWN_RETRY_SAME_ID'});}
 }
 document.getElementById('mp-init-send').onclick=()=>send(false);
 document.getElementById('mp-init-discard').onclick=()=>send(true);
 document.getElementById('mp-init-prepare').onclick=prepare;
 const recoverButton=document.getElementById('mp-init-recover');
 recoverButton.onclick=async()=>{
  const out=document.getElementById('mp-init-result'),id=sessionStorage.getItem(key);
  if(!id){out.textContent='Prepare el UUID original antes de consultar; no se generó otro.';return;}
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)){out.textContent='UUID inválido; consulta bloqueada.';return;}
  try{const r=await window.fetch('/api/history/'+id+'?metadata=1',{method:'GET'});const b=await r.json();out.textContent=JSON.stringify({http_status:r.status,...b});}catch{out.textContent='PLAN_RUN_READ_UNAVAILABLE; no se inició ninguna escritura.';}
 };
 document.getElementById('mp-init-conflict').onclick=()=>send(false,true);
})();</script>`;
