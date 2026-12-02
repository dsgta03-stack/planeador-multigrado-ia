# R5 curriculum data provenance gate for LAB

This checklist governs a future, separately authorized curriculum data package. It does not authorize querying or copying production rows, and the schema package must remain data-free.

## Required evidence per source batch

- Name and version/date of the authoritative curriculum publication or official source, with a stable citation or source-file digest.
- Import/curation batch ID and reproducible transformation/import procedure.
- Mapping from source document identifiers and grade/content/PDA references to `pda.pda_id` and any LTG/project identifiers.
- Verification rule, verification actor/process class, timestamp, and evidence supporting each operational `verification_status`/`verification_type` value.
- Evidence that the text in `content_official` and `pda_official` is faithful to the cited source; do not infer official status from the table name, row count, or a `Verificado` label alone.
- For projects, books, page ranges, linked PDAs, and activities, source references and evidence for each relation and verification status.

## Acceptance checks before building a data-only package

1. Reconcile the reported totals (1,333 PDA, 427 projects, 1,418 links, 2,364 activities) against a source-side aggregate receipt. Verify category totals separately; the reported 425 verified projects means two projects need explicit exclusion or an evidence-backed disposition.
2. Confirm every selected PDA belongs to the intended grade/content and has an approved source mapping.
3. Confirm project links reference existing PDA/project IDs and activities reference existing projects; inspect orphan counts without exporting row text.
4. Define the approved inclusion rule for statuses. Do not copy pending/unverified records merely because they are present in production.
5. Create a separate data export with deterministic table order (parents before dependent rows), stable keys, and exact row counts. Generate canonical per-table hashes from the export and retain the provenance receipt separately.
6. Validate the export against the reviewed LAB DDL in an isolated disposable database, including FK/unique/check constraints and expected counts/hashes.
7. Require separate authorization for any remote copy into LAB. No production identity, ACL, or owner should be imported as a data value or security principal.

## Current status

`BLOCKED`: the aggregate counts and operational verification counts are known, but publication/source provenance, import batch evidence, exact per-record verification basis, the disposition of two non-verified projects, and the exact schema owner/grant/dependency receipt are not included in the local evidence. No data package is prepared.
