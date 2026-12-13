import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceRoot = path.join(root, "recovery/curricular-source/edge-functions");
const targetRoot = path.join(root, "supabase/functions");
const replaceGenerated = process.argv.includes("--replace-generated");
const pinnedImport = 'import { createClient } from "npm:@supabase/supabase-js@2.57.4";';
const authImport = 'import { createCurricularLabAuthContext, curricularCorsHeaders } from "../_shared/curricular-lab-auth.mjs";';
const authBlock = `const authContext=await createCurricularLabAuthContext(req,{env:Deno.env,createClient});if(!authContext.ok)return json({code:authContext.code},authContext.status);const db=authContext.client;`;

function replaceOnce(source, before, after, label) {
  const count = source.split(before).length - 1;
  if (count !== 1) throw new Error(`SOURCE_CONTRACT_DRIFT:${label}:${count}`);
  return source.replace(before, after);
}

async function readSource(name) {
  return (await readFile(path.join(sourceRoot, name, "index.ts"), "utf8")).replace(/\r\n/g, "\n");
}

function safeCorsSource(source, functionName) {
  const before = functionName === "recommend-methodology-v1"
    ? 'const CORS={"Access-Control-Allow-Origin":Deno.env.get("ALLOWED_ORIGIN")||"*","Access-Control-Allow-Headers":"authorization,x-client-info,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store"};'
    : 'const cors={"Access-Control-Allow-Origin":Deno.env.get("ALLOWED_ORIGIN")||"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};';
  const variable = functionName === "recommend-methodology-v1" ? "CORS" : "cors";
  const after = `const ${variable}=curricularCorsHeaders(Deno.env);`;
  return replaceOnce(source, before, after, `${functionName}:cors`);
}

async function preparePdaEvaluator() {
  const name = "evaluate-pda-gemini-lab";
  const original = await readSource(name);
  let out = replaceOnce(original, 'import { createClient } from "npm:@supabase/supabase-js@2";', pinnedImport, `${name}:pin`);
  out = replaceOnce(out, 'import "jsr:@supabase/functions-js/edge-runtime.d.ts";', `import "jsr:@supabase/functions-js/edge-runtime.d.ts";\n${authImport}`, `${name}:auth-import`);
  out = replaceOnce(out, 'const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!,SERVICE_KEY=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,GEMINI_KEY=Deno.env.get("Multiplan")!,MODEL="gemini-3.5-flash-lite";', 'const GEMINI_KEY=Deno.env.get("Multiplan")||"",MODEL="gemini-3.5-flash-lite";', `${name}:remove-admin-key`);
  out = replaceOnce(out, 'const db=createClient(SUPABASE_URL,SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});', "", `${name}:remove-service-client`);
  out = safeCorsSource(out, name);
  const beforeAuth = 'const auth=req.headers.get("Authorization")||"",token=auth.startsWith("Bearer ")?auth.slice(7):"";if(!token)return json({code:"AUTH_REQUIRED"},401);const {data:authData,error:authError}=await db.auth.getUser(token);if(authError||!authData.user?.id)return json({code:"AUTHENTICATED_USER_REQUIRED"},401);try{';
  out = replaceOnce(out, beforeAuth, `${authBlock}try{`, `${name}:auth-bound-client`);
  out = replaceOnce(out, 'const grades=Array.isArray(body.grados)?[...new Set(body.grados.map(Number).filter((g:number)=>g>=1&&g<=6))]:[];', 'const grades:number[]=Array.isArray(body.grados)?[...new Set<number>(body.grados.map(Number).filter((g:number)=>g>=1&&g<=6))]:[];', `${name}:typed-grades`);
  out = out.replaceAll('return json({code:"GEMINI_API_ERROR",model:MODEL,details:raw},502);', 'return json({code:"GEMINI_API_ERROR",model:MODEL},502);');
  out = out.replaceAll('return json({code:"GEMINI_BAD_JSON",raw:text.slice(0,1200)},502)', 'return json({code:"GEMINI_BAD_JSON"},502)');
  out = replaceOnce(out, 'return json({code:"GEMINI_LAB_ERROR",message:String(e)},500)', 'return json({code:"GEMINI_LAB_ERROR"},500)', `${name}:sanitize-error`);
  // Do not log user prompts or provider error messages; keep only status metadata.
  out = out.replaceAll('console.error("GEMINI_PROVIDER_ERROR",{model:MODEL,status:attempt.response.status,statusText:attempt.response.statusText,errorCode:attempt.raw?.error?.code??null,errorStatus:attempt.raw?.error?.status??null,errorMessage:String(attempt.raw?.error?.message??"").slice(0,500)})', 'console.error("GEMINI_PROVIDER_ERROR",{model:MODEL,status:attempt.response.status})');
  return out;
}

async function prepareMaterialGenerator() {
  const name = "generate-teaching-material-lab";
  const original = await readSource(name);
  let out = replaceOnce(original, 'import { createClient } from "npm:@supabase/supabase-js@2";', pinnedImport, `${name}:pin`);
  out = replaceOnce(out, 'import "jsr:@supabase/functions-js/edge-runtime.d.ts";', `import "jsr:@supabase/functions-js/edge-runtime.d.ts";\n${authImport}`, `${name}:auth-import`);
  out = replaceOnce(out, 'const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!,SERVICE_KEY=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,GEMINI_KEY=Deno.env.get("Multiplan")!,MODEL="gemini-3.5-flash-lite";', 'const GEMINI_KEY=Deno.env.get("Multiplan")||"",MODEL="gemini-3.5-flash-lite";', `${name}:remove-admin-key`);
  out = replaceOnce(out, 'const db=createClient(SUPABASE_URL,SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});', "", `${name}:remove-service-client`);
  out = safeCorsSource(out, name);
  const beforeAuth = 'const auth=req.headers.get("Authorization")||"",token=auth.startsWith("Bearer ")?auth.slice(7):"";if(!token)return json({code:"AUTH_REQUIRED"},401);const {data:authData,error:authError}=await db.auth.getUser(token);if(authError||!authData.user?.id)return json({code:"AUTHENTICATED_USER_REQUIRED"},401);try{';
  out = replaceOnce(out, beforeAuth, `${authBlock}try{`, `${name}:auth-bound-client`);
  out = replaceOnce(out, 'const ids=Array.isArray(body.pda_ids)?[...new Set(body.pda_ids.map((x:any)=>String(x).trim()).filter(Boolean))].slice(0,16):[];const grades=Array.isArray(body.grades)?[...new Set(body.grades.map(Number).filter((g:number)=>g>=1&&g<=6))]:[];', 'const ids=Array.isArray(body.pda_ids)?[...new Set(body.pda_ids.map((x:any)=>String(x).trim()).filter(Boolean))].slice(0,16):[];const grades:number[]=Array.isArray(body.grades)?[...new Set<number>(body.grades.map(Number).filter((g:number)=>g>=1&&g<=6))]:[];', `${name}:typed-grades`);
  out = out.replaceAll('return json({code:"GEMINI_API_ERROR",details:raw},502);', 'return json({code:"GEMINI_API_ERROR"},502);');
  out = out.replaceAll('return json({code:"BAD_JSON",raw:text.slice(0,1800)},502)', 'return json({code:"BAD_JSON"},502)');
  out = replaceOnce(out, 'return json({code:"MATERIAL_GENERATOR_ERROR",message:String(e)},500)', 'return json({code:"MATERIAL_GENERATOR_ERROR"},500)', `${name}:sanitize-error`);
  return out;
}

async function prepareMethodology() {
  const name = "recommend-methodology-v1";
  const original = await readSource(name);
  let out = replaceOnce(original, 'import "jsr:@supabase/functions-js/edge-runtime.d.ts";', `import "jsr:@supabase/functions-js/edge-runtime.d.ts";\nimport { createClient } from "npm:@supabase/supabase-js@2.57.4";\n${authImport}`, `${name}:imports`);
  out = replaceOnce(out, 'const GEMINI=Deno.env.get("Multiplan")||"";', 'const GEMINI=Deno.env.get("Multiplan")||"";', `${name}:gemini-key`);
  out = safeCorsSource(out, name);
  const servePrefix = 'Deno.serve(async req=>{\n if(req.method==="OPTIONS")return new Response("ok",{headers:CORS}); if(req.method!=="POST")return json({code:"METHOD_NOT_ALLOWED"},405);\n try{';
  const replacement = `Deno.serve(async req=>{\n if(req.method==="OPTIONS")return new Response("ok",{headers:CORS}); if(req.method!=="POST")return json({code:"METHOD_NOT_ALLOWED"},405);\n const authContext=await createCurricularLabAuthContext(req,{env:Deno.env,createClient});if(!authContext.ok)return json({code:authContext.code},authContext.status);\n try{`;
  out = replaceOnce(out, servePrefix, replacement, `${name}:auth`);
  out = replaceOnce(out, 'return json({code:"METHODOLOGY_RECOMMENDER_ERROR",message:String(e)},500)', 'return json({code:"METHODOLOGY_RECOMMENDER_ERROR"},500)', `${name}:sanitize-error`);
  return out;
}

const candidates = new Map([
  ["evaluate-pda-gemini-lab", await preparePdaEvaluator()],
  ["generate-teaching-material-lab", await prepareMaterialGenerator()],
  ["recommend-methodology-v1", await prepareMethodology()],
]);

for (const [name, content] of candidates) {
  const dir = path.join(targetRoot, name);
  await mkdir(dir, { recursive: false }).catch((error) => {
    if (error.code !== "EEXIST") throw error;
  });
  const entry = path.join(dir, "index.ts");
  try {
    const existing = await readFile(entry, "utf8");
    if (existing !== content) {
      if (!replaceGenerated || !existing.includes("createCurricularLabAuthContext")) throw new Error(`TARGET_EXISTS_WITH_DIFFERENT_CONTENT:${name}`);
      await writeFile(entry, content, { encoding: "utf8", flag: "w" });
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await writeFile(entry, content, { encoding: "utf8", flag: "wx" });
  }
  const config = JSON.stringify({ compilerOptions: { strict: true }, nodeModulesDir: "none", lock: "./deno.lock" }, null, 2) + "\n";
  for (const [file, data] of [["deno.json", config]]) {
    const target = path.join(dir, file);
    try {
      const current = await readFile(target, "utf8");
      if (current !== data) {
        if (!replaceGenerated) throw new Error(`TARGET_EXISTS_WITH_DIFFERENT_CONTENT:${name}/${file}`);
        await writeFile(target, data, { encoding: "utf8", flag: "w" });
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await writeFile(target, data, { encoding: "utf8", flag: "wx" });
    }
  }
  await copyFile(path.join(root, "supabase/functions/initialize-plan-run-v1/deno.lock"), path.join(dir, "deno.lock"));
}

console.log(`Prepared ${candidates.size} LAB-only Edge candidates from recovered references.`);
