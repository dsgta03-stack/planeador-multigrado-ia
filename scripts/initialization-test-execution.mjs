// Separate opt-in loopback harness. Does not import the planning server/pipeline.
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {authInjection} from '../lib/consolidation-r1/ui/auth-ui.mjs';
import {INITIALIZATION_TEST_UI} from '../lib/consolidation-r1/ui/initialization-test-ui.mjs';
import {createInitializationTestRoute,INITIALIZATION_TEST_PATH} from '../lib/consolidation-r1/initialization-test-route.mjs';
import {createCanonicalHistoryHandlers} from '../lib/consolidation-r1/history-routes.mjs';
export const AUTHORIZED_INITIALIZATION_ID='b5b69a22-04c7-4c4b-9a1d-1b9d845e1ab7';
export async function verifyInitializationHttps(fetchImpl=fetch){
 const response=await fetchImpl('https://dvcrwzxznuqongutnifn.supabase.co/functions/v1/initialize-plan-run-v1',{method:'GET',signal:AbortSignal.timeout(20000)});
 await response.body?.cancel();
 // Unauthenticated gateway denial is expected; no initialization or Auth session is sent.
 if(response.status!==401)throw Error('HTTPS_PREFLIGHT_UNEXPECTED_STATUS');
 return response.status;
}
export function createInitializationExecutionServer({env=process.env,fetchImpl=fetch}={}){
 const enabled=env.MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED==='1';
 const readOnly=env.MULTIPLAN_PLAN_RUN_RECOVERY_ONLY==='1';
 const json=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body));};
 const readBody=req=>new Promise((resolve,reject)=>{let raw='';req.on('data',chunk=>{raw+=chunk;if(raw.length>2048)reject(Error('INPUT_TOO_LARGE'));});req.on('end',()=>resolve(raw));req.on('error',reject);});
 let busy=false,confirmed=false;
 const history=createCanonicalHistoryHandlers({env,fetchImpl,bearer:req=>String(req.headers.authorization||''),json});
 const proxy=createInitializationTestRoute({env:{MULTIPLAN_INITIALIZATION_TEST_ENABLED:'1',MULTIPLAN_PLAN_RUN_RECOVERY_FIRST:env.MULTIPLAN_PLAN_RUN_RECOVERY_FIRST,SUPABASE_PUBLISHABLE_KEY:env.SUPABASE_PUBLISHABLE_KEY},bearer:req=>String(req.headers.authorization||''),readBody:req=>Promise.resolve(req.testBody),fetchImpl,json:(res,status,body)=>{
  if((status===201||status===200)&&body.run_id===AUTHORIZED_INITIALIZATION_ID)confirmed=true;
  return json(res,status,body);
 }});
 return http.createServer(async(req,res)=>{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method==='GET'&&pathname==='/health')return json(res,200,{ok:true,mode:'ISOLATED_PERSISTENCE_EXECUTION',enabled,read_only:readOnly,pid:process.pid});
  if(!enabled)return json(res,423,{code:'LOCAL_TEST_EXECUTION_DISABLED'});
  const lookup=pathname.match(/^\/api\/history\/([a-f0-9-]{36})$/i);
  if(req.method==='GET'&&lookup&&new URL(req.url,'http://127.0.0.1').searchParams.get('metadata')==='1')return history.detail(req,res,lookup[1]);
  if(req.method==='GET'&&pathname==='/'){
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
   // New origin has separate sessionStorage. Never generate a replacement UUID.
   let controls=INITIALIZATION_TEST_UI.replaceAll('crypto.randomUUID()',JSON.stringify(AUTHORIZED_INITIALIZATION_ID));
   if(readOnly)for(const id of ['mp-init-send','mp-init-discard','mp-init-conflict'])controls=controls.replace('id="'+id+'"','id="'+id+'" disabled');
   return res.end('<!doctype html><html><body><h1>Ejecución aislada, sólo por acción explícita</h1><p>Use únicamente la cuenta autorizada. No se inicia ninguna planeación.</p>'+authInjection()+controls+'</body></html>');
  }
  if(pathname!==INITIALIZATION_TEST_PATH)return json(res,404,{code:'NOT_FOUND'});
  if(readOnly)return json(res,423,{code:'INITIALIZATION_DISABLED_READ_ONLY'});
  if(req.method!=='POST')return json(res,405,{code:'METHOD_NOT_ALLOWED'});
  if(busy)return json(res,409,{code:'TEST_REQUEST_IN_PROGRESS'});
  busy=true;
  try{
   const raw=await readBody(req);let body;try{body=JSON.parse(raw);}catch{return json(res,400,{code:'TEST_INPUT_INVALID'});}
   if(body?.initialization_id!==AUTHORIZED_INITIALIZATION_ID)return json(res,403,{code:'TEST_UUID_NOT_AUTHORIZED'});
   // Never let a conflict probe initialize the alternate synthetic input first.
   if(body.conflict_probe&&!confirmed)return json(res,409,{code:'TEST_INITIAL_SUCCESS_REQUIRED'});
   req.testBody=raw;
   return await proxy(req,res);
  }catch{return json(res,503,{code:'TEST_UPSTREAM_UNCONFIRMED'});}
  finally{busy=false;}
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.env.MULTIPLAN_INITIALIZATION_EXECUTION_ENABLED!=='1')throw Error('LOCAL_TEST_EXECUTION_DISABLED');
 if(!process.env.SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_'))throw Error('TEST_CONFIGURATION_REQUIRED');
 if(process.argv.includes('--verify-https')){
  try{const status=await verifyInitializationHttps();console.log(JSON.stringify({marker:'INITIALIZATION_HTTPS_PRECHECK',method:'GET',http_status:status,credentials_sent:false}));}
  catch{console.error('INITIALIZATION_HTTPS_PRECHECK_FAILED');process.exit(1);}
 }
 const server=createInitializationExecutionServer();
 server.on('error',()=>{console.error('ISOLATED_TEST_LISTEN_FAILED');process.exitCode=1;});
 server.listen(62046,'127.0.0.1',()=>console.log('ISOLATED_PERSISTENCE_EXECUTION http://127.0.0.1:62046; stop with Ctrl+C'));
}
