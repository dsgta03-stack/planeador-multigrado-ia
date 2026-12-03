import {createShadowHandler} from './handler.mjs';

declare const EdgeRuntime: {waitUntil: (promise: Promise<unknown>) => void};

Deno.serve(createShadowHandler({
  env:{get:(name:string)=>Deno.env.get(name)},
  waitUntil:(promise:Promise<unknown>)=>EdgeRuntime.waitUntil(promise),
}));
