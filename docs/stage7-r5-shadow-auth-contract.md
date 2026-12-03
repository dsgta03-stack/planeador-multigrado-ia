# Stage 7 R5 Shadow authentication contract

Status: local implementation and synthetic tests only. No LAB secret was
created, no remote function was changed, and no R5 flag or test window was
enabled by this work.

## Trust and request flow

The Shadow Edge Function keeps `verify_jwt = true`. A request carries the
teacher's short-lived Supabase access JWT in `Authorization: Bearer ...` and
the LAB publishable key in `apikey`. The handler validates that token through
LAB Auth `/auth/v1/user`, then reads `public.plan_runs` with the *same* JWT,
publishable key, and RLS. The signed owner and `run_id` must match the Auth
user and the owner-filtered row. A request-supplied owner alone is never an
authorization source. Missing, invalid, expired, inaccessible, or mismatched
identity fails closed; missing and foreign runs have the same 404 response.

The coordinator signs only the fixed LAB Shadow function path and audience.
The HMAC input includes HTTP method, path, audience, timestamp, random nonce,
and SHA-256 of the exact serialized body. The body binds owner, `run_id`, task,
request ID, and all operation content. The handler checks a 30-second clock
window and consumes the nonce by a create-only write to the private evidence
bucket before performing an operation. A reused nonce is rejected. The
existing coordinator/checkpoint key and PostgreSQL identity-assertion key are
rejected as Shadow keys; Shadow derives a separate HKDF domain key and has a
separate audience and signature header namespace.

The Shadow key therefore must be a distinct random 32-byte value encoded as
base64url, provisioned later only as
`MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64` to the trusted Node
coordinator and the Shadow runtime. It has not been generated or provisioned
by this change. The Edge runtime also requires the existing coordinator and
PostgreSQL assertion keys so it can fail closed if the Shadow key was
accidentally reused; it compares them but never signs with them. No key value
belongs in this repository or deployment ZIP.

## Idempotence and evidence

Generation, repair, review, composition, evidence reads, and blueprint trace
operations are allowlisted. Evidence and trace paths are scoped by verified
owner and `run_id`; object creation is immutable (`x-upsert: false`). The
request object binds `request_id` to the SHA-256 of the exact signed request.
An identical retry returns the existing receipt and never submits a second
provider call; a different body under that ID returns a conflict. Provider
uncertainty remains durable/pending and does not authorize an automatic
second submission. Trace writes cannot replace different data at the same
scope/revision. Error responses contain fixed codes only, there are no
request/provider logs, and configured credentials are redacted from both
provider evidence and successful parsed output.

The handler does not create or change buckets. It fails closed unless the
evidence bucket already exists and is private. The project secret key is used
inside the handler only for its private Storage operations; it is not accepted
as the coordinator credential and is never forwarded. Bucket provisioning
and policy review remain separate administrative work.

## Secret and trust-boundary caveat

Supabase documents production Edge Function secrets as project secrets made
available to deployed functions through their runtime environment. Therefore a
dedicated Shadow HMAC key separates cryptographic domains and prevents
accidental cross-service signature reuse, but does **not** provide per-function
secret isolation from another Edge Function in the same project. A compromise
of sibling function code capable of reading its environment could potentially
exfiltrate the Shadow key. This is a residual project trust-boundary risk and
must be accepted explicitly before remote provisioning/deployment; domain
separation does not solve key confidentiality after compromise. A future
stronger verifier-only boundary would use asymmetric signing (private key only
in the coordinator, public key in Edge), which is outside this implementation
and would change the selected HMAC architecture.

`SUPABASE_SECRET_KEYS` remains a broad internal Storage credential. The code
uses it only after JWT, HMAC, and live owner checks and never as the
coordinator-to-Shadow authentication mechanism. The private bucket remains
inaccessible to anonymous/public reads. This still leaves the Edge function
with project-level Storage privilege if its code is compromised.

## Local validation and limits

The focused Node security suite covers teacher A, cross-owner B, missing,
invalid and expired JWT, absent/invalid/expired signatures, wrong audience,
operation and content, replay/concurrent nonce reuse, same-ID idempotence,
conflicting content, scoped evidence, private-bucket fail-closed behavior,
sanitized output, and `verify_jwt = true`. These are local synthetic tests;
they do not prove hosted Auth/RLS, Storage atomicity, deployed secret
availability, bucket privacy, or provider behavior in LAB.

Before any LAB rollout, verify the existing private bucket and its access
policy read-only; provision a new, independent Shadow key through the approved
secret custody procedure; validate coordinator and Edge secret names without
printing values; then deploy separately under an explicit authorization.
Do not reuse the existing canonical/checkpoint or PostgreSQL assertion key.
Keep all R5 flags/windows off until the separate acceptance authorization.
