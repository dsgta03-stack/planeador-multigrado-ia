import {directCatalogVersion,DIRECT_CATALOG_V6} from './direct-catalog-v6.mjs';
import {createDirectRoute,createDirectDocxResolver} from './direct-route.mjs';
import http from "node:http";
import {createInitializationTestRoute,INITIALIZATION_TEST_PATH} from './initialization-test-route.mjs';
import {INITIALIZATION_TEST_UI} from './ui/initialization-test-ui.mjs';
import { CONSOLIDATED_UI_HTML, CONSOLIDATED_UI_VERSION, buildConsolidatedUi } from "./ui/assembled-ui.mjs";
import { createUnifiedPreviewServerRoute, UNIFIED_PREVIEW_SERVER_ROUTE_VERSION } from "../v0125/unified-preview-server-route.mjs";
import { createCanonicalReviewServerRoute, createCanonicalDocxServerRoute } from "../v0125/canonical-plan-server-routes.mjs";
import { createCertifiedServerRoute } from "../v0124/certified-server-route.mjs";
import { createCanonicalHistoryHandlers } from "./history-routes.mjs";
import { createEdgeFunctionProxy } from "./edge-function-proxy.mjs";
import { createR5AttemptInitializationRoute, R5_ATTEMPT_INITIALIZATION_PATH } from "./r5-attempt-initialization-route.mjs";
import { createR5WindowAuthorizationProbe, R5_WINDOW_PROBE_PATH } from "./r5-window-authorization-probe.mjs";
import { createR5InitialAttemptInitializer } from "../../shadow/pipeline-v1/r5-attempt-initialization.mjs";
import { localReviewCodeVersion } from "../../shadow/pipeline-v1/local-review-checkpoint.mjs";
import { reviewCanonicalPlan } from '../v0125/canonical-plan-services.mjs';
import { resolveConsolidatedSupabaseTarget } from './supabase-runtime-target.mjs';
import { STAGE7_LAB_PROJECT_REF, STAGE7_LAB_SUPABASE_URL } from '../v0125/stage7-lab-supabase-target.mjs';

export const CONSOLIDATED_SERVER_VERSION = "SINGLE_APP_SERVER_R1";

function defaultJson(res,status,body,extra={}){
  res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...extra});
  res.end(JSON.stringify(body));
}
function readBody(req,max=2_500_000){
  return new Promise((resolve,reject)=>{
    let raw="";
    req.on("data",c=>{raw+=c;if(raw.length>max){reject(new Error("PAYLOAD_TOO_LARGE"));req.destroy()}});
    req.on("end",()=>resolve(raw));
    req.on("error",reject);
  });
}
function bearer(req){
  const v=String(req.headers.authorization||"");
  return v.startsWith("Bearer ")?v:"";
}
function historyRunId(pathname){
  return pathname.match(/^\/api\/history\/([0-9a-f-]{36})$/i)?.[1]||"";
}

export function createConsolidatedServer({env=process.env,fetchImpl=fetch,r5AttemptInitializer,r5InitializationDependencies,r5Resumer,readRecoverySummary}={}){
  const json=defaultJson;
  // LAB is explicit opt-in. Do not mix a LAB identity with production APIs.
  const labAuth=env.MULTIPLAN_AUTH_LAB_ENABLED==='1';
  const r5RuntimeActive = labAuth &&
    env.MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED==='1' && env.MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED==='1' &&
    env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL==='1';
  const directEnabled=env.MULTIPLAN_DIRECT_LAB_ENABLED==='1';
  const scopedR5 = r5RuntimeActive && env.MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE==='1';
  const persistentLabR5 = r5RuntimeActive && env.MULTIPLAN_R5_PERSISTENT_LAB_MODE==='1' && env.MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE!=='1';
  if(directEnabled&&!persistentLabR5)throw Error('DIRECT_PERSISTENT_LAB_REQUIRED');
  const r5CodeVersion = (scopedR5 || persistentLabR5) ? localReviewCodeVersion() : null;
  const labUrl='https://uttzuegoegquowakyfoh.supabase.co';
  let authConfig;
  if(labAuth){
    if(env.SUPABASE_URL!==labUrl||typeof env.SUPABASE_PUBLISHABLE_KEY!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY))throw Error('R5_LAB_AUTH_CONFIGURATION_INVALID');
    authConfig={url:labUrl,key:env.SUPABASE_PUBLISHABLE_KEY};
  }
  const supabaseTarget=resolveConsolidatedSupabaseTarget({env,fetchImpl});
  const direct=directEnabled?createDirectRoute({env,target:supabaseTarget,bearer,readBody}):null;
  const enabledEnv={
    ...env,
    MULTIPLAN_V0125_UNIFIED_PREVIEW_ENABLED:'1',
    ...(labAuth?{
      MULTIPLAN_STAGE7_R5_LAB_PRODUCER_ENABLED:'1',
      MULTIPLAN_STAGE7_R5_LAB_PROJECT_REF:STAGE7_LAB_PROJECT_REF,
      MULTIPLAN_STAGE7_R5_LAB_SUPABASE_URL:STAGE7_LAB_SUPABASE_URL,
      MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY:supabaseTarget.publishableKey,
    }:{}),
  };
  const baseUiHtml=labAuth||env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL==='1'
    ?buildConsolidatedUi({planRunPreflightExperimental:env.MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL==='1',persistentLabMode:persistentLabR5,directEnabled,authConfig})
    :CONSOLIDATED_UI_HTML;
  const uiHtml=env.MULTIPLAN_INITIALIZATION_TEST_ENABLED==='1'?baseUiHtml.replace('</body>',INITIALIZATION_TEST_UI+'</body>'):baseUiHtml;
  const initializationTest=createInitializationTestRoute({env,readBody,bearer,json,fetchImpl});
  if(r5AttemptInitializer&&r5InitializationDependencies)throw Error('R5_INITIALIZER_CONFIGURATION_CONFLICT');
  const r5Initializer=r5InitializationDependencies
    ?createR5InitialAttemptInitializer({...r5InitializationDependencies,enabled:env.MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED==='1',fetchImpl:r5InitializationDependencies.fetchImpl??fetchImpl})
    :r5AttemptInitializer;
  const r5AttemptInitialization=createR5AttemptInitializationRoute({env,readBody,bearer,json,initializer:r5Initializer});
  const r5WindowProbe=createR5WindowAuthorizationProbe({env,readBody,bearer,json,fetchImpl});

  const canonicalRoute=createUnifiedPreviewServerRoute({
    env:enabledEnv,readBody,bearer,json,fetchImpl,r5AttemptInitializer:r5Initializer,r5Resumer:r5Resumer??r5InitializationDependencies?.r5Resumer
  });

  const legacyJson=(res,status,body,extra={})=>{
    if(status===200&&body?.status==="READY_FOR_TEACHER"&&body?.renderable===true&&body?.plan&&body?.canonical_plan_hash){
      return json(res,200,body.plan,{
        ...extra,
        "x-multiplan-canonical-plan-hash":body.canonical_plan_hash,
        "x-multiplan-generation":"CANONICAL_SINGLE_APP_R1",
        "x-multiplan-snapshot-status":body?.snapshot_persistence?.status||"UNKNOWN",
      });
    }
    return json(res,status,body,extra);
  };
  const legacyGenerationRoute=createUnifiedPreviewServerRoute({
    env:enabledEnv,readBody,bearer,json:legacyJson,fetchImpl,r5AttemptInitializer:r5Initializer,r5Resumer:r5Resumer??r5InitializationDependencies?.r5Resumer
  });

  const canonicalReviewRoute=createCanonicalReviewServerRoute({
    readBody,bearer,json,fetchImpl:supabaseTarget.fetchImpl,
    reviewService:args=>reviewCanonicalPlan({...args,fetchImpl:supabaseTarget.fetchImpl,supabaseUrl:supabaseTarget.url,publishableKey:supabaseTarget.publishableKey})
  });
  const canonicalDocxRoute=createCanonicalDocxServerRoute({readBody,json,resolveExport:direct?createDirectDocxResolver({target:supabaseTarget,bearer}):undefined});
  const certifiedRoute=createCertifiedServerRoute({env:enabledEnv,readBody,bearer,json,fetchImpl});
  const history=createCanonicalHistoryHandlers({env:enabledEnv,fetchImpl,bearer,json,readRecoverySummary:readRecoverySummary??r5InitializationDependencies?.readRecoverySummary});
  const edgeProxy=createEdgeFunctionProxy({readBody,bearer,json,fetchImpl,env});

  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url||"/","http://localhost");
    const pathname=url.pathname;
    if(pathname===INITIALIZATION_TEST_PATH)return labAuth?json(res,404,{code:'LAB_ROUTE_NOT_AVAILABLE'}):initializationTest(req,res);
    if(pathname===R5_WINDOW_PROBE_PATH)return r5WindowProbe(req,res);
    if(pathname===R5_ATTEMPT_INITIALIZATION_PATH)return r5AttemptInitialization(req,res);

    if(req.method==="GET"&&pathname==="/"){
      res.writeHead(200,{
        "content-type":"text/html; charset=utf-8",
        "cache-control":"no-store",
        "x-multiplan-ui":CONSOLIDATED_UI_VERSION,
        "x-multiplan-runtime":CONSOLIDATED_SERVER_VERSION,
      });
      res.end(uiHtml);
      return;
    }

    if(req.method==="GET"&&(pathname==="/health"||pathname==="/consolidation_r1_health")){
      return json(res,200,{
        ok:true,
        version:CONSOLIDATED_SERVER_VERSION,
        ui:CONSOLIDATED_UI_VERSION,
        canonicalRoute:UNIFIED_PREVIEW_SERVER_ROUTE_VERSION,
        processCount:1,
        legacyChildProcesses:0,
        canonicalGeneration:true,
        ...(direct?{directGeneration:'MULTIPLAN_DIRECT_LAB_V1',directCatalog:directCatalogVersion(env)==='v6'?DIRECT_CATALOG_V6:'v5'}:{}),
        ...(r5CodeVersion ? {r5CodeVersion,r5WindowScoped:scopedR5,r5PersistentLabMode:persistentLabR5} : {}),
        canonicalReview:true,
        canonicalDocx:true,
        canonicalHistory:true,
      });
    }

    if(direct&&(pathname==="/api/gemini-plan"||pathname==="/api/v0125/unified-plan"))
      return direct(req,res,pathname==="/api/gemini-plan"?legacyJson:json);
    if(pathname==="/api/gemini-plan") return legacyGenerationRoute(req,res);
    if(pathname==="/api/v0125/unified-plan") return canonicalRoute(req,res);
    if(pathname==="/api/certified-plan") return labAuth?json(res,404,{code:'R5_LAB_USE_UNIFIED_PIPELINE'}):certifiedRoute(req,res);

    if(pathname==="/api/pedagogical-review"||pathname==="/api/v0125/pedagogical-review") {
      return canonicalReviewRoute(req,res);
    }
    if(pathname==="/api/export/docx"||pathname==="/api/v0125/export/docx") {
      return canonicalDocxRoute(req,res);
    }

    if(req.method==="GET"&&pathname==="/api/history") return history.list(req,res);
    const runId=historyRunId(pathname);
    if(req.method==="GET"&&runId) return history.detail(req,res,runId);

    if(await edgeProxy(req,res,pathname)) return;

    return json(res,404,{code:"NOT_FOUND"});
  });
  // Multi-stage R5 generation/resume can legitimately run 5-10 minutes across
  // certified Gemini stages; avoid Node's default 300s requestTimeout aborting
  // a healthy run right before returning the final persisted plan.
  server.requestTimeout=900_000;
  server.headersTimeout=60_000;
  return server;
}

export function listenConsolidatedServer({env=process.env,fetchImpl=fetch,r5AttemptInitializer,r5InitializationDependencies}={}){
  const port=Number(env.PORT||3000);
  const host=env.MULTIPLAN_BIND_HOST||"0.0.0.0";
  if(env.MULTIPLAN_DIRECT_LAB_ENABLED==='1'&&(host!=='127.0.0.1'||port!==62047))throw Error('DIRECT_LAB_BIND_REQUIRED');
  if(!["0.0.0.0","127.0.0.1"].includes(host))throw Error("CONSOLIDATED_BIND_HOST_INVALID");
  const server=createConsolidatedServer({env,fetchImpl,r5AttemptInitializer,r5InitializationDependencies});
  server.listen(port,host,()=>{
    console.log(`Multiplan consolidation R1 on ${host}:${port}; one process; canonical plan path; no legacy child servers`);
  });
  return server;
}
