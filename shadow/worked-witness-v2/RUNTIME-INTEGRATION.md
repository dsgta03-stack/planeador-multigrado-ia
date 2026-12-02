# Executable WORKED V2 experimental integration

## Pedagogical correction and compatibility boundary

The runtime evaluates a DIDACTIC PLAN. A proposed operation may be specified in
future/present instructional language; its evidence is a planned, pertinent,
assessable learning artifact. Student work from an already taught class, private
receipts, photos, measured historical savings and outcome certification are not
prerequisites. Mentioning the PDA, declaring fulfillment or drafting an agreement
is not in itself a sufficient learning operation.

Earlier offline pilot/receipt notes about authentic execution concern validation
of actual learning, not validation of a prospective plan. They must not become
additional production requirements. V1 critical instructions also contain
functional phrases such as 'circulación ya realizada'; this can be interpreted
as historical execution even though this is a plan. V1 instructions and gates
are preserved for compatibility; V2 explicitly evaluates the planned operation.
V2's WORKED scope does not silently rewrite functional or methodology contracts.
Consequently V1 can still reject a plan independently of experimental WORKED V2.

## One executable planning engine, no fixed PDA registry

`prototype.mjs::runWorkedV2` is the executable engine in the existing V2 module.
The receipt/pilot APIs remain offline compatibility tools, not parallel runtime
engines. No ZIP, external package, static per-PDA list or manual pilot approval
is used by the runtime engine.

The engine consumes selected IDs, grades, verified PDA rows and full official
texts from the actual pipeline CurriculumSnapshotV1. Sources, graph, Blueprint,
claims and engine version bind the request hash. The complete official text is
preserved. No new PDA is assigned to transversal grades.

Two structured REVIEW steps are batched for the entire set, not repeated for
each PDA:

1. INVENTORY proposes substantive obligations with exact official source spans,
   conditions/alternatives and grouping. Local checks reject foreign/duplicate
   PDA or component IDs, invalid spans and uncovered official text.
2. ASSESSMENT independently revisits the entire PDA and proposed inventory, then
   checks each claim/component's concrete planned operation, exact action quote,
   planned assessable evidence quote and semantic scope. The call is separate
   from authoring and inventory proposal; it is not an infallible or differently
   trained evaluator by virtue of being separate.

Response hashes and claim/component coverage must be exact. PASS additionally
requires source-literal action/evidence witnesses and subquotes, structured
judgments of concreteness, evaluability, scope and non-genericness, and a reason.
Literal provenance and complete text coverage alone NEVER produce PASS.
Replaying an old V1 PASS row is not compatible with the V2 schema. Repeating the
official PDA as the student_action is locally rejected even if a simulated
assessment reports sufficiency.

Local checks cannot prove semantic relevance. The model can still mark a poor
operation concrete, miss a conjunction within a component, or wrongly certify
inventory completeness. A complete-text span is not proof of correct atomization.
Structured judgments improve accountability but remain fallible judgments. The
historical inputs are locally rejected with missing/legacy assessments; a
simulated insufficiency judgment also produces FAIL. This is NOT evidence that
the live model will always identify their omissions or avoid all false negatives.

## Activation and actual execution path

`MULTIPLAN_WORKED_V2_EXPERIMENTAL=1` is opt-in; absent or other values remain off.
Both canonical local HTTP route factories pass the flag to certified-runtime.
The runtime injects workedV2Review only when enabled. The pipeline calls it after
V1 critical review and gates are evaluated, before final approval/projection.
When disabled there is no new provider request, comparison field or V2 stage.
Imports alone do not call a provider.

The existing split-critical transport carries REVIEW, the existing locked model,
authentication, AbortSignals, durable IDs and EVIDENCE_READ/result. It validates
each returned request hash and uses its existing serial start limiter and bounded
poll recovery. No new retries or GENERATE/REPAIR calls were added. Enabling V2 adds
up to two logical REVIEW requests per reached compiled graph, with larger token
payloads for larger selections. Actual latency/cost and provider schema acceptance
have not been measured remotely.

The pipeline records WORKED_V2_EXPERIMENTAL plus worked_v2_comparison containing
the graph hash, V1 WORKED findings, V2 status, proposed inventory, per-component
diagnostics and completed provider IDs. Diagnostic keys identify PDA, grade,
session, activity, component, witness validity and semantic outcome. No previous
artifact is changed, reused as another run, or automatically approved.

V1 FAIL cannot be overridden by V2. V2 FAIL blocks experimental approval with
SESSION_GRAPH_REJECTED; unknown/contradictory/unavailable assessment blocks with
SESSION_REVIEW_UNAVAILABLE. V2 does not start a new repair loop. A V1 reviewer
unavailable before this point still stops the pipeline before V2; this is not a
selective-reviewer resume mechanism.

## Conservative limitations and next validation

NOT_APPLICABLE currently stays NOT_EVALUABLE: a model label alone cannot dismiss
a mandatory component or discharge an alternative group. Conditional/alternative
PDA therefore may need a later explicit applicability adjudication contract.
This is disclosed uncertainty, not a new assertion that every alternative is
mandatory. Source verification failures also remain unavailable.

The experimental mode remains unsuitable for production default activation until
authentic teacher-adjudicated planning examples validate sufficient/insufficient
operations, inventory completeness, conditions/alternatives and false negatives.
No historical student products are required for those planning examples. Authentic
full positive controls from the old run remain unavailable; synthetic positives
prove transport/contract compatibility only.

Changing these runtime files also invalidates older activation-script module
digests. No launcher or manifest was silently rewritten, and no server was
restarted. A future authorized activation must recalculate/review its manifest.

## Offline verification

Tests cover dynamic counts 1/2/7/25 and multiple synthetic fields/grades, the
real historical claim texts, omissions, invalid quotes/evidence, exact PDA echoes,
contradiction/unavailability, default-off behavior, V1 rejection preservation,
and the actual HTTP/runtime/durable-provider path with six grades and only
fifth/sixth PDA. All local compilers and gates run in that end-to-end test; provider
semantic judgments are explicitly synthetic evidence predicates, not real model
or human validation. No Gemini/Supabase request is sent by these tests.
