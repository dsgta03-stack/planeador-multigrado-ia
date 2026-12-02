# WORKED witness boundary — no production fix applied

## Demonstrated facts

The historical fifth-grade action omits health; the sixth-grade action does not
demonstrate concrete practice in both home and school. Exact remote PASS rows are
accepted by validWorked. This is reproducible without a remote call. The official
text and its conjunctions were transported intact. No applicability omission is
needed to explain these false positives.

validWorked validates shape, row status, literal provenance in student_action and
the reviewer's satisfied booleans. It does not validate complete official
component coverage, component identity, evidentiary relevance, or execution.
The response schema does not require evidence witnesses. Official components are
whole sentences, not a canonical semantic decomposition. Component labels are
free text. A whole-sentence label plus a narrower quote passes.

## Three independent checks

1. Literal provenance: hashes, row identity, exact nonempty quote and its source
   field are deterministically verifiable now. They prove source membership only.
2. Coverage: with a trusted, versioned authoritative component inventory, exact
   inventory membership, cardinality, duplicates and missing witnesses can be
   verified locally. The present inventory does not separate the conjunctions
   implicated by this run. Splitting every 'y'/'o' is not a safe curricular parser;
   it can turn alternatives or examples into mandatory requirements.
3. Sufficiency: whether the quoted operation executes the component, whether its
   evidence supports it, and whether home/school practice or health effects are
   actually demonstrated are semantic relations. Quote presence, domain words,
   reviewer booleans and generated justifications cannot independently prove them.

## Minimal safe alternative, not an implemented compatibility change

A proposed future witness contract would preserve the official PDA verbatim and
refer to authoritative verbatim text spans, with stable scope identifiers and
mandatory/conditional/alternative relationships established by trusted curricular
authority, not chosen by the same reviewer. Each witness would identify its
claim, component span, action source/quote and associated evidence source/quote.
The local check would enforce exact coverage, provenance and bindings. Unknown
component parsing or absent evidence would yield NOT_EVALUABLE, never PASS.

Even that contract does not prove pedagogical sufficiency. The last step needs
an independent trusted semantic determination or human adjudication bound to the
same immutable sources, graph, versions and witnesses. If that determination is
unavailable, keep NOT_EVALUABLE. A second model is not a semantic guarantee.
No verified PASS may be fabricated from a model's claim of its own correctness.

Replacing all current WORKED PASS statuses with NOT_EVALUABLE would close the
hole, but would also block every currently valid WORKED case; it is a broad
incompatible shutdown, not a demonstrated minimal functional correction.
Special-casing the two PDA IDs or banning the exact historic strings would only
mask examples. Requiring exact words for health/home/school is neither necessary
for all equivalent expressions nor sufficient for actual performance. None of
those changes was applied.

## Compatibility and validation

The runtime consumes PASS/FAIL/NOT_EVALUABLE. NOT_EVALUABLE from criticalClaimsGate
becomes SESSION_REVIEW_UNAVAILABLE and blocks approval. That is compatible as a
status, but applying it to all WORKED changes successful behavior substantially.
Adding required witness fields would also invalidate the current provider schema,
stored audits, mocked provider fixtures and approvals; it needs versioning and
must not silently rewrite historical artifacts.

Only diagnostic tests and this design were added. They deliberately assert the
observed unsafe PASS as a reproduction, not as desired behavior. Existing FAIL,
missing-reviewer, missing-row and fabricated-quote checks remain exercised. New
synthetic fixtures show that generic fulfillment, domain keywords, empty evidence
and self-attestation can still pass the current gate. They are contract probes,
not real actions, evidence, or curriculum positives. The two historical full-PDA
positive controls remain explicitly skipped because authentic witnesses are absent.

Next step: establish the authoritative component/witness and independent semantic
verification boundary before implementing a versioned gate change. No guarantee
of local semantic sufficiency or repaired false-PASS gap is claimed here.
