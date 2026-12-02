# Stage4 — local stage checkpoints, not production recovery

## Reused mechanisms

- runShadowPipeline remains the only pipeline. The new stageRecovery option is absent by default and never read from HTTP/environment. It requires explicit labOnly, store and operation protocol; it rejects simultaneous localReviewRecovery/WORKED V2 options.
- createLocalReviewCheckpoint keeps create-only immutable revision files, fsync, atomic hard-link publication and exclusive resume.lock. It is reused, not replaced. The directory is a private local laboratory location, not a web artifact endpoint.
- openLocalReviewRecovery and the existing split critical driver still persist/recover WORKED, METHODOLOGY and FUNCTIONAL and rerun the same SGS/critical gates. Their state is nested in the stage journal through the same asynchronous IO contract.
- createLabPostgresReviewCheckpoint is extended with stageMode (defaultfalse) instead of adding another SQL adapter. The original stageMode=false path is retained. Its transaction transport resolves only after psql COMMIT; heartbeat, lease renew, serial queue, release and fencing checks remain.
- Existing generation HTTP exclusion is not a distributed stage lock. This extension is not connected to the live instances or synthetic plan_runs row.

## Stored contract

PIPELINE_STAGE_CHECKPOINT_V1 contains owner/run_id/attempt_id, complete constraints/CurriculumSnapshot/methodology sources, sources hash, exact code bytes+Node version fingerprint, caller-supplied driver/prompt contract versions, execution-options hash and persistent graph_id. These are immutable bindings; run_id is not composition_id. Real owner must later come from validated server Auth, not a client body. Local tests use explicitly synthetic identities.

Each stage entry contains stage, sequence, request_id, input_hash, earlier stage output hashes, operation status, complete returned artifact, output_hash and validation classification. Authoring includes the deterministically compiled complete SessionGraph and its hash when compilation succeeds. No graph ID, source or semantic result is invented from GENERATING.

| Stage | Artifact and validation before VALID |
| --- | --- |
| Composition | Complete composition/provider result; existing validateProjectComposition against exact sources |
| Blueprint | Complete approval envelope including revision semantic evidence; blueprintGate rerun with that evidence and approved/output hash binding |
| Authoring/repair | Complete proposal plus compiled graph; real normalization/compiler. VALID here means authoring contract, never semantic approval |
| SGS | Complete semantic result/provider metadata; existing sessionGraphGate |
| WORKED and other critical families | Existing phase1 family ledger, original request IDs, literal/input/version/result bindings; real criticalClaimsGate still decides |
| Final | Complete existing pipeline result/projection only after READY_FOR_TEACHER; cached final rechecks composition, Blueprint, graph, SGS and critical gates |

ABSENT, IN_PROGRESS(PENDING/ACCEPTED), INCOMPLETE, VALID, REJECTED, FAILED and FAILED_RECOVERABLE are separate. Input/code/options/identity incompatibility rejects the entire resume before any provider. Descendants are not silently relabelled valid or deleted; changed sources/Blueprint/prompt require reviewed new compatible checkpoints. FAILED_RECOVERABLE does not authorize automatic retry. NOT_EVALUABLE is never upgraded.

## Dispatch and crash semantics

The lab protocol prepare(stage,input_hash,args,invoke) must return an existing-operation request_id and an invoke closure. Preparation MUST NOT send remotely. A PENDING reservation is persisted before invoke; write/lease failure prevents dispatch. Recovery calls protocol.recover with the original stage/request/input and NEVER repeats invoke for pending/ambiguous operations. Completed evidence must return the same request_id,stage,input_hash,versions_hash and complete artifact; local validators run again.

This handshake is implemented/tested with simulated providers only. Current real Composition/Blueprint/Session drivers allocate internal IDs and may make multiple author/review calls. They DO NOT yet expose this complete handshake. Binding all those actual operations before transport is a required separate integration, not an idempotency guarantee supplied by a stage label. The lab option fails closed without the protocol; default production drivers/HTTP behavior are unchanged.

Crash before reservation commits: no dispatch. Crash after reservation but before dispatch: ambiguous operation remains pending; no blind resend even if it was never sent. Crash after response but before checkpoint: recover original durable result by its ID. Crash after full checkpoint: reuse stored validated artifact without provider call. Composition/Blueprint/authoring/SGS callbacks are wrappers around the existing drivers, not a second planning pipeline. All deterministic compilation/gates rerun. Completed critical families retain their old per-family recovery mechanism.

## SQL proposal and concurrency boundary

docs/sql/recovery-stage-checkpoints-v1.proposed.sql extends the existing private-schema draft. It reuses attempts/checkpoints/operations, their indices, RLS, immutable history, acquire/renew/release and assert_lease. New create_stage_attempt permits honest early bindings without fake Blueprint/graph hashes. append_stage_state checks owner-bound immutable attempt, expected revision, current fence/holder/unexpired lease, complete payload SHA256, immutable request reservations/results and gate receipts. Request reservation and revision append must COMMIT before transport returns. No browser grants or arbitrary Storage checkpoint blobs.

The new SQL has NOT been executed against PostgreSQL or Supabase. It requires base-schema review/installation, real PostgreSQL transition/NULL/rollback/concurrency tests and final Supabase Auth/backend-role verification. SQL checks byte-integrity/transactions, not pedagogical truth; trusted backend runs the actual validators. A hash alone is not access control or proof against an authorized writer deliberately forging evidence.

Local file exclusion was tested across OS processes. A stale local lock is deliberately NOT removed automatically: explicit operator/liveness recovery is required. Automatic lease expiry/takeover is available only in the proposed shared SQL contract and has not been reverified for this new extension. Fencing and commit failures in the adapter extension are simulated tests, not real distributed-concurrency evidence.

## Evidence and limits

tests/stage-checkpoint-recovery.test.mjs uses a clearly synthetic authored fixture, simulated semantic receipts and actual compilers/gates. It does not certify pedagogical sufficiency. Tests cover before/after reservation/response/checkpoint crashes for four stages, completed WORKED plus pending methodology, corrupt/version/owner/source mismatch, two real processes, restart in an independent Node process, stale worker publication prevention, persistence failure and adapter SQL dispatch/ack ordering.

Full completion then fresh process: zero provider calls. Pending methodology recovery: zero repeats of Composition, Blueprint, Authoring, SGS and WORKED; original methodology ID is read, FUNCTIONAL executes only if missing. All file writes are in new disposable temp directories; historical artifacts are untouched. The original synthetic plan_runs row is neither read nor modified in this task.

NO-GO for first real Supabase stage checkpoints. GO for validating the proposed SQL extension against an independently authorized disposable PostgreSQL instance. Next gates are real SQL concurrency, exact provider-ID transport handshake, trusted authenticated owner binding and access control; no real generation or migration is required/authorized here.
