# Stage3: recover an initialization, not a running pipeline

## Scope and activation

Local code only; no real remote calls/writes or server restart in this task. The original UUID and evidence are untouched. Existing live62046 remains read-only and remote initialization remainsOFF. New behavior uses MULTIPLAN_PLAN_RUN_RECOVERY_FIRST=1, defaultOFF. Both canonical HTTP entrypoints pass this option to the existing authenticated preflight; the isolated execution wrapper passes it to the existing persistence-test route. No new endpoint or pipeline.

When opted in, every attempted initialization first calls recoverOwnedPlanRun: Supabase Auth GET resolves authoritative owner, then a JWT/RLS GET filters plan_runs by that user and UUID. Local code calculates request_hash using the exact sanitization, canonical encoding, engine version and contract version already used by initializePlanRun. No browser-provided hash can override that calculation. Engine/retrieval version mismatch is rejected independently.

Found+matching hash/version returns existing metadata in the isolated handler, or existing409 in the canonical preflight, preserving the existing contract that prevents restarting a full pipeline. No initialization POST, UPDATE, provider, Gemini or gate is called. Content mismatch returns409 without mutation. Communication/Auth failures do not permit initialization. Completed/failed states are reported, not executed or retried.

If the read yields no accessible own row and the request was previously uncertain, fail409 PLAN_RUN_UNCERTAIN_NOT_FOUND: an absent read cannot prove an ambiguous write was never accepted. A genuinely new request may use the original initialization protocol only after the lookup proves no accessible row; remote PK/owner/hash checks remain authoritative for races and hidden foreign rows. This is not proof of exactly-once delivery. There is no automatic retry, and the uncertainty header is a conservative client marker, not authorization. A malicious client can lie about whether it sent before, so durable operation state/authorization remains required for production continuity. Existing PK prevents duplicate rows for the same UUID.

## State kept across reload

The isolated UI preserves the existing sessionStorage UUID and writes a separate fixed uncertainty marker BEFORE dispatch. Subsequent explicit sends carry x-multiplan-initialization-uncertain:1; marker is never cleared automatically. The canonical UI uses its existing attempts journal (UUID/fingerprint/state/status), similarly identifying prior attempts. Neither journal stores JWTs, inputs or results; nothing is sent automatically on reload. Lost browser storage is not a new-attempt authorization.

## States and guarantees

PENDING covers GENERATING/PENDING/QUEUED; COMPLETED covers known terminal success codes; FAILED covers known failure/cancellation codes; unknown status staysUNKNOWN. Missing or inaccessible staysNOT_FOUND. All recovered rows carry pipeline_activity=NOT_ESTABLISHED_BY_RECORD and continuation_enabled=false. GENERATING from the real synthetic preflight is only initialized/pending metadata: there is no inference of Gemini activity, teacher-ready quality or a compiled SessionGraph.

## Continuity later

The minimal run row is not a checkpoint. To continue Composition -> approved Blueprint -> authored/compiled SessionGraph -> SGS -> WORKED/other critical families, a separately authorized integration must bind run_id and verified owner to the existing checkpoint mechanism: complete immutable sources, CurriculumSnapshot hash, methodology/context input hash, composition_id distinct from run_id, Blueprint/graph hashes, prompt/contract/code versions, revision, review results and remote request IDs. Reuse existing recovery validators/gates; do not invent missing artifacts from a matching hash.

The local phase1 and PostgreSQL lab checkpoint mechanisms already exist but are not connected here. Shared durable commit-before-send, owner authorization, lease/fencing and operation PENDING/ACCEPTED/FAILED/COMPLETED must be verified in the final backend before allowing continuation across instances. Row existence or a status field alone is insufficient. Input_json in this test is synthetic and cannot drive a real curricular project. No upsert or remote schema change is introduced.

## Validation and decision

Tests simulate COMMIT followed by lost HTTP response, then explicit recovery: one initialization POST, one INSERT, one row, matching hash and no pipeline. They cover hash/version/owner mismatch, missing ambiguous row, network errors, statuses and the actual canonical entrypoint with zero runtime starts. Existing flagOFF regressions remain in place. These tests do not re-prove live Supabase RLS; successful real201/200 and equal hash/one row were supplied as externally confirmed evidence by the user.

GO for the next local/test integration design using existing checkpoints. NO-GO for activating real pipeline continuity from this synthetic row or claiming durable execution recovery complete. No new real initialization is required to validate this stage.
