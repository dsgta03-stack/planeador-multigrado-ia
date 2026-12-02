// Offline, focused application of the user-supplied patch to the final package.
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const dir='artifacts/recovery-stage7-pg-read-20261123/';
const sha=x=>createHash('sha256').update(x).digest('hex');
const sourceZip='artifacts/recovery-stage7-integrated-final-20261122.zip';
assert.equal(sha(readFileSync(sourceZip)),'b1a9a7089b60fc8b58cb1e411e7fe47a0c542583db252215567b589496ccc363');
const manifest=JSON.parse(readFileSync(dir+'manifest.json'));
for(const [p,h] of Object.entries(manifest.files))assert.equal(sha(readFileSync(dir+p)),h,p);
copyFileSync(dir+'manifest.json',dir+'source-manifest.before-patch.json');
const patch=readFileSync('artifacts/multiplan_stage7_pg_read_all_data_compat.patch','utf8');
const replacement=patch.split(/\r?\n/).filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n');
const needle=" if has_schema_privilege(current_user,'multiplan_recovery','USAGE')";
for(const p of ['migration.sql','security-audit.sql']){
 const old=readFileSync(dir+p,'utf8');assert.equal(old.split(needle).length,2);
 const updated=old.replace(needle,()=>replacement);
 writeFileSync(dir+p,updated);manifest.files[p]=sha(readFileSync(dir+p));
}
const expectedAudit=readFileSync('docs/sql/stage7-security-audit.sql','utf8')+'\n'+readFileSync('docs/sql/stage7-managed-security-audit.sql','utf8');
assert.equal(readFileSync(dir+'security-audit.sql','utf8').replaceAll('\r\n','\n'),expectedAudit.replaceAll('\r\n','\n'));
manifest.audit_patch_sha256=sha(readFileSync('artifacts/multiplan_stage7_pg_read_all_data_compat.patch'));
manifest.supersedes_zip_sha256=sha(readFileSync(sourceZip));
writeFileSync(dir+'manifest.json',JSON.stringify(manifest,null,2)+'\n');
copyFileSync('artifacts/multiplan_stage7_pg_read_all_data_compat.patch',dir+'installer-usage.patch');
console.log(JSON.stringify({patched:['migration.sql','security-audit.sql'],other_original_files_changed:0,remote_operations:0}));
