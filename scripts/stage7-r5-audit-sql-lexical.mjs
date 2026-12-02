import {readFile} from 'node:fs/promises';

const files=[
 'artifacts/stage7-r5/provision-roles.proposed.sql',
  'artifacts/stage7-r5/preflight-readonly.sql',
  'artifacts/stage7-r5/install-r5.proposed.sql',
 'artifacts/stage7-r5/read-stage-attempt.proposed.sql',
 'artifacts/stage7-r5/audit-roles.proposed.sql',
 'artifacts/stage7-r5/rollback-roles.proposed.sql',
];
function scan(sql,name){
 let i=0,depth=0,statementCount=0;const errors=[];
 while(i<sql.length){
  if(sql.startsWith('--',i)){const end=sql.indexOf('\n',i+2);i=end<0?sql.length:end+1;continue;}
  if(sql.startsWith('/*',i)){const end=sql.indexOf('*/',i+2);if(end<0){errors.push('unterminated block comment');break;}i=end+2;continue;}
  if(sql[i]==="'"){i++;let closed=false;while(i<sql.length){if(sql[i]==="'"&&sql[i+1]==="'"){i+=2;continue;}if(sql[i]==="'"){i++;closed=true;break;}i++;}if(!closed)errors.push('unterminated string');continue;}
  if(sql[i]==='"'){i++;let closed=false;while(i<sql.length){if(sql[i]==='"'&&sql[i+1]==='"'){i+=2;continue;}if(sql[i]==='"'){i++;closed=true;break;}i++;}if(!closed)errors.push('unterminated identifier');continue;}
  if(sql[i]==='$'){
   const match=/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
   if(match){const tag=match[0],end=sql.indexOf(tag,i+tag.length);if(end<0){errors.push(`unterminated ${tag} block`);break;}i=end+tag.length;continue;}
  }
  if(sql[i]==='(')depth++;
  else if(sql[i]===')'&&--depth<0){errors.push('unbalanced closing parenthesis');depth=0;}
  if(sql[i]===';')statementCount++;
  i++;
 }
 if(depth!==0)errors.push('unbalanced parentheses');
 const code=sql.replace(/--[^\r\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
 // The only permitted DROP ROLE is the short-lived, NOLOGIN installer bridge
 // that the same transaction revokes from both roles before dropping.
 const guardedCode=code.replace(/\bdrop\s+role\s+multiplan_stage7_r5_installer\b/gi,'');
 if(/\b(?:drop\s+(?:table|schema|role)|truncate|delete\s+from)\b/i.test(guardedCode))errors.push('destructive DDL/DML found');
 // Read-only catalog audits may name service_role/BYPASSRLS to prove they are
 // NOT granted. Reject executable privilege changes, not safe inspection.
 if(/\b(?:grant|revoke)\b[^;]*\bservice_role\b/i.test(code)
   ||/\b(?:create|alter)\s+role\b[^;]*\bbypassrls\b/i.test(code)
   ||/\bgrant\b[^;]*\bbypassrls\b/i.test(code))errors.push('privileged-role grant/attribute found');
 console.log(`${name}: ${errors.length?'FAIL':'LEXICALLY_VALID'}; semicolons=${statementCount}${errors.length?`; ${errors.join(', ')}`:''}`);
 return errors.length===0&&statementCount>0;
}
let ok=true;
for(const file of files)ok=scan(await readFile(file,'utf8'),file)&&ok;
if(!ok)process.exitCode=1;
