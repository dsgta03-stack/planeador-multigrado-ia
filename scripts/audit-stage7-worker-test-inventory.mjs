// Reconcile historical evidence, preserving each repeated test title.
import {readFileSync,writeFileSync} from 'node:fs';
const paths={previous:'artifacts/stage7-authenticated-worker-regressions.log',partial:'artifacts/stage7-v18-regressions.log',complete:'artifacts/stage7-close-full-regressions.log',directed:'artifacts/stage7-close-directed.log',tls:'artifacts/stage7-close-tls.log'};
function read(path){const b=readFileSync(path);const text=b.toString(b[0]===255?'utf16le':'utf8');return text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>/^[✔✖﹣]/u.test(l)).map(l=>({status:l[0]==='✔'?'PASS':l[0]==='✖'?'FAIL':'SKIP',title:l.slice(2).replace(/ \([\d.]+ms\).*/,''),reason:l.match(/\) # (.*)$/)?.[1]??null}));}
const sets=Object.fromEntries(Object.entries(paths).map(([k,p])=>[k,read(p)]));
function minus(a,b){const counts=new Map();for(const x of b)counts.set(x.title,(counts.get(x.title)??0)+1);return a.filter(x=>{const n=counts.get(x.title)??0;if(n){counts.set(x.title,n-1);return false;}return true;});}
const result={logs:paths,inventories:sets,summary:Object.fromEntries(Object.entries(sets).map(([k,v])=>[k,{total:v.length,PASS:v.filter(x=>x.status==='PASS').length,FAIL:v.filter(x=>x.status==='FAIL').length,SKIP:v.filter(x=>x.status==='SKIP').length}])),not_executed_in_partial:minus(sets.previous,sets.partial),added_in_partial:minus(sets.partial,sets.previous),still_not_executed:minus(sets.previous,sets.complete)};
writeFileSync('artifacts/stage7-close-inventory.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({summary:result.summary,previous_missing:result.not_executed_in_partial.length,still_missing:result.still_not_executed.length}));
if(result.still_not_executed.length||Object.values(result.summary).some(x=>x.FAIL))process.exitCode=1;
