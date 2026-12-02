// Creates a disposable local-PG variant so the installed role names from an
// earlier candidate run are never reused. Not a Supabase deployment artifact.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir='artifacts/stage7-isolated-schema-candidate-20261124-r4';
let sql=readFileSync(`${dir}/migration.sql`,'utf8');
sql=sql.replaceAll('multiplan_recovery_isolated_owner','multiplan_recovery_isolated_r4_local_owner')
 .replaceAll('multiplan_recovery_isolated_executor','multiplan_recovery_isolated_r4_local_executor')
 .replace(/\bmultiplan_recovery_isolated\b/g,'multiplan_recovery_isolated_r4_local');
if(/multiplan_recovery_isolated\b/.test(sql)||!sql.includes('multiplan_recovery_isolated_r4_local_executor'))throw Error('LOCAL_VARIANT_RENAME_FAILED');
writeFileSync(`${dir}/migration.local.sql`,sql);
console.log(JSON.stringify({path:`${dir}/migration.local.sql`,sha256:createHash('sha256').update(sql).digest('hex'),remoteSafe:false}));
