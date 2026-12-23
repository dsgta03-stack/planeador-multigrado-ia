// Auth UI extracted from v0.8.5. No gateway, child process, or legacy server is imported.
const SUPABASE_URL = "https://dvcrwzxznuqongutnifn.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_a2rcBHsCpg2Nr1KE1I_o1A_j2lXRDoA";

export function authFailureDisposition(error) {
  const status = Number(error?.status || 0);
  const code = String(error?.code || "").toLowerCase();
  if ((status === 401 || status === 403) && error?.tokenExpired) return "refresh";
  if (status === 401 || status === 403) return "clear";
  if (status === 400 && /invalid_grant|invalid_refresh_token|refresh_token_not_found|session_not_found/.test(code)) return "clear";
  return "preserve";
}

export function authInjection({ url = SUPABASE_URL, key = SUPABASE_PUBLISHABLE_KEY } = {}) {
  const config = JSON.stringify({ url, key }).replace(/</g, '\\u003c');
  const authHtml = `<style>
    #mpAuthOverlay{position:fixed;inset:0;background:rgba(20,28,23,.72);backdrop-filter:blur(5px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:18px}
    #mpAuthCard{width:min(440px,100%);background:#fff;border-radius:18px;padding:24px;box-shadow:0 20px 65px rgba(0,0,0,.24);font-family:Arial,sans-serif;color:#172019}
    #mpAuthCard h2{margin:0 0 7px;font-size:26px} #mpAuthCard p{color:#667169;line-height:1.45}
    #mpAuthCard label{display:block;font-size:13px;font-weight:700;margin:12px 0 5px}
    #mpAuthCard input{width:100%;box-sizing:border-box;border:1px solid #cfd8cf;border-radius:10px;padding:11px;font:inherit}
    #mpAuthActions{display:flex;gap:8px;flex-wrap:wrap;margin-top:15px}
    #mpAuthActions button,#mpUserBadge button{border:0;border-radius:10px;padding:10px 13px;font-weight:700;cursor:pointer}
    #mpLogin{background:#1d6a45;color:#fff} #mpSignup{background:#edf7f1;color:#154e34;border:1px solid #b9d3c2!important}
    #mpAuthMessage{margin-top:11px;font-size:13px;line-height:1.4}.mpAuthError{color:#9b2525}.mpAuthOk{color:#28613f}
    #mpUserBadge{position:fixed;right:14px;bottom:14px;z-index:99998;background:#fff;border:1px solid #d8e0d8;border-radius:14px;padding:9px 11px;box-shadow:0 6px 20px rgba(0,0,0,.12);font:12px Arial,sans-serif;display:none;align-items:center;gap:8px;max-width:min(430px,calc(100vw - 28px))}
    #mpUserEmail{overflow:hidden;text-overflow:ellipsis;white-space:nowrap} #mpLogout{background:#f1f3f1;color:#39443d;padding:7px 9px!important}
  </style>
  <div id="mpAuthOverlay"><div id="mpAuthCard">
    <h2>Entrar a Multiplan</h2>
    <p>Tu sesión protege las generaciones con IA y permite asociar cada planeación a tu cuenta.</p>
    <label>Correo electrónico</label><input id="mpEmail" type="email" autocomplete="email" placeholder="tu@correo.com">
    <label>Contraseña</label><input id="mpPassword" type="password" autocomplete="current-password" minlength="6" placeholder="Mínimo 6 caracteres">
    <div id="mpAuthActions"><button id="mpLogin">Iniciar sesión</button><button id="mpSignup">Crear cuenta</button></div>
    <div id="mpAuthMessage"></div>
  </div></div>
  <div id="mpUserBadge"><span id="mpUserEmail"></span><button id="mpLogout">Salir</button></div>`;
  const authHtmlJson = JSON.stringify(authHtml);
  return String.raw`
<script>
(() => {
  const AUTH = ${config};
  const AUTH_HTML = ${authHtmlJson};
  const STORAGE_KEY = 'multiplan.auth.v1';
  const nativeFetch = window.fetch.bind(window);
  let session = null;
  let refreshPromise = null;
  let validationPromise = null;
  let validatedAccessToken = null;
  let validatedAt = 0;
  const VALIDATION_CACHE_MS = 15000;

  function parseJwtExp(token){
    try{
      const part=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      const data=JSON.parse(decodeURIComponent(Array.from(atob(part)).map(c=>'%'+c.charCodeAt(0).toString(16).padStart(2,'0')).join('')));
      return Number(data.exp||0);
    }catch{return 0;}
  }
  function saveSession(next){
    const previousToken=session?.access_token;
    session=next&&next.access_token?{access_token:next.access_token,refresh_token:next.refresh_token||session?.refresh_token||'',expires_at:Number(next.expires_at||parseJwtExp(next.access_token)||0),user:next.user||session?.user||null}:null;
    if(!session||session.access_token!==previousToken){validatedAccessToken=null;validatedAt=0;}
    if(session)localStorage.setItem(STORAGE_KEY,JSON.stringify(session)); else localStorage.removeItem(STORAGE_KEY);
    renderAuthState();
  }
  async function authApi(path,{method='GET',body,token}={}){
    const headers={'apikey':AUTH.key};
    if(body!==undefined)headers['content-type']='application/json';
    if(token)headers['authorization']='Bearer '+token;
    const r=await nativeFetch(AUTH.url+'/auth/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    let data={}; try{data=await r.json();}catch{}
    if(!r.ok){const message=data.msg||data.message||data.error_description||data.error||('AUTH_'+r.status);const err=new Error(message);err.status=r.status;err.code=String(data.code||data.error||'');err.tokenExpired=(r.status===401||r.status===403)&&(data.code==='jwt_expired'||/^(JWT expired|JWT has expired|invalid JWT: token is expired)$/i.test(String(message)));throw err;}
    return data;
  }
  async function refreshSession(){
    if(refreshPromise)return refreshPromise;
    if(!session?.refresh_token){saveSession(null);return null;}
    const refreshToken=session.refresh_token;
    refreshPromise=(async()=>{try{const data=await authApi('/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:refreshToken}});saveSession(data);return session;}catch(e){if(authFailureDisposition(e)==='clear')saveSession(null);else setAuthMessage('No fue posible renovar la sesiÃ³n por un problema temporal. Conservamos la sesiÃ³n; vuelve a intentarlo.',true);return null;}finally{refreshPromise=null;}})();
    return refreshPromise;
  }
  async function ensureSession({validate=false,minTtlSec=90}={}){
    if(!session)return null;
    let refreshed=false;
    if(refreshPromise){await refreshPromise;refreshed=true;}
    if(!session)return null;
    const exp=session.expires_at||parseJwtExp(session.access_token);
    if(!refreshed&&exp&&exp<=Math.floor(Date.now()/1000)+minTtlSec){await refreshSession();refreshed=true;}
    return validate?validateSession({allowRefresh:!refreshed}):session;
  }
  async function validateSession({allowRefresh=true}={}){
    if(!session?.access_token)return null;
    if(validationPromise)return validationPromise;
    if(validatedAccessToken===session.access_token&&Date.now()-validatedAt<VALIDATION_CACHE_MS)return session;
    validationPromise=(async()=>{
      const token=session.access_token;
      const acceptUser=(user,expectedToken)=>{if(!session||session.access_token!==expectedToken)return null;if(!user?.id){saveSession(null);return null;}session.user=user;validatedAccessToken=expectedToken;validatedAt=Date.now();saveSession(session);return session;};
      try{const user=await authApi('/user',{token});return acceptUser(user,token);}
      catch(e){
        const disposition=authFailureDisposition(e);
        if(disposition==='clear'){if(session?.access_token===token)saveSession(null);setAuthMessage('La sesiÃ³n fue rechazada. Inicia sesiÃ³n nuevamente.',true);return null;}
        if(disposition!=='refresh')return null;
        // A concurrent renewal may already have replaced this token. Never renew it twice.
        if(session?.access_token===token){if(!allowRefresh||!await refreshSession())return null;}
        if(!session?.access_token)return null;
        const current=session.access_token;
        try{const user=await authApi('/user',{token:current});return acceptUser(user,current);}catch(nextError){if(authFailureDisposition(nextError)==='clear')saveSession(null);return null;}
      }
    })().finally(()=>{validationPromise=null;});
    return validationPromise;
  }
  function consumeAuthHash(){
    const p=new URLSearchParams(location.hash.replace(/^#/,''));
    const access=p.get('access_token');
    if(access){saveSession({access_token:access,refresh_token:p.get('refresh_token')||'',expires_at:Math.floor(Date.now()/1000)+Number(p.get('expires_in')||3600),user:null});history.replaceState(null,'',location.pathname+location.search);return true;}
    const err=p.get('error_description');if(err){history.replaceState(null,'',location.pathname+location.search);setAuthMessage(err,true);}return false;
  }
  function injectAuthUI(){
    if(document.getElementById('multiplanAuthRoot'))return;
    const root=document.createElement('div');root.id='multiplanAuthRoot';root.innerHTML=AUTH_HTML;document.body.appendChild(root);
    document.getElementById('mpLogin').onclick=login;document.getElementById('mpSignup').onclick=signup;document.getElementById('mpLogout').onclick=logout;
    document.getElementById('mpPassword').addEventListener('keydown',e=>{if(e.key==='Enter')login();});
  }
  function setAuthMessage(message,isError=false){const el=document.getElementById('mpAuthMessage');if(!el)return;el.className=isError?'mpAuthError':'mpAuthOk';el.textContent=message||'';}
  function renderAuthState(){
    const overlay=document.getElementById('mpAuthOverlay'),badge=document.getElementById('mpUserBadge'),email=document.getElementById('mpUserEmail');
    if(!overlay||!badge)return;
    if(session?.access_token){overlay.style.display='none';badge.style.display='flex';email.textContent=session.user?.email||'Sesión activa';}
    else{overlay.style.display='flex';badge.style.display='none';}
  }
  async function login(){
    const email=document.getElementById('mpEmail').value.trim(),password=document.getElementById('mpPassword').value;
    if(!email||password.length<6){setAuthMessage('Escribe un correo válido y una contraseña de al menos 6 caracteres.',true);return;}
    setAuthMessage('Iniciando sesión…');
    try{const data=await authApi('/token?grant_type=password',{method:'POST',body:{email,password}});saveSession(data);const valid=await validateSession();if(!valid){setAuthMessage(session?'No se pudo validar la sesiÃ³n por un problema temporal. Conservamos la sesiÃ³n.':'La sesiÃ³n fue rechazada. Inicia sesiÃ³n nuevamente.',true);return;}setAuthMessage('');}catch(e){setAuthMessage(String(e.message||e),true);}
  }
  async function signup(){
    const email=document.getElementById('mpEmail').value.trim(),password=document.getElementById('mpPassword').value;
    if(!email||password.length<6){setAuthMessage('Escribe un correo válido y una contraseña de al menos 6 caracteres.',true);return;}
    setAuthMessage('Creando cuenta…');
    try{const redirect=encodeURIComponent(location.origin+'/');const data=await authApi('/signup?redirect_to='+redirect,{method:'POST',body:{email,password}});if(data.access_token){saveSession(data);const valid=await validateSession();if(!valid){setAuthMessage(session?'No pudimos validar la sesión por un problema temporal. Conservamos la sesión.':'La sesión fue rechazada. Inicia sesión nuevamente.',true);return;}setAuthMessage('');}else setAuthMessage('Cuenta creada. Revisa tu correo para confirmar el acceso y después vuelve a Multiplan.');}catch(e){setAuthMessage(String(e.message||e),true);}
  }
  async function logout(){try{if(session?.access_token)await authApi('/logout',{method:'POST',token:session.access_token});}catch{}saveSession(null);setAuthMessage('Sesión cerrada.');}

  window.fetch=async function(input,init={}){
    const url=typeof input==='string'?input:(input?.url||'');
    if(url.startsWith('/api/')){
      const longOp=/^\/api\/(?:gemini-plan|v0125\/unified-plan)(?:$|\?)/.test(url);
      const valid=longOp?await ensureSession({validate:true,minTtlSec:900}):await ensureSession({validate:true});
      if(!valid?.access_token){renderAuthState();throw new Error('Inicia sesión para continuar.');}
      const headers=new Headers(init.headers||{});headers.set('authorization','Bearer '+session.access_token);
      let response=await nativeFetch(input,{...init,headers});
      const method=String(init.method||'GET').toUpperCase();
      if(response.status===401&&method==='GET'&&session?.refresh_token){
        const renewed=await refreshSession();
        if(renewed?.access_token){
          const retryHeaders=new Headers(init.headers||{});retryHeaders.set('authorization','Bearer '+renewed.access_token);
          response=await nativeFetch(input,{...init,headers:retryHeaders});
        }
      }
      if((response.status===401||response.status===403)&&response.headers?.get('x-multiplan-error-stage')==='auth'){saveSession(null);setAuthMessage('La sesiÃ³n fue rechazada. Inicia sesiÃ³n nuevamente.',true);}
      return response;
    }
    return nativeFetch(input,init);
  };
  window.MultiplanAuth={getSession:()=>session,refresh:refreshSession,logout};
  injectAuthUI();
  try{session=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');}catch{session=null;}
  consumeAuthHash();renderAuthState();if(session)validateSession();
})();
</script>`;
}
