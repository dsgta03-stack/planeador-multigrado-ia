import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const bin = process.env.MULTIPLAN_DIRECT_TEST_PG_BIN;
const exe = name => path.join(bin, name + (process.platform === 'win32' ? '.exe' : ''));
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));

test('PostgreSQL installs v6 twice, protects links by RLS, rejects drift atomically and preserves v5',
  { skip: !bin, timeout: 150000 }, async t => {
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
    // psql may exit before consuming the rest of a deliberately rejected install.
    // Report its SQL diagnostic through the close handler rather than a pipe EOF.
    proc.stdin.on('error',()=>{});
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
  const {buildInstall,loadCatalog}=await import('../scripts/curricular/build-direct-catalog-v6.mjs');
  const catalog=loadCatalog();
  await sql(`create role anon; create role authenticated;
   create table public.pda (pda_id text primary key, grade smallint, active boolean not null);
   create table public.project_pda (pda_id text primary key, note text not null);
   insert into public.project_pda values ('historical', 'keep this v5 row');
   grant select on public.pda to authenticated;`);
  const ids=new Map(catalog.links.map(l=>[l.pda_id,l.grade]));
  await sql('insert into public.pda values '+[...ids].map(([id,grade])=>"('"+id+"',"+grade+",true)").join(',')+';');
  const install=buildInstall(catalog);
  await sql(install);
  await sql(install);
  assert.equal(await sql('select count(*) from public.direct_catalog_v6_unit;'),'5100');
  const role='set role authenticated; ';
  assert.equal(await sql(role+'select count(*) from public.direct_catalog_v6_link;'),'2034');
  assert.equal(await sql("select note from public.project_pda where pda_id='historical';"),'keep this v5 row');
  const read=(ids,choices=null)=>{
   const arr='array['+ids.map(id=>"'"+id+"'").join(',')+']';
   return sql(role+"select public.direct_catalog_v6_lookup('"+catalog.release+"',"+arr+","+
    (choices?"'"+JSON.stringify(choices)+"'::jsonb":'null')+');').then(JSON.parse);
  };
  const result=await read(['F3-SPC-1-026','F3-SPC-2-037','F4-SPC-3-045','F4-SPC-4-047','F5-SPC-5-060','F5-SPC-6-061']);
  assert.equal(result.revision,catalog.revision);
  assert.deepEqual([...new Set(result.options.map(o=>o.grade))],[1,3,4,5,6]);
  assert.ok(result.options.every(o=>o.summary===null));
  assert.ok(!result.options.some(o=>['activity:108','resource:V6-NS-G5-P111-4','resource:V6-NS-G6-P110-5'].includes(o.id)));
  const chosen=await read(['F3-SPC-1-026','F4-SPC-3-045'],[
   {pda_id:'F3-SPC-1-026',id:'resource:V6-TYN-G1-P037'},{pda_id:'F4-SPC-3-045',id:'activity:108'}
  ]);
  assert.equal(chosen.options.length,1);
  assert.equal(chosen.options[0].printed_start,37);
  assert.ok(chosen.options[0].summary.length>0);
  await assert.rejects(sql("set role anon; select public.direct_catalog_v6_lookup('"+catalog.release+"',array['F3-SPC-1-026']);"),/permission denied/);
  await assert.rejects(sql(role+"delete from public.direct_catalog_v6_link;"),/permission denied/);
  await sql("update public.direct_catalog_v6_unit set title='test drift' where id='resource:V6-TYN-G1-P037';");
  await assert.rejects(sql(install),/DIRECT_V6_IMPORT_CONFLICT/);
  assert.equal(await sql("select title from public.direct_catalog_v6_unit where id='resource:V6-TYN-G1-P037';"),'test drift');
  assert.equal(await sql("select count(*) from public.project_pda;"),'1');
});
