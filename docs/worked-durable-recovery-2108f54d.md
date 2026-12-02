# Recovery preparation — 2108f54d

Local audit only. None of the following queries or HTTP operations has been executed.

## Existing storage contract

The private bucket is `multiplan-blueprint-shadow-evidence-v1`. Objects are
`<request_id>/request.json`, `received.json`, `parsed.json`, and `result.json`.
`request.json` contains task, model, timestamp, input_hash and STARTED status,
not the full input. `result.json` contains the durable HTTP status and body.
STARTED is not completion. There is no demonstrated Session critical index by
correlation_id or input_hash. Storage object metadata does not expose those JSON
fields for SQL filtering. Blueprint trace lookup indexes Blueprint calls, not
Session critical calls.

## Prepared read-only discovery query

Run only after authorization, in an existing database session permitted to SELECT
storage.objects. Do not create credentials, change RLS, or grant access as part of
this audit. This bounded query lists candidate IDs and presence of a result; it
does not read bodies or prove association with the target run.

```sql
WITH anchor AS (
  SELECT created_at
  FROM storage.objects
  WHERE bucket_id = 'multiplan-blueprint-shadow-evidence-v1'
    AND name = 'sessiongraph-review-worked-8e170ffe-284c-4a0d-b422-f0b294e56bb5/request.json'
), candidates AS (
  SELECT split_part(o.name, '/', 1) AS request_id, o.created_at
  FROM storage.objects AS o
  CROSS JOIN anchor AS a
  WHERE o.bucket_id = 'multiplan-blueprint-shadow-evidence-v1'
    AND (
      o.name LIKE 'sessiongraph-review-methodology-%/request.json'
      OR o.name LIKE 'sessiongraph-review-functional-%/request.json'
    )
    AND o.created_at >= a.created_at
    AND o.created_at < a.created_at + INTERVAL '15 minutes'
)
SELECT c.request_id, c.created_at,
       EXISTS (
         SELECT 1 FROM storage.objects AS r
         WHERE r.bucket_id = 'multiplan-blueprint-shadow-evidence-v1'
           AND r.name = c.request_id || '/result.json'
       ) AS result_object_present
FROM candidates AS c
ORDER BY c.created_at, c.request_id;
```

The time window is a candidate-search bound, not a correlation guarantee. An
empty result, missing anchor or lack of permission does not prove absence of
historical execution/evidence.

## Prepared authenticated reads (not executed)

Use the existing certified transport authentication and identity at the existing
Edge endpoint, without printing headers, tokens or credentials. No new secrets
are needed or requested. The SQL session's permissions are independent of Edge
authentication; do not assume its token grants SQL access.

For each ID actually returned by discovery, send ONLY these read bodies:

```json
{"task":"EVIDENCE_READ","request_id":"<candidate ID returned by discovery>","part":"request"}
```

Keep only records with task REVIEW, expected model/version evidence and exact
input_hash `d0970a7cc92cf277ec2a54f335c4911b7b26f350817ca7fc0a8e891dffcd06de`.
Then request part `result`. HTTP 202 means missing/pending, not success. If exact
provider failure diagnosis is still missing, request parsed/received selectively;
these may contain full provider output and must not be printed wholesale.

Known completed WORKED read, if authorized later:

```json
{"task":"EVIDENCE_READ","request_id":"sessiongraph-review-worked-8e170ffe-284c-4a0d-b422-f0b294e56bb5","part":"result"}
```

The Edge checks the configured identity/secret before reading through its private
store. No public access or service-role credential extraction is proposed.

## Integrity and reuse limits

Target Blueprint: `2108f54d-7f1b-445c-8da8-a71421ba7e75`.
Target graph SHA-256: `77edcffce4d55ed8750a745141cc579b9ef54f728312ba75ad5b9391545643ea`.
The critical request hash is computed from {blueprint, graph, claims}, using the
existing hash helper; do not substitute a generic JSON hashing convention.
Match the saved request and output input_hash, exact claim coverage, literal
quotes, source/curriculum/constraints/methodology bindings, audit/prompt/model/
code versions, approved Blueprint hash and graph hash before any reuse. A
request metadata record alone cannot establish all those checks.

Full graph and Session semantic output are not in the local summary log. The
runtime has no selective critical-family resume/checkpoint API. Completed parts
are local variables and are not returned if a later family throws. A durable
provider error can be recovered as diagnostic evidence, not upgraded to PASS;
reading it again does not rerun the model.

## WORKED reproduction limits

The adjacent diagnostic fixture copies the two exact logged inputs and remote
results. Tests use a reduced graph solely to exercise current WORKED validation;
their newly computed input_hash is deliberately not presented as the real run's
hash. Actual remote PASS rows are accepted locally despite missing health and
home/school witnesses. Injecting an explicit missing-component FAIL is rejected.
This proves propagation and literal-validation behavior, not a new local
semantic detector. The current local verb guardrails are not a complete PDA
semantic parser. No curriculum logic was changed.

No complete authentic positive witness for either full PDA was available in the
logs. Those controls are skipped explicitly. A positive test for existing inquiry
guardrails uses the real sixth-grade action/evidence only. No new activities,
PDA, or student evidence were manufactured.
