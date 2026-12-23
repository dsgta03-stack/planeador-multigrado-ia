// Real Deno entrypoint and pinned Supabase SDK, HTTP entirely simulated.
// Only loopback network is permitted for the direct HTTP rejection test.
// No allow-env; all Auth/DB calls and credentials are simulated.
Deno.test('actual Edge entrypoint and SDK initialize offline without permissions',async t=>{
 const originalGet=Deno.env.get,originalServe=Deno.serve,originalFetch=globalThis.fetch;
 const user='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',id='30000000-0000-4000-8000-000000000001';
 const state={release:true,persistent:false,allowed:undefined as string|undefined,enabled:true,windowValid:true,testRun:id as string|undefined,zone:true,flagValue:'1' as string|undefined,invalid:false,owner:user,writeFail:false,reads:0,inserts:0,authCalls:0,credentialReads:0,rows:new Map<string,any>()};
 let handler:((req:Request)=>Promise<Response>)|undefined;
 const assert=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
 try{
  Deno.env.get=(key:string)=>{
   if(key==='MULTIPLAN_R5_LAB_INITIALIZER_RELEASE')return state.release?'1':undefined;
   if(key==='MULTIPLAN_R5_PERSISTENT_LAB_MODE')return state.persistent?'1':undefined;
   if(key==='MULTIPLAN_R5_LAB_ALLOWED_USERS')return state.allowed;
   if(key==='SUPABASE_URL'&&state.persistent)return 'https://uttzuegoegquowakyfoh.supabase.co';
   if(key==='MULTIPLAN_PLAN_RUN_TEST_USER_ID')return user;
   if(key==='MULTIPLAN_PLAN_RUN_TEST_RUN_ID')return state.testRun;
   if(key==='MULTIPLAN_PLAN_RUN_TEST_STARTS_AT')return new Date(Date.now()-1000).toISOString().replace(/Z$/,state.zone?'Z':'');
   if(key==='MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT')return (state.windowValid?new Date(Date.now()+60000):new Date(Date.now()-500)).toISOString().replace(/Z$/,state.zone?'Z':'');
   if(key==='MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED')return state.enabled?state.flagValue:undefined;
   if(key==='MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL')return '1'; // UI enabled cannot override server OFF.
   if(key==='SUPABASE_URL'||key==='SUPABASE_SERVICE_ROLE_KEY'){
    state.credentialReads++;assert(state.enabled&&state.flagValue==='1','credentials accessed while disabled');
    return key==='SUPABASE_URL'?'https://offline.invalid':'synthetic-service-key';
   }
   return undefined;
  };
  Object.defineProperty(Deno,'serve',{value:(fn:(req:Request)=>Promise<Response>)=>{handler=fn;},configurable:true});
  globalThis.fetch=async(input,init)=>{
   const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
   assert(url.host===(state.persistent?'uttzuegoegquowakyfoh.supabase.co':'offline.invalid'),'unexpected host');
   if(url.pathname==='/auth/v1/user'){state.authCalls++;return state.invalid?json({message:'synthetic invalid JWT'},401):json({id:state.owner,aud:'authenticated',role:'authenticated'});}
   assert(url.pathname==='/rest/v1/plan_runs','unexpected endpoint');
   if(init?.method==='POST'){
    state.inserts++;if(state.writeFail)return json({code:'23502',message:'synthetic failure'},400);
    const row=JSON.parse(String(init.body));
    if(state.rows.has(row.run_id))return json({code:'23505',message:'synthetic duplicate'},409);
    state.rows.set(row.run_id,row);return json(row,201);
   }
   state.reads++;const row=state.rows.get(url.searchParams.get('run_id')?.slice(3)||'');
   return json(row&&row.user_id===url.searchParams.get('user_id')?.slice(3)?[row]:[]);
  };
  await import('../supabase/functions/initialize-plan-run-v1/index.ts');
  assert(handler,'Deno.serve was not connected');
  assert(state.credentialReads===0,'module initialization accessed credentials');
  const send=(run=id)=>handler!(new Request('https://offline.invalid/initialize',{method:'POST',headers:{authorization:'Bearer synthetic-not-a-JWT'},body:JSON.stringify({mode:'NEW',initialization_id:run,user_id:other,input_json:{grados:[5,6],contexto:'synthetic protocol'}})}));
  await t.step('missing LAB release denies before touching credentials',async()=>{
   state.release=false;
   assert((await send()).status===404&&state.credentialReads===0,'missing independent LAB gate');
   state.release=true;
  });
  await t.step('expired server window blocks before credential/Auth/DB access',async()=>{state.windowValid=false;assert((await send()).status===404,'expired window accepted');assert(state.credentialReads+state.authCalls+state.reads+state.inserts===0,'expired window side effects');state.windowValid=true;});
  await t.step('missing or invalid server UUID blocks before credentials/Auth/DB',async()=>{for(const value of [undefined,'invalid','30000000-0000-1000-8000-000000000001']){state.testRun=value;assert((await send()).status===404,'invalid configured UUID accepted');}state.testRun=id;assert(state.credentialReads+state.authCalls+state.reads+state.inserts===0,'invalid UUID side effects');});
  await t.step('zone-less dates block before credentials/Auth/DB',async()=>{state.zone=false;assert((await send()).status===404,'zone-less timestamps accepted');state.zone=true;assert(state.credentialReads+state.authCalls+state.reads+state.inserts===0,'zone-less side effects');});
  await t.step('different request UUID blocks before credentials/Auth/DB',async()=>{assert((await send('30000000-0000-4000-8000-000000000002')).status===403,'different UUID accepted');assert(state.credentialReads+state.authCalls+state.reads+state.inserts===0,'different UUID side effects');});
  await t.step('create and preserve authoritative Auth identity',async()=>{const r=await send();assert(r.status===201,'creation failed');assert(state.rows.get(id).user_id===user,'untrusted owner');});
  await t.step('same UUID never inserts twice',async()=>{const r=await send();assert(r.status===200,'existing initialization failed');assert(state.inserts===1,'duplicate insertion');});
  await t.step('client hash cannot authorize different input under same UUID',async()=>{
   const r=await handler!(new Request('https://offline.invalid/initialize',{method:'POST',headers:{authorization:'Bearer synthetic-not-a-JWT'},body:JSON.stringify({mode:'NEW',initialization_id:id,request_hash:state.rows.get(id).request_hash,input_json:{grados:[5,6],contexto:'changed input'}})}));
   assert(r.status===409,'client hash bypassed server digest');assert(state.inserts===1,'conflict overwrote attempt');
  });
  await t.step('foreign owner denied',async()=>{state.owner=other;assert((await send()).status===403,'foreign run authorized');state.owner=user;});
  await t.step('invalid JWT prevents persistence',async()=>{state.invalid=true;const n=state.inserts;assert((await send()).status===401,'invalid JWT accepted');assert(n===state.inserts,'invalid JWT inserted');state.invalid=false;});
  await t.step('write error remains closed',async()=>{const saved=state.rows.get(id);state.rows.delete(id);try{state.writeFail=true;assert((await send()).status===503,'write error accepted');}finally{state.writeFail=false;state.rows.set(id,saved);}});
  await t.step('persistent scope requires explicit owner and exposes proof without any database access',async()=>{
   state.persistent=true;
   const before=[state.reads,state.inserts,state.authCalls];
   const probe=()=>handler!(new Request('https://offline.invalid/initialize',{method:'POST',headers:{authorization:'Bearer synthetic-not-a-JWT'},body:JSON.stringify({mode:'R5_AUTHORIZATION_PROBE'})}));
   assert((await probe()).status===503&&state.authCalls===before[2],'missing owner list must block before Auth');
   state.allowed=other;
   assert((await probe()).status===403,'wrong owner');
   state.allowed=user;
   const r=await probe();
   assert(r.status===400&&(await r.json()).persistent_admitted===true,'no owner-bound proof');
   assert(state.reads===before[0]&&state.inserts===before[1],'probe touched plan_runs');
   state.persistent=false;
  });
  await t.step('Edge flag absent performs no credential/Auth/DB access',async()=>{
   state.enabled=false;const before=JSON.stringify([state.credentialReads,state.authCalls,state.reads,state.inserts,state.rows.size]);
   assert((await send()).status===404,'flag not honored');assert(before===JSON.stringify([state.credentialReads,state.authCalls,state.reads,state.inserts,state.rows.size]),'disabled side effects');
  });
  await t.step('direct HTTP cannot enable server through UI flag, JWT, headers or body',async()=>{
   const before=JSON.stringify([state.credentialReads,state.authCalls,state.reads,state.inserts,state.rows.size]);
   const server=originalServe({hostname:'127.0.0.1',port:0,onListen:()=>{}},handler!);
   try{
    for(const value of [undefined,'0','false','true','1 ']){
     state.enabled=true;state.flagValue=value;
     const response=await originalFetch(`http://127.0.0.1:${server.addr.port}/initialize-plan-run-v1`,{method:'POST',headers:{authorization:'Bearer synthetic-not-a-JWT','content-type':'application/json','x-multiplan-plan-run-initialization-enabled':'1'},body:JSON.stringify({mode:'NEW',initialization_id:id,MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED:'1',enabled:true,input_json:{grados:[5,6]}})});
     assert(response.status===404,'direct HTTP bypassed server OFF');assert((await response.json()).code==='PLAN_RUN_PREFLIGHT_DISABLED','unexpected disabled code');
    }
    assert(before===JSON.stringify([state.credentialReads,state.authCalls,state.reads,state.inserts,state.rows.size]),'direct HTTP produced side effects');
   }finally{await server.shutdown();}
  });
 }finally{Deno.env.get=originalGet;Object.defineProperty(Deno,'serve',{value:originalServe,configurable:true});globalThis.fetch=originalFetch;}
});
