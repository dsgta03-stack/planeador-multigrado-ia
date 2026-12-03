import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const referencePath = new URL("../recovery/curricular-source/sql/pda_metadata.schema.reference.sql", import.meta.url);
const manifestPath = new URL("../recovery/curricular-source/source-manifest.json", import.meta.url);
const migrationPath = new URL("../artifacts/r5-curricular-lab-pda-metadata-v1-proposed.sql", import.meta.url);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("LAB metadata migration is derived from the byte-verified source reference", async () => {
  const [reference, manifestBytes, migration] = await Promise.all([
    readFile(referencePath), readFile(manifestPath), readFile(migrationPath, "utf8"),
  ]);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  const entry = manifest.files.find((item) => item.path.endsWith("pda_metadata.schema.reference.sql"));
  assert.ok(entry);
  assert.equal(sha256(reference), entry.sha256);
  assert.match(migration, new RegExp(`Source SHA-256: ${entry.sha256}`));
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.pda_metadata/);
  assert.match(migration, /metadata_fts tsvector GENERATED ALWAYS AS \(to_tsvector\('spanish'::regconfig/);
  assert.match(migration, /REFERENCES public\.pda\(pda_id\) ON DELETE CASCADE/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS idx_pda_metadata_fts .* USING gin \(metadata_fts\)/);
});

test("LAB metadata ACL is authenticated SELECT only with verified-PDA RLS", async () => {
  const migration = await readFile(migrationPath, "utf8");
  assert.match(migration, /multiplan\.target_project_ref[^\n]*uttzuegoegquowakyfoh/);
  assert.match(migration, /ALTER TABLE public\.pda_metadata ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /CREATE POLICY authenticated_read_metadata_for_verified_pda ON public\.pda_metadata FOR SELECT TO authenticated/);
  assert.match(migration, /p\.active IS TRUE AND p\.verification_status = ''Verificado''/);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE public\.pda_metadata FROM PUBLIC, anon, authenticated, service_role/);
  assert.match(migration, /GRANT SELECT ON TABLE public\.pda_metadata TO authenticated/);
  assert.doesNotMatch(migration, /GRANT\s+ALL\s+PRIVILEGES\s+ON\s+TABLE\s+public\.pda_metadata\s+TO\s+service_role/i);
  assert.doesNotMatch(migration, /\b(INSERT|UPDATE|DELETE)\s+INTO\s+public\.pda_metadata\b/i);
});
