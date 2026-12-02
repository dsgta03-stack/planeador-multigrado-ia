import { listenConsolidatedServer } from "./lib/consolidation-r1/server.mjs";
import {createR5InitializationRuntimeDependencies} from "./lib/consolidation-r1/r5-initialization-runtime.mjs";

const r5InitializationDependencies=createR5InitializationRuntimeDependencies({env:process.env});
listenConsolidatedServer({r5InitializationDependencies: r5InitializationDependencies ?? undefined});
