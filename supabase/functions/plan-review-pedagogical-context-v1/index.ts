import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { createLabPedagogicalReviewHandler } from "./handler.ts";

Deno.serve(createLabPedagogicalReviewHandler({ env: Deno.env, createClient }));
