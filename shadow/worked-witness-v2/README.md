# WORKED_WITNESS_V2 — isolated contract prototype

**Receipt API remains offline. The planning engine now has an opt-in runtime
connection, disabled by default. No remote calls were made during development.**

See `RUNTIME-INTEGRATION.md` for the executable PLANNED_LEARNING contract, flag,
comparison, local tests and remaining semantic limitations. The historical
receipt prototype and the manually proposed pilot below are not required runtime
authorities; the dynamic engine receives the actual pipeline snapshot.

## Existing curricular authority

CurriculumSnapshotV1 and sourceBinding in project-blueprint-v1 retain official
PDA text, corpus provenance and source hashes. workedApplicability preserves
official sentences and the existing inquiry/explanation/proposal/communication
guardrails. Neither is a canonical semantic obligation inventory. The source
schema alone does not prove semantic decomposition authority.

The experiment's annotations are literal text spans proposed manually from the
two logged official PDA texts. The full official PDA is retained byte-for-byte.
Examples, alternatives and conditions are not split automatically. The spans
include health, and home/school, but the annotations remain
PROPOSED_NOT_CANONICAL. Their fragment IDs are experiment-local references, not
new curricular IDs. Full independent review must adjudicate completeness and
AND/OR/conditional relationships against the whole PDA before semantic reuse.

## Contract

The immutable source envelope binds claim, graph, Blueprint, critical request,
source bundle and version metadata. The excerpt fixture lacks full source and
Blueprint hashes: actual historical records explicitly use null and fail closed;
no hashes of missing artifacts are invented.

Each witness references a component span, a concrete action description equal to
its literal action quote, and an observable-evidence description quoted from the
same claim's evidence/activity_evidence field. Each source has a hash and exact
UTF-16 start/end offsets. These are planned/documented evidence descriptions;
quote validation cannot prove that a classroom action occurred or an artifact
exists. No log body is modified or supplemented with invented student evidence.

- VALID_QUOTE: both quotes and their provenance match their exact local fields.
- COMPONENT_COVERED: exactly one witness per proposed component, without missing,
  duplicated or foreign IDs. This is inventory coverage, not semantic coverage.
- SEMANTICALLY_SUFFICIENT: null until a trusted independent assessment is bound
  and authenticated; no keyword match or reviewer PASS can set this flag.

The independent inventory and semantic assessments must have version V2,
evaluator identity distinct from producer, evaluator/policy versions and exact
payload hashes. A trusted caller must supply an out-of-band receipt verifier.
The prototype has **no real verifier implementation and no trusted evaluator**.
Report fields are never authentication. The verifier must authenticate the FULL
assessment including its verdicts and provenance, authorize its policy/version,
and reject replay or revoked authority; checking only payload_hash is insufficient.
Hash equality proves binding, not truth, signer identity or independence.

Input to an independent evaluator must include the whole official PDA, proposed
inventory and relationships, claim/action/evidence with provenance, immutable
graph and approved Blueprint, source bindings, existing engine requirements and
versioned evaluation criteria. It must distinguish planned activity from proof
of actual execution. Independent here requires governance and separation from
authoring/original review, not merely a different string or another model call.

## Fail-closed outcomes

| Situation | Result |
| --- | --- |
| Missing source binding, invalid quote or component coverage | NOT_EVALUABLE |
| Inventory proposal unreviewed or relationship interpretation unknown | NOT_EVALUABLE |
| Semantic report missing, unauthenticated, self-reviewed, incomplete or wrong hash/version | NOT_EVALUABLE |
| Contradictory or unknown semantic judgment | NOT_EVALUABLE |
| Complete, independently authenticated INSUFFICIENT judgment | FAIL |
| Complete, independently authenticated SUFFICIENT judgment | SUFFICIENT_BY_EXTERNAL_ASSESSMENT |
| Synthetic-only records | Never assert pedagogical sufficiency |

Every outcome retains production_approval=false. Even the external sufficiency
status is attributed to an external judgment, not a local semantic guarantee.
No production status, repair decision, approval hash or artifact is rewritten.

## Tests and limits

Tests retain both real false PASS inputs and no approval results. Synthetic
binding variants prove that valid literal quotes and complete witness coverage
still cannot approve absent independent evaluation. Synthetic adapter probes
test status mapping only; no receipt authentication or pedagogical validity is
claimed. Genuine complete positive controls remain skipped.

The prototype does not discover synonyms, infer effects on health, prove practice
at home/school, implement signed receipts, resolve disagreement between multiple
evaluators, fetch evidence, persist checkpoints or resume a run. Its single
assessment interface requires contradictions to be surfaced explicitly; it must
not be used to cherry-pick a favorable report from conflicting assessments.

## Integration decision criteria

Before any production integration require:

1. Trusted review of component inventory completeness and relational semantics,
   versioned per unchanged official PDA and provenance, with authentic positives.
2. A real authenticated, authorized independent evaluation boundary, explicit
   conflict reconciliation and revocation/replay policy, with no self-attestation.
3. Full source/graph/Blueprint reconstruction and hash/version checks; no reuse
   from log excerpts alone; deterministic evidence and quote provenance tests.
4. Versioned provider/output schemas and cache migration policy that leaves old
   artifacts immutable; verify all grades and existing gates remain strict.
5. Error/unknown/contradiction handling and teacher-facing unavailable behavior,
   with no automatic approval or silent fallback.
6. Measure false positives AND false negatives on independently adjudicated real
   examples. Another model may share errors; human review is also fallible.
7. An explicit cost/latency budget before adding a call: zero calls are made here;
   this experiment cannot estimate current pricing. Preserve serial limits,
   bounded requests/timeouts and reuse hashes only when contracts permit it.
   Prefer reviewing the component inventory once per exact version, rather than
   repeating its adjudication with every generation. Do not add automatic retries.

**Decision now: NO-GO for production integration; GO for offline contract tests.**
