# Live LAB collision recheck — 2026-12-03

Read-only via direct Supabase connector. Production `dvcrwzxznuqongutnifn`, LAB `uttzuegoegquowakyfoh`.

## Correction to local Codex finding

In live LAB, all 8 `project_pda` rows for `F5-LTG-5-AUL-017` have exactly the same `pda_id` keys `F5-ENS-5-052` through `F5-ENS-5-059` as production. **No 7-key mismatch exists in live data as retrieved.** Confirm local JSON comparison logic and test snapshots; do not delete/relink these entries assuming key mismatch.

### Verified differences
- 8/8 `project_pda.note`: LAB `LAB provisional sample; not editorially certified | source note: Vinculación Fase 5 + LTG vigente` vs source `Vinculación Fase 5 + LTG vigente`.
- 8/8 `pda.audit_note`: LAB `LAB provisional sample; not editorially certified | source note: Coincide con Programa Sintético Fase 5` vs source `Coincide con Programa Sintético Fase 5`.
- 1 `projects_ltg.audit_note`: LAB provisional prefix as above.
- 8/8 `pda.fts`: LAB NULL, source populated.

### Critical schema divergence
- Production `public.pda.fts` is **GENERATED ALWAYS AS (...) STORED**:
```sql
(setweight(to_tsvector('spanish'::regconfig, COALESCE(content_official, ''::text)), 'A'::"char")
 || setweight(to_tsvector('spanish'::regconfig, COALESCE(pda_official, ''::text)), 'A'::"char")
 || setweight(to_tsvector('spanish'::regconfig, COALESCE(field, ''::text)), 'B'::"char"))
```
- LAB `public.pda.fts` is a **normal nullable tsvector** with no default. Current eight rows are NULL. Omission in INSERT leaves NULL and harms retrieval. The LAB import/reconciliation must explicitly calculate `fts` for existing and newly inserted PDA, or provide a separately reviewed schema migration that makes it generated. Never try to INSERT a value into a generated column.

## Recommended safe reconciliation (NOT YET RUN)

1. Refresh read-only snapshot and check exact 8/1/8 keys and provisional note strings in a transaction before writes.
2. In a reviewed, idempotent LAB-only transaction, restore canonical `audit_note` for existing eight PDA and one project, `note` for eight link rows. Fail closed on any other values.
3. Populate LAB `pda.fts` from the production expression for all imported rows; validate exact equality to recomputed tsvector and inspect index behavior.
4. Preserve all existing `pda_id`/project keys; no unnecessary DELETE or CASCADE.
5. Validate 1333/1333/427/1418, RLS behavior, six-grade retrieval and authenticated Edge endpoints before acceptance.
6. No source writes, no R5 remote flags, no production deploy.

This is an observed live database comparison; do not claim import or deployment has occurred.
