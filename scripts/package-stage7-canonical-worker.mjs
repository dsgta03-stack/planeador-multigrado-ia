// Packaging only: never deploys, invokes a provider, or changes certified code.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,relative} from 'node:path';
const sha=x=>createHash('sha256').update(x).digest('hex');
const source='artifacts/recovery-stage7-v18-canonical-worker';
const root='artifacts/recovery-stage7-canonical-worker-final';
const name='multiplan-stage7-canonical-worker-lab';
const manifest=JSON.parse(readFileSync(source+'/manifest.json'));
for(const [path,digest]of Object.entries(manifest.files))if(sha(readFileSync(path))!==digest)throw Error('CERTIFIED_PACKAGE_CHANGED');
const target=root+'/supabase/functions/'+name;mkdirSync(target,{recursive:true});
for(const path of Object.keys(manifest.files)){
 const rel=relative(source,path);if(rel.startsWith('..'))throw Error('UNSAFE_SOURCE_PATH');
 const out=join(target,rel);mkdirSync(join(out,'..'),{recursive:true});copyFileSync(path,out);
}
writeFileSync(root+'/supabase/config.toml',`project_id = "multiplan-stage7-canonical-review-only"\n\n[functions.${name}]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/${name}/index.ts"\n`);
const files={};function walk(path){for(const entry of readdirSync(path,{withFileTypes:true})){const p=join(path,entry.name);if(entry.isDirectory())walk(p);else files[relative(root,p).replaceAll('\\','/')]=sha(readFileSync(p));}}walk(root+'/supabase');
writeFileSync(root+'/manifest.json',JSON.stringify({format:'STAGE7_CANONICAL_REVIEW_PACKAGE_V1',project_ref:'uttzuegoegquowakyfoh',function_name:name,verify_jwt:true,enabled_by_default:false,driver:'npm:postgres@3.4.3',original_v18_sha256:manifest.original_source_sha256,approved_sql_sha256:'ed09a1809cc6ec6e71e4668d9951daa70aa19b52475edb7169d16aea68c4a829',files},null,2));
console.log(JSON.stringify({directory:root,function_name:name,files:Object.keys(files).length}));
