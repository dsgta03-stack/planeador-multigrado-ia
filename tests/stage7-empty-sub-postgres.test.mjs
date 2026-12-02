// PostgreSQL-only regression. Synthetic identities, no JWT/network/provider calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
const enabled=process.env.MULTIPLAN_STAGE7_POSTGRES==='1';
const A='20000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002';
const quote=x=>"'"+x.replaceAll("'","''")+"'";
const cases=[
 {name:'both settings absent',expected:null},
 {name:'sub absent, valid JSON claims',claims:{sub:B},expected:B},
 {name:'valid sub takes precedence',sub:A,claims:{sub:B},expected:A},
 {name:'empty sub falls back to JSON claims',sub:'',claims:{sub:B},expected:B},
 {name:'valid sub without JSON claims',sub:A,expected:A},
 {name:'empty sub without JSON claims',sub:'',expected:null},
 {name:'empty sub and JSON without sub',sub:'',claims:{},expected:null}
];
for(const c of cases)test(c.name,{skip:!enabled},async()=>{
 let sql='BEGIN; SET LOCAL ROLE multiplan_recovery_owner;';
 if(c.sub!==undefined)sql+=`SELECT set_config('request.jwt.claim.sub',${quote(c.sub)},true);`;
 if(c.claims!==undefined)sql+=`SELECT set_config('request.jwt.claims',${quote(JSON.stringify(c.claims))},true);`;
 sql+=`DO $$ BEGIN IF multiplan_recovery.verified_actor_uid() IS DISTINCT FROM ${c.expected===null?'NULL::uuid':quote(c.expected)+'::uuid'} THEN RAISE EXCEPTION 'CLAIMS_REGRESSION'; END IF; END $$; ROLLBACK;`;
 await new Promise((resolve,reject)=>{const p=spawn('artifacts/postgres-local-test-20261117/portable/pgsql/bin/psql.exe',['-X','-w','-qAt','-h','127.0.0.1','-p','55443','-U','postgres','-d','multiplan_recovery_test_managed_grants','-v','ON_ERROR_STOP=1'],{windowsHide:true});let err='';p.stdout.resume();p.stderr.on('data',x=>err+=x);p.on('error',reject);p.on('close',code=>{try{assert.equal(code,0,err);resolve();}catch(e){reject(e);}});p.stdin.end(sql);});
});
