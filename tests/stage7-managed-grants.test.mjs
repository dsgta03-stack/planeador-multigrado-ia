import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compareDatabaseCatalog} from '../scripts/stage7-validation-contract.mjs';
const root='artifacts/recovery-stage7-managed-grants/';
test('managed migration never delegates Auth privileges; private invoker handles claims',()=>{
 const sql=readFileSync(root+'migration.sql','utf8');
 assert.doesNotMatch(sql,/grant\s+usage\s+on\s+schema\s+[^;]*\bauth\b/i);
 assert.doesNotMatch(sql,/grant\s+execute\s+on\s+function\s+auth\.uid/i);
 assert.match(sql,/create function multiplan_recovery\.verified_actor_uid\(\)[\s\S]*?security invoker/);
 // Only metadata preflight may still mention the installed Auth uid function.
 assert.match(sql,/to_regprocedure\('auth\.uid\(\)'\) is null/);
 assert.match(sql,/using\(user_id=\(select multiplan_recovery\.verified_actor_uid\(\)\)\)/);
 assert.match(sql,/TEMPORARY_INSTALLER_ACCESS_NOT_REMOVED/);
});
test('managed package manifest and approved catalog bind every byte',()=>{
 const m=JSON.parse(readFileSync(root+'manifest.json'));
 for(const [p,h] of Object.entries(m.files))assert.equal(createHash('sha256').update(readFileSync(root+p)).digest('hex'),h);
 for(const [p,h] of Object.entries(m.sources))assert.equal(createHash('sha256').update(readFileSync(p)).digest('hex'),h);
 const c=JSON.parse(readFileSync(root+'expected-database-catalog.json'));
 assert.equal(c.source_digest,m.source_digest);assert.equal(c.functions.length,13);
 assert.equal(c.functions.find(x=>x.name==='verified_actor_uid').security_definer,false);
 assert.equal(c.authentication,'SYNTHETIC_ONLY');assert.equal(m.remote_validation,'NOT_RUN');
 assert.equal(compareDatabaseCatalog(c,structuredClone(c)),true);
});
