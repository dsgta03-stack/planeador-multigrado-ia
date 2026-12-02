import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';

// Rebuilds a review ZIP only from the exact local Stage 7 R5 source tree.
// It never connects to Supabase and refuses to overwrite an existing package.
const repo = resolve(process.cwd());
const packageDir = resolve(repo, 'artifacts/stage7-r5-lab-review-candidate-20261125-final6');
const zipPath = `${packageDir}.zip`;
const frozenPackage = resolve(repo, 'artifacts/stage7-r5-security-v2-review-20261125-package');
const priorManifest = JSON.parse(await readFile(join(frozenPackage, 'PACKAGE-MANIFEST.json'), 'utf8'));
await mkdir(packageDir, { recursive: false });

const files = new Set();
const importPattern = /(?:\bfrom\s*|\bimport\s*\()\s*['"]([^'"]+)['"]|\bnew\s+URL\(\s*['"]([^'"]+)['"]/g;
const readPattern = /\b(?:readFileSync|readFile|openSync)\(\s*['"]([^'"]+\.(?:json|sql|mjs|js|ts))['"]/g;
async function addFile(rel) {
  const normalized = rel.replaceAll('\\', '/').replace(/^\.\//, '');
  if (normalized.startsWith('../') || normalized.includes('/../')) return;
  const abs = resolve(repo, normalized);
  if (!abs.startsWith(repo + sep) || files.has(normalized)) return;
  let st;
  try { st = await stat(abs); } catch { return; }
  if (!st.isFile()) return;
  if (/\.env(?:\.|$)|\.log$|\.zip$|\.bundle$/i.test(normalized)) return;
  files.add(normalized);
  const source = await readFile(abs, 'utf8');
  for (const re of [importPattern, readPattern]) {
    re.lastIndex = 0;
    for (let m; (m = re.exec(source));) {
      const spec = m[1] ?? m[2];
      let target;
      if (spec.startsWith('.')) target = join(dirname(normalized), spec);
      else if (/^(?:artifacts|tests|shadow|supabase|docs|scripts)\//.test(spec)) target = spec;
      else continue;
      const candidates = [target, `${target}.mjs`, `${target}.js`, `${target}.json`, `${target}.ts`, join(target, 'index.mjs'), join(target, 'index.js')];
      for (const candidate of candidates) {
        try { if ((await stat(resolve(repo, candidate))).isFile()) { await addFile(candidate); break; } } catch {}
      }
    }
  }
}

// Keep the previously reviewed frozen package as the baseline, excluding its
// raw PostgreSQL audit log. Evidence is summarized separately to avoid shipping
// SQL statements or fixture payloads from server logs.
for (const rel of Object.keys(priorManifest.files)) {
  if (rel.endsWith('/postgres-audit-final.log') || rel.startsWith('artifacts/preflight-tools/deno-cache/')) continue;
  await addFile(rel);
}

// Add every exact test/source dependency used by the accepted 364-test run and
// by the PostgreSQL 17.12 R5 integration. The dependency closure is copied
// byte-for-byte; no test or runtime file is rewritten.
const roots = [
  'tests/experimental-private-resume-r5-postgres.test.mjs',
  'tests/stage7-r5-candidates.test.mjs',
  'tests/stage7-r5-candidates-deno.test.ts',
  'tests/stage7-r5-identity-assertion.test.mjs',
  'tests/stage7-r5-identity-assertion.test.ts',
  'tests/fixtures/stage-recovery-synthetic.mjs',
  'artifacts/stage7-r5-security-v2-20261125/build-migration.mjs',
  'artifacts/stage7-r5-security-v2-20261125/r5-security-postgres-audit.mjs',
  'artifacts/stage7-r5-security-v2-20261125/audit-final.sql',
  'artifacts/stage7-r5-security-v2-20261125/setup-clean-pg17.sql',
  'artifacts/stage7-r5-security-v2-20261125/setup-v2-final.sql',
  'artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql',
  'artifacts/stage7-r5/install-r5.proposed.sql',
  'artifacts/stage7-r5/preflight-readonly.sql',
  'artifacts/stage7-r5/rollback-roles.proposed.sql',
  'artifacts/stage7-r5/test-role-bridge-postgres17.sql',
  'artifacts/recovery-stage7-pg-read-20261123/plan_runs.full.source.sql',
  'scripts/build-stage7-r5-lab-review-candidate.mjs',
  'scripts/verify-stage7-r5-review-candidate.mjs',
  'package.json',
];
for (const root of roots) await addFile(root);

// Copy the exact roots/dependency closure and the V2 DB/R5 Edge candidates.
for (const rel of [...files].sort()) {
  const target = join(packageDir, rel);
  await mkdir(dirname(target), { recursive: true });
  await cp(resolve(repo, rel), target);
}

const migrationSha = createHash('sha256').update(await readFile(join(packageDir, 'artifacts/stage7-r5-security-v2-20261125/migration.sql'))).digest('hex');
const final6Sha = createHash('sha256').update(await readFile(join(packageDir, 'artifacts/stage7-isolated-schema-candidate-20261124-r4-final6/migration.sql'))).digest('hex');
const e2e = `# Evidence: INTEGRATION_LOCAL_PASS (PostgreSQL local, synthetic providers)\n\n`+
`- Run: 2026-11-25; branch \`consolidation-single-app-r1\`, HEAD \`b3c6889\`.\n`+
`- Database: disposable PostgreSQL 17.12 at loopback, database \`stage7_r5_security_v2_final\`; no Supabase, production or AI provider calls.\n`+
`- Main acceptance test: \`tests/experimental-private-resume-r5-postgres.test.mjs\` (real PostgreSQL persistence and transaction behavior; synthetic Auth boundary/provider adapters).\n`+
`- Evidence: context SHA \`c934e3c8a711bd756266b3cb6546f49aab9b7e1b97cc97a97e36eb59815171ff\`; graph SHA \`c9300e155613b7c8ddbd47946445398e6322aa2c1386ada1aeec0e3fa92a1580\`; recovered checkpoint SHA changed from \`65849726d1fe9fbbec80c7e8b8ac95263fd435884318bc93c9397314129bf2ad\` to \`bb8bbcb4a5cd532471a04a221a3b9cda7171fdcf84433ded439900492c38551c\`; revision 17 to 32.\n`+
`- Recovered WORKED request ID was reused; each completed stage/review provider count remained one; no upstream request replay. Competing lease was BLOCKED, then reacquired with new fence after expiry. Cross-tenant A/B and unsigned-GUC access were denied. Real session and critical gates passed for the synthetic fixture; injected negative critical-gate fixture failed.\n`+
`- The integration ran the Node coordinator with local SQL adapters. It did NOT invoke the Deno HTTP Edge Function or real Supabase Auth/JWT/RLS. Do not treat it as LAB acceptance.\n`;
const skip = `# Seven SKIP results in the 364-test regression run\n\n`+
`Totals: 364 tests; 357 PASS; 0 FAIL; 7 SKIP. The PostgreSQL R5 integration test itself was enabled and passed.\n\n`+
`1. \`PostgreSQL lab integration: independent processes, real commit/lease/fencing\` â€” opt-in env \`MULTIPLAN_POSTGRES_LAB_TEST=1\` was absent; this is a separate older DB scenario.\n`+
`2. \`F5-SPC-6-026: complete authentic positive control\` â€” skipped because the recovered run has no complete authentic planned-action/evidence witness; inventing one would falsely claim pedagogical sufficiency.\n`+
`3. \`F5-SPC-5-040: complete authentic positive control\` â€” same limitation for an authentic complete witness.\n`+
`4-6. \`Stage 7 real PostgreSQL independent-process recovery\`, \`Stage 7 UTF-8 split-buffer regression and large PostgreSQL payload\`, and \`Stage 7 stale fencing, canonical context and recovered gate rejection\` â€” opt-in env \`MULTIPLAN_STAGE7_PROCESS_PROOF=1\` was absent. These are not counted as PASS and are distinct from the R5 integration run.\n`+
`7. \`private coordinator resumes from PostgreSQL evidence, never metadata\` â€” opt-in env \`MULTIPLAN_STAGE7_PRIVATE_RESUME_PG=1\` was absent; the R5-specific end-to-end test ran separately.\n`;
const runbook = `# Controlled Supabase-LAB acceptance (not executed)\n\n`+
`Target is pinned to LAB project ref \`uttzuegoegquowakyfoh\`; production ref is prohibited. No secrets or JWTs belong in shell history, reports, SQL text, logs or this ZIP.\n\n`+
`## Preconditions / read-only\n\n`+
`1. Require a separately approved maintenance window and a second-person confirmation that the active project ref is \`uttzuegoegquowakyfoh\`. Never rely on a linked-project default.\n`+
`2. From an operator shell with the LAB database URL held only in a protected environment variable and TLS verification enabled (use the LAB Session Pooler IPv4 host, \`sslmode=verify-full\`, and the trusted CA file):\n\n`+
`\`\`\`powershell\n$env:PGSSLMODE = 'verify-full'\npsql $env:STAGE7_LAB_DATABASE_URL -v ON_ERROR_STOP=1 -f .\\artifacts\\stage7-r5\\preflight-readonly.sql\n\`\`\`\n\n`+
`This original preflight describes initial R5 provisioning. For V2, additionally verify the installed final6 marker and exact function/role catalog from \`audit-final.sql\`; the migration's own V2 preconditions run inside its transaction and abort on mismatch. Never treat a read-only preflight as proof of migration success.\n\n`+
`## Migration and key custody\n\n`+
`3. Obtain explicit human approval for V2 SQL. Apply only \`artifacts/stage7-r5-security-v2-20261125/migration.sql\` to LAB as the authorized PostgreSQL-17 installer, over the TLS-verified LAB Session Pooler. Use the protected URL and \`psql -v ON_ERROR_STOP=1 -f <path>\`; the SQL is transactional. Inspect the target banner before confirmation. Do not use \`--include-all\` or a linked-project default.\n`+
`4. V2 requires one matching HMAC key in the private DB key table and Edge secret store. This package intentionally contains no key and does not provide a proven no-log provisioning channel. STOP until an approved secure provisioning/rotation mechanism is established; never paste the value into this report, a committed migration, command arguments or ordinary query text.\n\n`+
`## Worker package and deployment commands (only after gates above pass and separate authorization)\n\n`+
`From the extracted candidate root, after verifying the hash manifest and that \`supabase/config.toml\` keeps JWT verification enabled:\n\n`+
`\`\`\`powershell\nsupabase functions deploy multiplan-stage7-worker-canonical-r5-lab --project-ref uttzuegoegquowakyfoh --use-api\nsupabase functions deploy multiplan-stage7-checkpoint-harness-r5-lab --project-ref uttzuegoegquowakyfoh --use-api\n\`\`\`\n\n`+
`Never pass \`--no-verify-jwt\`; never deploy the legacy v18 function name. The commands are prepared only and were not run. The current worker DB URL validator pins \`db.uttzuegoegquowakyfoh.supabase.co:5432\`, not Session Pooler; reconcile/validate this endpoint before deployment because the tested technical logins were confirmed over Session Pooler IPv4.\n\n`+
`Configure only the documented LAB secrets through the approved secret manager/UI: \`SUPABASE_URL\`, \`SUPABASE_PUBLISHABLE_KEYS\`, \`MULTIPLAN_STAGE7_R5_ASSERTION_KID\`, \`MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64\`, canonical DB/original-context/version settings, checkpoint DB/seeds/window settings. Keep both enable flags off by default; use a UTC window no longer than 10 minutes for any authorized test. The HTTP code requires the same bearer to reach Auth \`/auth/v1/user\` and \`/rest/v1/plan_runs\`; server identity is derived from Auth, then transaction-bound HMAC binds actor/run/attempt/audience/scope/txid/expiry/nonce. Browser claims are not trusted.\n\n`+
`## Acceptance matrix\n\n`+
`Use two pre-authorized synthetic LAB teachers A/B, existing owned run IDs, and no AI providers. Verify: valid/expired/invalid JWT; A own run and B own run; A-to-B cross-owner indistinguishable denial; RLS ownership read uses the same bearer as Auth; exact effective SQL login/executor; zero direct table grants; TLS certificate and hostname validation; HMAC replay/expiry/scope/run/attempt rejection; canonical context hash/version; full bundle stays inside the server boundary; PENDING/UNKNOWN returns BLOCKED and never authorizes resend; checkpoint request IDs/revision/hash/fencing; no logs contain payload/token/key.\n`+
`Validate each restricted SQL login separately through the LAB Session Pooler IPv4 endpoint using \`sslmode=verify-full\` and CA verification. Prompt for passwords interactively; do not put them in URL arguments or logs. Check \`session_user\`, \`current_user\`, \`pg_has_role(...,'SET')\`, exact 3/5 RPC EXECUTE counts, zero direct table privileges, no owner or cross-executor SET option. The Edge worker currently uses a direct DB hostname, so do not claim pooler validation proves Edge connectivity.\n\n`+
`## Rollback\n\n`+
`Immediately set canonical and checkpoint enable secrets to disabled/remove their short-lived window; verify both endpoints return their disabled 404 with no DB call. Remove only the two new candidate functions if rollback is approved:\n\n`+
`\`\`\`powershell\nsupabase functions delete multiplan-stage7-checkpoint-harness-r5-lab --project-ref uttzuegoegquowakyfoh\nsupabase functions delete multiplan-stage7-worker-canonical-r5-lab --project-ref uttzuegoegquowakyfoh\n\`\`\`\n\n`+
`Do not delete/replace v18. V2 is additive and no reviewed downgrade migration is supplied; rollback disables access and preserves evidence. SQL downgrade/data removal requires a separate reviewed and authorized operation. Run the read-only role/catalog audit after disablement.\n`;

await writeFile(join(packageDir, 'README.md'), `# MULTIPLAN Stage 7 R5 LAB review candidate\n\nReview-only package built from the current local tree. It includes the exact local PostgreSQL integration test/source closure plus the V2 migration and isolated Edge worker candidates. It is not a deployment authorization or proof of real Supabase Auth.\n\nV2 migration SHA-256: \`${migrationSha}\`. Final6 dependency SHA-256: \`${final6Sha}\`.\n\nThe two Edge candidates are supplementary deployment candidates; they did not execute in the PostgreSQL Node E2E that earned INTEGRATION_LOCAL_PASS. See \`docs/stage7-r5-lab-acceptance-20261125.md\` for the gates and explicit blockers.\n`);
await writeFile(join(packageDir, 'docs/stage7-r5-integration-local-pass-20261125.md'), e2e);
await writeFile(join(packageDir, 'docs/stage7-r5-seven-skips-20261125.md'), skip);
const finalRunbook = runbook
  .replace('2. From an operator shell with the LAB database URL held only in a protected environment variable and TLS verification enabled (use the LAB Session Pooler IPv4 host, `sslmode=verify-full`, and the trusted CA file):', '2. For the already-installed R5 baseline, run the V2-specific read-only preflight below. Do not reuse the initial-R5 preflight for this upgrade.')
  .replace('.\\artifacts\\stage7-r5\\preflight-readonly.sql', '.\\preflight-v2-readonly.sql')
  .replace('This original preflight describes initial R5 provisioning. For V2, additionally verify the installed final6 marker and exact function/role catalog from `audit-final.sql`; the migration\'s own V2 preconditions run inside its transaction and abort on mismatch. Never treat a read-only preflight as proof of migration success.', 'The preflight checks the LAB final6 marker, RLS, exact 3/5 RPC grants and V2 absence. The migration repeats critical checks in its transaction. Never treat a read-only preflight as proof of migration success.')
  .replace('## Acceptance matrix\n\n', `## Validate the two restricted DB logins (no password in command line)\n\n`+
`Repeat once per technical login. The password is entered at the interactive prompt and must not be put in PGPASSWORD, a URL, command history or logs. Set the actual LAB Session Pooler IPv4 hostname and trusted CA path in the current PowerShell process only.\n\n`+
`\`\`\`powershell\n$env:PGSSLMODE = 'verify-full'\n$env:STAGE7_LAB_POOLER_HOST = '<LAB IPv4 Session Pooler hostname>'\n$env:STAGE7_LAB_CA_FILE = '<trusted CA PEM path>'\n$env:STAGE7_R5_LOGIN = 'multiplan_stage7_isolated_login'\npsql "host=$env:STAGE7_LAB_POOLER_HOST port=5432 dbname=postgres user=$env:STAGE7_R5_LOGIN sslmode=verify-full sslrootcert=$env:STAGE7_LAB_CA_FILE" -W -v ON_ERROR_STOP=1 -c "select session_user,current_user,(select ssl from pg_stat_ssl where pid=pg_backend_pid()) as tls_verified; begin; set local role multiplan_recovery_canonical_executor; select session_user,current_user,has_table_privilege(current_user,'multiplan_recovery_isolated.attempts','SELECT') as direct_table_read; rollback;"\n$env:STAGE7_R5_LOGIN = 'multiplan_stage7_checkpoint_login'\npsql "host=$env:STAGE7_LAB_POOLER_HOST port=5432 dbname=postgres user=$env:STAGE7_R5_LOGIN sslmode=verify-full sslrootcert=$env:STAGE7_LAB_CA_FILE" -W -v ON_ERROR_STOP=1 -c "select session_user,current_user,(select ssl from pg_stat_ssl where pid=pg_backend_pid()) as tls_verified; begin; set local role multiplan_recovery_checkpoint_executor; select session_user,current_user,has_table_privilege(current_user,'multiplan_recovery_isolated.attempts','SELECT') as direct_table_read; rollback;"\n\`\`\`\n\n`+
`Require TLS true, expected login, expected executor and direct_table_read false. This verifies connection, TLS and SET ROLE only; identity authorization must come from verified Auth plus the transaction-bound HMAC, never manually set request.jwt.claim.* values. The worker source currently pins a direct database hostname rather than this pooler endpoint, so these commands do not prove Edge worker connectivity.\n\n`+
`## Private bundle boundary\n\n`+
`The HTTP canonical candidate calls and validates read_bundle but returns only run/attempt IDs, revision, hashes and unresolved summaries; it does not return canonical/checkpoint payload. That protects the browser boundary. It also means there is not yet a deployed server-to-server handoff of the complete bundle into experimental-private-resume. Remote checks with these two functions can validate Auth/RLS/storage primitives, but cannot claim remote end-to-end pipeline resume.\n\n`+
`## Acceptance matrix\n\n`);
await writeFile(join(packageDir, 'docs/stage7-r5-lab-acceptance-20261125.md'), finalRunbook);
await writeFile(join(packageDir, 'supabase/config.toml'), `[functions.multiplan-stage7-worker-canonical-r5-lab]\nverify_jwt = true\n\n[functions.multiplan-stage7-checkpoint-harness-r5-lab]\nverify_jwt = true\n`);
await writeFile(join(packageDir, 'preflight-v2-readonly.sql'), `-- Stage7 R5 V2 preflight. Read-only; target must be MULTIPLAN-LAB, PostgreSQL 17.\nBEGIN READ ONLY;\nSET LOCAL search_path=pg_catalog;\nDO $$\nDECLARE schema_oid oid; owner_oid oid; canonical_count integer; checkpoint_count integer; table_count integer;\nBEGIN\n IF current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'R5_PREFLIGHT:POSTGRES_17_REQUIRED'; END IF;\n IF current_user<>'postgres' OR session_user<>'postgres' OR NOT (SELECT rolcreaterole FROM pg_roles WHERE rolname=session_user) THEN RAISE EXCEPTION 'R5_PREFLIGHT:AUTHORIZED_INSTALLER_REQUIRED'; END IF;\n SELECT n.oid,n.nspowner INTO schema_oid,owner_oid FROM pg_namespace n WHERE n.nspname='multiplan_recovery_isolated' AND obj_description(n.oid,'pg_namespace')='MULTIPLAN_STAGE7_ISOLATED:uttzuegoegquowakyfoh:6e9f447abbefa0dc34d9fabe85fe2036a732c8b5a2bf4c51776d048cf58f2f02';\n IF schema_oid IS NULL OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=owner_oid AND rolname='multiplan_recovery_isolated_owner' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole) THEN RAISE EXCEPTION 'R5_PREFLIGHT:FINAL6_SCHEMA_MISMATCH'; END IF;\n IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='extensions' AND p.proname='hmac' AND p.proargtypes='17 17 25'::oidvector) THEN RAISE EXCEPTION 'R5_PREFLIGHT:HMAC_EXTENSION_MISSING'; END IF;\n IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid='public.plan_runs'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner)='postgres') THEN RAISE EXCEPTION 'R5_PREFLIGHT:PLAN_RUNS_BASELINE_MISMATCH'; END IF;\n IF to_regclass('multiplan_recovery_isolated.r5_identity_assertion_keys') IS NOT NULL OR to_regclass('multiplan_recovery_isolated.r5_identity_assertion_uses') IS NOT NULL OR to_regprocedure('multiplan_recovery_isolated.current_r5_identity_assertion()') IS NOT NULL THEN RAISE EXCEPTION 'R5_PREFLIGHT:V2_ALREADY_INSTALLED'; END IF;\n IF to_regrole('multiplan_stage7_r5_security_v2_installer') IS NOT NULL THEN RAISE EXCEPTION 'R5_PREFLIGHT:TEMP_ROLE_COLLISION'; END IF;\n IF NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=owner_oid AND m.member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option) THEN RAISE EXCEPTION 'R5_PREFLIGHT:INSTALLER_OWNER_BRIDGE_MISSING'; END IF;\n SELECT count(*) INTO canonical_count FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='multiplan_recovery_isolated' AND has_function_privilege('multiplan_recovery_canonical_executor',p.oid,'EXECUTE');\n SELECT count(*) INTO checkpoint_count FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='multiplan_recovery_isolated' AND has_function_privilege('multiplan_recovery_checkpoint_executor',p.oid,'EXECUTE');\n IF canonical_count<>3 OR checkpoint_count<>5 THEN RAISE EXCEPTION 'R5_PREFLIGHT:RPC_ALLOWLIST_DRIFT'; END IF;\n SELECT count(*) INTO table_count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='multiplan_recovery_isolated' AND c.relkind IN ('r','p') AND c.relrowsecurity AND c.relforcerowsecurity;\n IF table_count<>5 THEN RAISE EXCEPTION 'R5_PREFLIGHT:FORCED_RLS_DRIFT'; END IF;\n IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='multiplan_recovery_isolated' AND c.relkind IN ('r','p') AND (has_table_privilege('multiplan_recovery_canonical_executor',c.oid,'SELECT') OR has_table_privilege('multiplan_recovery_canonical_executor',c.oid,'INSERT') OR has_table_privilege('multiplan_recovery_checkpoint_executor',c.oid,'SELECT') OR has_table_privilege('multiplan_recovery_checkpoint_executor',c.oid,'INSERT'))) THEN RAISE EXCEPTION 'R5_PREFLIGHT:DIRECT_TABLE_PRIVILEGE'; END IF;\n IF EXISTS(SELECT 1 FROM multiplan_recovery_isolated.operations GROUP BY attempt_id,family,input_hash HAVING count(*)>1) THEN RAISE EXCEPTION 'R5_PREFLIGHT:DUPLICATE_OPERATION_RESERVATION'; END IF;\n RAISE NOTICE 'R5_V2_READONLY_PREFLIGHT_PASS';\nEND $$;\nROLLBACK;\n`);
await writeFile(join(packageDir, 'docs/stage7-r5-candidate-validation-20261125.md'), `# Current candidate validation\n\n- Node: R5 candidate/security tests 19/19 PASS.\n- Deno executable: 2.9.8.\n- Deno check attempt: FAIL before type-check, because the npm dependency \`npm:postgres@3.4.3\` was absent from Deno's node_modules/cache and \`--cached-only\` correctly prevented fetching it. No Deno tests ran in this final-package validation. No network/package install was attempted.\n- Node E2E: PostgreSQL 17.12, 364 total / 357 PASS / 0 FAIL / 7 SKIP; details in \`stage7-r5-seven-skips-20261125.md\`.\n- The Deno Edge candidates are not part of the E2E that earned INTEGRATION_LOCAL_PASS.\n`);

const outputFiles = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) await walk(abs);
    else outputFiles.push(relative(packageDir, abs).replaceAll('\\', '/'));
  }
}
await walk(packageDir);
const hashes = {};
for (const rel of outputFiles.sort()) {
  const bytes = await readFile(join(packageDir, rel));
  hashes[rel] = createHash('sha256').update(bytes).digest('hex');
}
const manifest = { package: 'MULTIPLAN_STAGE7_R5_LAB_REVIEW_CANDIDATE', manifest_version: 1, project_ref: 'uttzuegoegquowakyfoh', branch: 'consolidation-single-app-r1', integration_pass_head: 'b3c6889', v2_migration_sha256: migrationSha, final6_dependency_sha256: final6Sha, file_count: Object.keys(hashes).length, files: hashes };
await writeFile(join(packageDir, 'MANIFEST.sha256.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ packageDir, file_count: manifest.file_count, v2_migration_sha256: migrationSha, final6_dependency_sha256: final6Sha }, null, 2));
