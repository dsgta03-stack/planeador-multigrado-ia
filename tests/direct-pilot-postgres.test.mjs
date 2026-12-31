import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const bin = process.env.MULTIPLAN_DIRECT_TEST_PG_BIN;
const exe = name => path.join(bin, name + (process.platform === 'win32' ? '.exe' : ''));
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));

test('PostgreSQL enforces DIRECT admission across sessions and keeps the ledger private',
  { skip: !bin, timeout: 90000 }, async t => {
  const temp = path.resolve(os.tmpdir());
  const dir = await mkdtemp(path.join(temp, 'multiplan-direct-pg-'));
  const pgdata = path.join(dir, 'data');
  const socket = net.createServer();
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = String(socket.address().port);
  await new Promise(resolve => socket.close(resolve));

  function command(name, args) {
    const result = spawnSync(exe(name), args, { env, encoding: 'utf8', windowsHide: true, timeout: 45000 });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
  }
  const sql = input => new Promise((resolve, reject) => {
    const proc = spawn(exe('psql'), ['-X','-w','-qAt','-h','127.0.0.1','-p',port,'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
      {env,windowsHide:true});
    let out='', error='';
    proc.stdout.on('data', data => out+=data);
    proc.stderr.on('data', data => error+=data);
    proc.on('error', reject);
    proc.on('close', status => status===0?resolve(out.trim()):reject(Error(error)));
    proc.stdin.end(input);
  });

  let started = false;
  t.after(async () => {
    if(started)command('pg_ctl',['-D',pgdata,'-w','-m','fast','stop']);
    if(path.dirname(dir)===temp&&path.basename(dir).startsWith('multiplan-direct-pg-'))await rm(dir,{recursive:true,force:true});
  });
  command('initdb',['-D',pgdata,'-A','trust','-U','postgres','--no-locale','-E','UTF8']);
  command('pg_ctl',['-D',pgdata,'-w','-l',path.join(dir,'postgres.log'),'-o','-h 127.0.0.1 -p '+port,'start']);
  started=true;
  await sql(`create role anon; create role authenticated; create role service_role;
    create table public.plan_runs (run_id uuid primary key, user_id uuid, status text, input_json jsonb, request_hash text);`);
  await sql(await readFile(new URL('../docs/sql/direct-pilot-admission-v1.proposed.sql', import.meta.url),'utf8'));

  const owner=randomUUID(), run=randomUUID(), twin=randomUUID(), reservation=randomUUID();
  await sql(`insert into public.plan_runs values
   ('${run}','${owner}','GENERATING','{"direct_version":"MULTIPLAN_DIRECT_LAB_V1"}','same'),
   ('${twin}','${owner}','GENERATING','{"direct_version":"MULTIPLAN_DIRECT_LAB_V1"}','same');`);
  function reserve({id=randomUUID(),actor=owner,stage='authoring',target=run,seq=0,limit=3,calls=100}={}) {
    return sql(`set role service_role; select public.multiplan_direct_reserve_v1(
      '${id}','${actor}','${stage}',${target?"'"+target+"'":'null'},${seq},2,${limit},${calls},100,60);`).then(JSON.parse);
  }
  assert.equal((await reserve({id:reservation})).code,'ADMITTED');
  assert.equal((await reserve()).code,'DUPLICATE');
  assert.equal((await reserve({target:twin})).run_id,run);
  const winner = await Promise.all(Array.from({length:9},()=>{
    return reserve({actor:randomUUID(),stage:'curriculum',target:null});
  }));
  assert.equal(winner.filter(x=>x.code==='ADMITTED').length,2);
  assert.equal(winner.filter(x=>x.code==='GLOBAL_LIMIT').length,7);
  assert.equal((await reserve({seq:1})).code,'ADMITTED');
  assert.equal((await reserve({seq:1})).code,'DUPLICATE');
  const progress=`select public.multiplan_direct_progress_v1('${owner}','${run}');`;
  assert.equal(JSON.parse(await sql('set role service_role; '+progress)).state,'DISPATCHING');
  await sql(`set role service_role; select public.multiplan_direct_finish_v1('${reservation}',200,123,true);`);
  assert.equal(JSON.parse(await sql('set role service_role; '+progress)).state,'DISPATCH_RECORDED');
  assert.equal((await reserve({actor:randomUUID(),stage:'methodology',target:null,calls:4})).code,'PERIOD_LIMIT');
  await assert.rejects(sql('set role authenticated; '+progress),/permission denied/);
  await assert.rejects(sql('set role anon; select * from multiplan_direct.dispatch;'),/permission denied/);
});
