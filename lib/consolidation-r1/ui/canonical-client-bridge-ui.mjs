export const CANONICAL_CLIENT_BRIDGE_UI = String.raw`
<script id="mp-canonical-client-bridge-r1">
(()=>{
  let canonicalHash=null;
  const preflightEnabled=document.currentScript?.getAttribute?.('data-plan-run-preflight')==='1';
  const attemptsKey='multiplan.planRunInitialization.v1';
  // Only UUIDs, hashes and fixed diagnostic states are stored, never inputs/JWT.
  const readAttempts=()=>{
    try{const raw=sessionStorage.getItem(attemptsKey),s=raw?JSON.parse(raw):{active:null,attempts:[]};
      if(!s||!Array.isArray(s.attempts)||!s.attempts.every(a=>a&&/^[a-f0-9-]{36}$/i.test(a.id)&&/^[a-f0-9]{64}$/.test(a.fingerprint)))throw Error();return s;
    }catch{throw Error('PLAN_RUN_BROWSER_STATE_UNAVAILABLE')}
  };
  const saveAttempts=s=>{try{sessionStorage.setItem(attemptsKey,JSON.stringify(s))}catch{throw Error('PLAN_RUN_BROWSER_STATE_UNAVAILABLE')}};
  const canonical=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  const initializationId=async body=>{
    if(!crypto?.randomUUID||!crypto?.subtle)throw Error('PLAN_RUN_BROWSER_CRYPTO_REQUIRED');
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(body)));
    const fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    const s=readAttempts();let a=s.attempts.find(x=>x.id===s.active),reused=!!a&&a.fingerprint===fingerprint;
    if(!reused){a={id:crypto.randomUUID(),fingerprint,state:'PREPARED',http_status:null};s.attempts.push(a);s.active=a.id;}
    a.state='SENT';saveAttempts(s);return {id:a.id,reused};
  };
  const noteAttempt=(id,state,status)=>{const s=readAttempts(),a=s.attempts.find(x=>x.id===id);if(a){a.state=state;a.http_status=status;saveAttempts(s)}};
  if(preflightEnabled){
    window.MultiplanPlanRunInitialization={
      newAttempt:()=>{const s=readAttempts();s.active=null;saveAttempts(s);},
      diagnostics:()=>readAttempts()
    };
    const anchor=document.getElementById('rebuild');
    if(anchor?.parentElement?.appendChild){const button=document.createElement('button');button.type='button';button.id='mp-new-plan-run-attempt';button.textContent='Iniciar otro intento';
      button.title='Conserva el intento anterior para diagnóstico. No reanuda ni envía una generación.';
      button.onclick=()=>window.MultiplanPlanRunInitialization.newAttempt();anchor.parentElement.appendChild(button);}
  }
  const getState=()=>{try{return typeof state!=='undefined'?state:null}catch{return null}};
  const text=id=>String(document.getElementById(id)?.value??'').trim();
  const parseList=value=>{
    const raw=String(value??'').trim();
    if(!raw||/^no especificados?$/i.test(raw))return [];
    return [...new Set(raw.split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean))];
  };
  const selectedPdas=()=>{
    const s=getState();
    try{return Object.values(s?.selected||{}).filter(Boolean).map(v=>({
      pda_id:String(v.pda_id||v.id||'').trim(),
      grade:Number(v.grade),
      field:v.field||null,
      content:v.content_official||v.content||null,
      pda:v.pda_official||v.pda||null
    })).filter(v=>v.pda_id&&Number.isInteger(v.grade))}
    catch{return []}
  };
  const students=grades=>{
    const s=getState(),src=s?.students||{},out={};
    for(const grade of grades){const n=Number(src[String(grade)]??src[grade]);if(Number.isInteger(n)&&n>0)out[String(grade)]=n}
    return out;
  };
  const upgradeGeneration=body=>{
    const grades=(Array.isArray(body.grados)?body.grados:Array.isArray(body.grades)?body.grades:[]).map(Number).filter(Number.isInteger);
    const checked=document.querySelector('input[name="mpMethod"]:checked')?.value||'';
    return {
      ...body,
      pdas:selectedPdas(),
      methodology_selection:body.methodology_selection||body.metodologia||checked,
      // Legacy LTG choices have no operational intent; never infer a teacher role.
      explicit_ltg_selections:body.explicit_ltg_selections===undefined?[]:body.explicit_ltg_selections,
      teacher_constraints:{
        students_by_grade:students(grades),
        reading_profile:String(body.lectura??body.reading_profile??text('reading')).trim(),
        writing_profile:String(body.escritura??body.writing_profile??text('writing')).trim(),
        autonomy_profile:String(body.autonomia??body.autonomy_profile??text('autonomy')).trim(),
        connectivity:String(body.conectividad??body.connectivity??text('connectivity')).trim(),
        available_resources:parseList(body.recursos??body.available_resources??text('resources')),
        supports:parseList(body.apoyos??body.supports??text('supports')),
        teacher_explicit_constraints:Array.isArray(body.teacher_explicit_constraints)?body.teacher_explicit_constraints:[]
      }
    };
  };
  const rememberHash=value=>{
    const h=String(value||'').trim();
    if(!/^[0-9a-f]{64}$/i.test(h))return;
    canonicalHash=h;
    const s=getState();if(s)s.canonicalPlanHash=h;
  };
  const currentHash=()=>canonicalHash||getState()?.canonicalPlanHash||'';
  const prior=window.fetch.bind(window);
  window.fetch=async function(input,init={}){
    const url=typeof input==='string'?input:(input?.url||'');
    let next=init;
    if(url.includes('/api/gemini-plan')&&typeof init.body==='string'){
      try{next={...init,body:JSON.stringify(upgradeGeneration(JSON.parse(init.body||'{}')))}}catch{}
    }
    if((url.includes('/api/pedagogical-review')||url.includes('/api/export/docx'))&&typeof next.body==='string'){
      try{const b=JSON.parse(next.body||'{}'),h=currentHash();if(h)b.canonical_plan_hash=h;next={...next,body:JSON.stringify(b)}}catch{}
    }
    let attempt=null;
    if(preflightEnabled&&/\/api\/(gemini-plan|v0125\/unified-plan|certified-plan)(?:$|\?)/.test(url)&&typeof next.body==='string'){
      const b=JSON.parse(next.body);
      if(b.plan_run_mode==='RESUME'){
        if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(b.run_id||''))throw Error('R5_RESUME_RUN_ID_REQUIRED');
        const headers=new Headers(next.headers||{});headers.set('x-multiplan-initialization-id',b.run_id);next={...next,headers};
      }else if((b.plan_run_mode??'NEW')==='NEW'){
        const selected=await initializationId(b);
        attempt=selected.id;
        const headers=new Headers(next.headers||{});headers.set('x-multiplan-initialization-id',attempt);
        if(selected.reused){b.plan_run_mode='RESUME';b.run_id=attempt;next={...next,body:JSON.stringify(b)};}
        next={...next,headers};
      }
    }
    let response;
    try{response=await prior(input,next);}catch(error){if(attempt){try{noteAttempt(attempt,'UNCONFIRMED',null)}catch{}}throw error;}
    if(attempt){
      let state=response.ok?'RESPONSE_RECEIVED':'ERROR_RESPONSE';
      if(!response.ok){try{const b=await response.clone().json();if(b.code==='PLAN_RUN_ALREADY_INITIALIZED')state='INITIALIZED_PIPELINE_NOT_CONFIRMED';else if(b.code==='PLAN_RUN_INITIALIZATION_UNCONFIRMED')state='UNCONFIRMED';}catch{}}
      try{noteAttempt(attempt,state,response.status)}catch{} // SENT was persisted before dispatch.
    }
    if(url.includes('/api/gemini-plan')&&response.ok)rememberHash(response.headers.get('x-multiplan-canonical-plan-hash'));
    if(/\/api\/history\/[0-9a-f-]{36}(?:$|\?)/i.test(url)&&response.ok){
      response.clone().json().then(d=>rememberHash(d?.canonical_plan_hash)).catch(()=>{});
    }
    return response;
  };
})();
</script>`;

