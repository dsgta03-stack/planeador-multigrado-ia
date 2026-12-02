import {signR5IdentityAssertion} from '../supabase/functions/_shared/r5-identity-assertion.mjs';
function assert(value:unknown,message:string){if(!value)throw new Error(message);}

Deno.test('R5 Edge signer produces WebCrypto HMAC with attempt/run/owner and fixed audience',async()=>{
 const bytes=crypto.getRandomValues(new Uint8Array(32));let binary='';for(const x of bytes)binary+=String.fromCharCode(x);
 const key=btoa(binary).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
 const env={get:(n:string)=>n==='MULTIPLAN_STAGE7_R5_ASSERTION_KID'?'deno-local-v1':n==='MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64'?key:undefined};
 const token=await signR5IdentityAssertion({env,subject:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',runId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',attemptId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',transactionId:'99112233',scopes:['read_bundle'],nowSeconds:1800000000});
 const [p,s]=token.split('.');
 const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-p.length%4)%4)),c=>c.charCodeAt(0))));
 const raw=Uint8Array.from(atob(p.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-p.length%4)%4)),c=>c.charCodeAt(0));
 const sig=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
 const hkey=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['verify']);
 assert(await crypto.subtle.verify('HMAC',hkey,sig,raw),'signature must verify');
 assert(claims.aud==='multiplan-stage7-r5-postgres','audience mismatch');assert(claims.attempt_id==='cccccccc-cccc-4ccc-8ccc-cccccccccccc','attempt mismatch');assert(claims.txid==='99112233','transaction binding mismatch');assert(claims.scope[0]==='read_bundle','scope binding mismatch');assert(claims.exp-claims.iat===45,'expiry must be short');
});

Deno.test('R5 Edge signer fails closed without server key',async()=>{
 let rejected=false;try{await signR5IdentityAssertion({env:{get:()=>undefined},subject:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',runId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',attemptId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',transactionId:'99112233',scopes:['read_bundle']});}catch(e){rejected=e instanceof Error&&e.message==='R5_ASSERTION_KEY_ID_REQUIRED';}assert(rejected,'missing key must fail closed');
});
