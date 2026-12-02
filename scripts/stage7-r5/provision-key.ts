// LAB-only key-state check and installer. Key material is read from a short-lived,
// ACL-protected env file and sent only as a bound SQL parameter.
import postgres from 'npm:postgres@3.4.3';

const PROJECT='uttzuegoegquowakyfoh';
const mode=Deno.args[0]??'';
if(!['--check-empty','--check-key','--provision'].includes(mode))throw Error('R5_PROVISION_MODE_REQUIRED');
const path=Deno.args[1];
if(mode!=='--check-empty'&&!path)throw Error('R5_PROVISION_SECRET_FILE_REQUIRED');
const expectedHost=Deno.env.get('STAGE7_R5_EXPECTED_POOLER_HOST')??'';
const databaseUrl=Deno.env.get('STAGE7_R5_PROVISION_DB_URL')??'';
let url:URL;
try{url=new URL(databaseUrl);}catch{throw Error('R5_PROVISION_DATABASE_URL_INVALID');}
if(url.protocol!=='postgres:'||!url.password||!expectedHost||url.hostname!==expectedHost||!url.hostname.endsWith('.pooler.supabase.com')||decodeURIComponent(url.username)!==`postgres.${PROJECT}`||url.pathname!=='/postgres'||url.searchParams.has('sslmode')&&url.searchParams.get('sslmode')==='disable')throw Error('R5_PROVISION_LAB_TARGET_REQUIRED');

let kid='',raw=new Uint8Array();
if(mode!=='--check-empty'){
 const file=await Deno.readTextFile(path);
 const values=new Map<string,string>();
 for(const line of file.split(/\r?\n/).filter(Boolean)){
  const match=/^(MULTIPLAN_STAGE7_R5_ASSERTION_KID|MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64|MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64)=([A-Za-z0-9._-]+)$/.exec(line);
  if(!match||values.has(match[1]))throw Error('R5_PROVISION_SECRET_FILE_INVALID');
  values.set(match[1],match[2]);
 }
 kid=values.get('MULTIPLAN_STAGE7_R5_ASSERTION_KID')??'';
 const secret=values.get('MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64')??'';
 const coordinator=values.get('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64')??'';
 if(!/^[A-Za-z0-9._-]{1,64}$/.test(kid)||! /^[A-Za-z0-9_-]{43}$/.test(secret)||! /^[A-Za-z0-9_-]{43}$/.test(coordinator)||values.size!==3)throw Error('R5_PROVISION_SECRET_FILE_INVALID');
 raw=Uint8Array.from(atob(secret.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
 if(raw.length!==32)throw Error('R5_PROVISION_SECRET_FILE_INVALID');
}

const db=postgres(databaseUrl,{max:1,prepare:false,connect_timeout:8,idle_timeout:3,max_lifetime:20,ssl:{ca:Deno.readTextFileSync(Deno.env.get('STAGE7_R5_CA_FILE')??''),rejectUnauthorized:true}});
try{
 if(mode==='--check-empty'){
  const rows=await db`select key_id from multiplan_recovery_isolated.r5_identity_assertion_keys`;
  if(rows.length!==0)throw Error('R5_DATABASE_KEY_STATE_AMBIGUOUS');
  console.log('R5_DATABASE_KEY_STATE=EMPTY');
 } else {
  const secretHex=Array.from(raw,b=>b.toString(16).padStart(2,'0')).join('');
  const existing=await db`select key_id,active from multiplan_recovery_isolated.r5_identity_assertion_keys`;
  if(mode==='--check-key'){
   if(existing.length===0){console.log('R5_DATABASE_KEY_STATE=EMPTY');}
   else {
    const matching=await db`select key_id from multiplan_recovery_isolated.r5_identity_assertion_keys where key_id=${kid} and active and hmac_secret=decode(${secretHex},'hex')`;
    if(existing.length!==1||matching.length!==1||existing[0].key_id!==kid||existing[0].active!==true)throw Error('R5_DATABASE_KEY_STATE_MISMATCH');
    console.log('R5_DATABASE_KEY_STATE=MATCH');
   }
  } else {
   const rows=await db`select multiplan_recovery_isolated.provision_r5_identity_assertion_key(${kid},decode(${secretHex},'hex')) as result`;
   if(!['PROVISIONED','ALREADY_PROVISIONED'].includes(rows[0]?.result))throw Error('R5_PROVISION_DATABASE_RESULT_INVALID');
   console.log(`R5_ASSERTION_KEY_DATABASE=${rows[0].result}`);
  }
 }
}catch{throw Error('R5_PROVISION_DATABASE_FAILED');}
finally{await db.end({timeout:3});}
