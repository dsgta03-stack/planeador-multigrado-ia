// Prepared locally; not deployed. No AI calls. Privileged key stays in Edge env.
import "jsr:@supabase/functions-js@2.119.1/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {initializePlanRun,initializationTestWindow,planRunInitializationEnabled} from './contract.mjs';
import {allowedLabR5Owners,persistentLabR5Mode} from '../_shared/r5-window-scope.mjs';
Deno.serve(async req=>{
 const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
 if(req.method!=='POST')return json(405,{code:'METHOD_NOT_ALLOWED'});
 // Both independent Edge-only gates are required. UI flags, headers and bodies
 // cannot enable them; absence of the LAB release secret keeps deployment closed.
 if(!planRunInitializationEnabled(Deno.env))return json(404,{code:'PLAN_RUN_PREFLIGHT_DISABLED'});
 const persistent=persistentLabR5Mode(Deno.env);
 const admission=persistent?null:{owner:Deno.env.get('MULTIPLAN_PLAN_RUN_TEST_USER_ID')||'',runId:Deno.env.get('MULTIPLAN_PLAN_RUN_TEST_RUN_ID')||'',starts:Deno.env.get('MULTIPLAN_PLAN_RUN_TEST_STARTS_AT')||'',expires:Deno.env.get('MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT')||''};
 if(admission&&!initializationTestWindow(admission))return json(404,{code:'PLAN_RUN_PREFLIGHT_DISABLED'});
 try{
  const raw=await req.text();if(raw.length>500000)return json(413,{code:'PLAN_RUN_INPUT_TOO_LARGE'});
  let body;try{body=JSON.parse(raw);}catch{return json(400,{code:'PLAN_RUN_INITIALIZATION_INVALID'});}
  if(admission&&(typeof body?.initialization_id!=='string'||body.initialization_id.toLowerCase()!==admission.runId.toLowerCase()))return json(403,{code:'PLAN_RUN_TEST_ACCESS_DENIED'});
  const allowedOwners=persistent?allowedLabR5Owners(Deno.env):null;
  const url=Deno.env.get('SUPABASE_URL')||'';
  const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
  if(!url||!service)return json(503,{code:'PLAN_RUN_CONFIGURATION_REQUIRED'});
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const result=await initializePlanRun({db,authorization:req.headers.get('authorization')||'',body,admission,allowedOwners});
  return json(result.http_status,result.body);
 }catch{return json(503,{code:'PLAN_RUN_INITIALIZATION_UNCONFIRMED'});}
});
