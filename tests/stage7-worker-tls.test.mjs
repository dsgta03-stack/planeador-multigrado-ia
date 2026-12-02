// Real pinned postgres driver against loopback only. No LAB or credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import postgres from '../artifacts/preflight-tools/deno-cache/npm/registry.npmjs.org/postgres/3.4.3/src/index.js';
import {createV18Primitives} from '../artifacts/recovery-stage7-v18-canonical-worker/v18-primitives.mjs';
const actor='20000000-0000-4000-8000-000000000001';
const env={get:()=> 'postgres://multiplan_stage7_lab_login:SYNTHETIC@db.uttzuegoegquowakyfoh.supabase.co/postgres'};
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',r));
function worker(port){return createV18Primitives({env,fetchImpl:()=>{throw Error('NO_HTTP');},postgres:(_unused,opts)=>{assert.deepEqual(opts.ssl,{rejectUnauthorized:true});return postgres({...opts,host:'127.0.0.1',port,database:'test',username:'synthetic',password:'synthetic'});}});}
test('actual postgres 3.4.3 rejects untrusted certificate before transaction or operation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'multiplan-public-tls-test-')),key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
 execFileSync('C:/Program Files/Git/usr/bin/openssl.exe',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost'],{stdio:'ignore'});
 const context=tls.createSecureContext({key:readFileSync(key),cert:readFileSync(cert)}),sockets=new Set();let calls=0,handshakes=0;
 const server=net.createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.once('data',chunk=>{assert.equal(chunk.readInt32BE(4),80877103);socket.write('S');const secured=new tls.TLSSocket(socket,{isServer:true,secureContext:context});secured.on('error',()=>{});secured.on('secure',()=>handshakes++);});});await listen(server);
 try{await assert.rejects(worker(server.address().port).asWorker(actor,async()=>{calls++;}),e=>['DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','CERT_HAS_EXPIRED'].includes(e.code));assert.equal(calls,0);assert.equal(handshakes,0);}finally{for(const socket of sockets)socket.destroy();await new Promise(r=>server.close(r));}
});
test('actual postgres connection refusal cannot execute operation or return success',async()=>{const server=net.createServer();await listen(server);const port=server.address().port;await new Promise(r=>server.close(r));let calls=0;await assert.rejects(worker(port).asWorker(actor,async()=>calls++),e=>['ECONNREFUSED','CONNECT_TIMEOUT','CONNECTION_CLOSED'].includes(e.code));assert.equal(calls,0);});
