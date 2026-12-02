# Stage 7 — local recovery across independent Node processes

Scope: disposable PostgreSQL 17.12 on 127.0.0.1:55443, database
`multiplan_recovery_test_managed_grants`. No remote services or AI calls.
The existing HTTP servers were not restarted. Recovery remains opt-in/lab-only.

## Storage actually tested

The existing PostgreSQL adapter persisted complete stage checkpoints, source
copies, nested critical-review state and provider-operation reservations/results.
The independent, immutable canonical context used the existing atomic filesystem
store. A second Node process restored that original context without calling the
fixture builder. This is a **hybrid local proof**, not proof of an independent
canonical-context backend shared between Supabase instances.

## Reproduction

With the existing disposable database/schema and synthetic auth identities:

```powershell
$env:MULTIPLAN_STAGE7_PROCESS_PROOF='1'
node --test tests/stage7-process-recovery-postgres.test.mjs
node artifacts/stage7-process-proof/verify.mjs
```

This test creates unique synthetic run/attempt IDs only in the local database.
It performs no migration or grant. Node workers forbid global fetch and inject
provider fixtures. Semantic judgments are synthetic; existing validators,
compilers, SGS and critical gates actually execute. This does not certify
authentic pedagogical sufficiency or Supabase JWT validation.

## Results

Final process run: 13 PASS/0 FAIL; separate newly added UTF-8 regression:
1 PASS/0 FAIL. These are 12 scenarios plus 2 parent test containers.
The strengthened context-change/fencing/gate group was rerun: 4 PASS/0 FAIL
(included scenarios, not additional coverage to add to the total).
Directed existing suite: 38/38 PASS (also included in regression suite).
Regression suite: 682 PASS, 2 SKIP, 0 FAIL. npm test, check:v0124, syntax and
git diff --check PASS.

The two pedagogical skips remain intentional: no authentic complete positive
action/evidence witness exists for the historical fifth/sixth-grade claims.
They are not protocol-recovery omissions and remain unverified pedagogically.

| Boundary | Provider mock invocations before / after restart | Result reads before / after | Outcome |
|---|---:|---:|---|
| fetch failed after simulated durable result | 7 / 1 | 1 / 2 | READY_FOR_TEACHER |
| process exits after simulated remote result | 7 / 1 | 1 / 2 | READY_FOR_TEACHER |
| SQL result committed, acknowledgement lost | 7 / 1 | 2 / 1 | READY_FOR_TEACHER |
| METHODOLOGY PENDING committed before send | 6 / 0 | 1 / 1 | blocked, no resend |
| fetch failed, no durable result | 7 / 0 | 1 / 1 | UNKNOWN, blocked |
| durable provider 503 | 7 / 0 | 2 / 0 | failed closed, no resend |
| PENDING persistence transaction rolled back | 6 / 2 | 1 / 2 | safe first send after later COMMIT; READY |

Provider counts include two Blueprint mock calls (GENERATE and REVIEW), not
just its single stage wrapper. Result reads are separate, never generations.
Composition, Blueprint, Session Authoring, SGS and WORKED remained one stage
invocation each. Resumed recoverable cases sent only FUNCTIONAL. The rollback
case sent METHODOLOGY for the first time after persisting it, then FUNCTIONAL.

Additional controls passed: one concurrent resume receives RECOVERY_BUSY; lease
expiry grants a new fence; stale worker guard/write reject; other owner rejects;
corrupt SQL response hash rejects; incompatible versions reject; modified
independent context (with recomputed hashes) rejects; missing independent context
is not reconstructed; recovered negative semantic review cannot produce READY.

## Defect found and corrected

The lab psql transport decoded individual Buffer chunks as strings. A split
UTF-8 character could corrupt the reconstructed payload and trigger
LAB_RECOVERY_INCOMPLETE despite intact SQL bytes. stdout/stderr now use stream
UTF-8 decoding. Regression demonstrates the split-character failure and checks
eight large actual PostgreSQL Unicode responses. Initial failed trial logs are
preserved; they are not reported as passing results.

## Evidence

- `artifacts/stage7-process-proof-final.log`
- `artifacts/stage7-process-proof-utf8.log`
- `artifacts/stage7-process-proof-integrity-final.log`
- `artifacts/stage7-process-proof/report.json`: request IDs, independent PIDs,
  per-stage counters, final graph hashes and gates.
- `artifacts/stage7-process-proof/call-counts.json`: provider/read counters.
- `artifacts/stage7-process-proof/integrity-report.json`: seven SQL attempts
  rechecked against outer SHA-256, inner digest, original canonical context,
  source bindings, owner/run, compiled graph and Composition hashes.
- `artifacts/stage7-process-proof-module-comparison.json`: 21 runtime modules
  compared; only the lab transport changed. HTTP routes, prompts, validators and
  gates remained byte-identical to this task's baseline.
- regression/npm/check/directed logs share the `stage7-process-proof-` prefix.

## Decision

Local hybrid recovery: GO. Full integral Supabase-LAB recovery: **NO-GO yet**.
The independent canonical-context store needs a shared durable adapter with
authenticated ownership before claiming recovery across isolated server
instances. Existing SQL attempt sources are not a substitute for that independent
original context. Supabase Auth/RLS and definitive infrastructure are not proven
by local synthetic identities. UNKNOWN remains blocking without durable evidence;
there is no automatic resend or fabricated approval.
