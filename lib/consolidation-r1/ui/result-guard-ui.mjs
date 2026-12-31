export const RESULT_GUARD = String.raw`
<style id="mp-result-guard-style">
#mpPlanToast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99997;background:#0b2d4f;color:#fff;padding:11px 15px;border-radius:12px;box-shadow:0 12px 34px rgba(0,0,0,.22);font:700 13px Inter,system-ui,sans-serif;display:none;max-width:min(620px,calc(100vw - 28px));text-align:center}
#mpViewPlan{position:fixed;left:12px;bottom:52px;z-index:99996;border:0;border-radius:12px;padding:11px 15px;background:#1674e8;color:#fff;font:800 13px Inter,system-ui,sans-serif;box-shadow:0 10px 24px rgba(22,116,232,.26);cursor:pointer;display:none}
@media(max-width:760px){#mpViewPlan{bottom:16px}}
#mpPlanProgress{height:4px;background:#dcecff;border-radius:999px;overflow:hidden;margin:8px 0 0;display:none}#mpPlanProgress>span{display:block;height:100%;width:35%;background:#1674e8;border-radius:999px;animation:mpSlide 1.1s ease-in-out infinite alternate}@keyframes mpSlide{from{transform:translateX(-25%)}to{transform:translateX(215%)}}
</style>
<script id="mp-result-guard-script">
(()=>{
  const boot=()=>{
    const plan=document.getElementById('plan');
    if(!plan)return;
    const toast=document.createElement('div');toast.id='mpPlanToast';document.body.appendChild(toast);
    const view=document.createElement('button');view.id='mpViewPlan';view.type='button';view.textContent='Ver planeación';document.body.appendChild(view);
    const progress=document.createElement('div');progress.id='mpPlanProgress';progress.innerHTML='<span></span>';
    const heading=plan.querySelector('h2');if(heading)heading.insertAdjacentElement('afterend',progress);else plan.prepend(progress);

    const toastMsg=(msg,ms=0)=>{toast.textContent=msg;toast.style.display='block';if(ms)setTimeout(()=>{if(toast.textContent===msg)toast.style.display='none'},ms)};
    const syncViewButton=()=>{
      const historyView=document.getElementById('mpHistoryView');
      const legacyMain=document.getElementById('mpLegacyMain');
      const historyOpen=!!(historyView&&getComputedStyle(historyView).display!=='none');
      const mainHidden=!!(legacyMain&&getComputedStyle(legacyMain).display==='none');
      const planVisible=!plan.classList.contains('hidden')&&getComputedStyle(plan).display!=='none';
      const rect=plan.getBoundingClientRect();
      const inView=rect.top<window.innerHeight-100&&rect.bottom>100;
      view.style.display=(planVisible&&!historyOpen&&!mainHidden&&!inView)?'block':'none';
    };
    const reveal=(scroll=false)=>{
      plan.classList.remove('hidden');
      plan.style.display='block';
      syncViewButton();
      if(scroll)setTimeout(()=>{plan.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(syncViewButton,250)},80);
    };
    view.onclick=()=>{reveal(true)};

    const bindButton=id=>{
      const b=document.getElementById(id);if(!b)return;
      b.addEventListener('click',()=>{
        reveal(true);
        progress.style.display='block';
        toastMsg('Construyendo la planeación… puedes permanecer en esta sección mientras termina.');
      });
    };
    bindButton('continue');bindButton('rebuild');

    const nativeFetch=window.fetch.bind(window);
    window.fetch=async function(input,init){
      const url=typeof input==='string'?input:(input?.url||'');
      const isPlan=url.includes('/api/gemini-plan');
      if(isPlan){reveal(false);progress.style.display='block';toastMsg('Generando con V6.5 Beta.10…');}
      try{
        const response=await nativeFetch(input,init);
        if(isPlan){
          progress.style.display='none';
          reveal(false);
          if(response.ok){toastMsg('Planeación generada y guardada.',7000);setTimeout(()=>{plan.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(syncViewButton,250)},120);}
          else{
            let paused=false,directMessage='';
            try{const body=await response.clone().json();paused=body?.code==='R5_ACCEPTANCE_CHECKPOINT_PAUSED';if(/^DIRECT_/.test(body?.code))directMessage=body.message;}catch{}
            toastMsg(directMessage||(paused?'Pausa controlada R5 confirmada. Abre “Mis planeaciones” y pulsa “Reanudar” para continuar.':'La generación terminó con un error del servidor. La versión base permanece visible.'),8000);
          }
        }
        return response;
      }catch(error){
        if(isPlan){progress.style.display='none';reveal(false);toastMsg('No se pudo completar la generación. La versión base permanece visible.',7000);}
        throw error;
      }
    };

    const observed=new WeakSet();
    const observer=new MutationObserver(()=>{syncViewButton();attach();});
    const attach=()=>{
      for(const el of [plan,document.getElementById('mpHistoryView'),document.getElementById('mpLegacyMain')]){
        if(el&&!observed.has(el)){observed.add(el);observer.observe(el,{attributes:true,attributeFilter:['class','style'],subtree:false});}
      }
    };
    attach();
    observer.observe(document.body,{childList:true,subtree:true});
    window.addEventListener('scroll',syncViewButton,{passive:true});
    window.addEventListener('resize',syncViewButton,{passive:true});
    syncViewButton();
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
</script>`;
