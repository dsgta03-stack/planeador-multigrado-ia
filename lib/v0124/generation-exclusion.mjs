// Shared by generation HTTP handlers, including separately constructed aliases.
// No queue, deduplication, result cache, or release on client disconnection.
let active=false;
export const GENERATION_BUSY_CODE='GENERATION_IN_PROGRESS';
export function tryAcquireGeneration(){
 if(active)return null;
 active=true;
 let released=false;
 return ()=>{if(!released){released=true;active=false;}};
}
