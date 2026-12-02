// Loopback-only operational harness. No generation routes or pipeline imports.
import http from 'node:http';
import {authInjection} from '../lib/consolidation-r1/ui/auth-ui.mjs';
import {INITIALIZATION_TEST_UI} from '../lib/consolidation-r1/ui/initialization-test-ui.mjs';
import {INITIALIZATION_TEST_PATH} from '../lib/consolidation-r1/initialization-test-route.mjs';
export function createIsolatedInitializationServer({env=process.env}={}){
 const json=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body));};
 return http.createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method==='GET'&&path==='/health')return json(res,200,{ok:true,mode:'PERSISTENCE_PREPARATION_ONLY',remote_sends:false});
  if(req.method==='GET'&&path==='/'){
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
   return res.end('<!doctype html><html><body><h1>Preparación aislada: envíos bloqueados</h1>'+authInjection()+(env.MULTIPLAN_INITIALIZATION_TEST_ENABLED==='1'?INITIALIZATION_TEST_UI:'')+'</body></html>');
  }
  // Hard lock for this preparation harness; cannot be lifted by env/header/body.
  if(path===INITIALIZATION_TEST_PATH)return json(res,423,{code:'LOCAL_TEST_PREPARATION_LOCKED'});
  return json(res,404,{code:'NOT_FOUND'});
 });
}
if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href){
 const server=createIsolatedInitializationServer();
 server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({mode:'PERSISTENCE_PREPARATION_ONLY',pid:process.pid,port:server.address().port,remote_sends:false})));
}
