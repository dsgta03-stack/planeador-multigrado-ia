import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../scripts/stage7-r5/provision-hmac-keys.ps1', import.meta.url), 'utf8');
const denoSource = await readFile(new URL('../scripts/stage7-r5/provision-key.ts', import.meta.url), 'utf8');

test('R5 provisioner verifies CLI confirmation support before secret writes', () => {
  const version = source.indexOf('SUPABASE_CLI_VERSION_NOT_VERIFIED');
  const help = source.indexOf('SUPABASE_SECRET_CONFIRMATION_FLAG_NOT_VERIFIED');
  const list = source.indexOf('secrets list');
  const remoteSet = source.indexOf('secrets set "--remote=$project"');
  assert.ok(version >= 0 && help > version && list > help && remoteSet > list);
  assert.match(source, /secrets set "--remote=\$project" --env-file \$secretFile --yes/);
  assert.match(source, /secretSetExit\s+-ne\s+0/);
});

test('R5 provisioner preserves both DPAPI keys before remote writes and never rotates ambiguous state', () => {
  const storedCoordinator = source.indexOf('Protect-R5Text $coordinatorText');
  const storedAssertion = source.indexOf('Protect-R5Text $assertionText');
  const remoteStart = source.indexOf('$remoteMayHaveChanged = $true');
  assert.ok(storedCoordinator >= 0 && storedAssertion >= 0 && remoteStart > storedCoordinator && remoteStart > storedAssertion);
  assert.match(source, /Unprotect-R5Text \$vaultPath/);
  assert.match(source, /Unprotect-R5Text \$assertionVaultPath/);
  assert.match(source, /R5_SECRET_NAME_ALREADY_EXISTS_REVIEW_REQUIRED/);
  assert.match(source, /R5_COORDINATOR_VAULT_INCOMPLETE/);
  assert.match(source, /ConvertTo-SecureString/);
  assert.match(source, /ZeroFreeBSTR/);
  assert.match(source, /MULTIPLAN-LAB-R5-Coordinator-Complete-20261125/);
  assert.doesNotMatch(source, /Join-Path \$env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Coordinator'\s*$/m);
});

test('R5 provisioner keeps secret values out of command arguments and repository paths', () => {
  assert.match(source, /secrets set "--remote=\$project" --env-file \$secretFile --yes/);
  assert.doesNotMatch(source, /secrets set[^\r\n]*(?:ASSERTION_KEY_B64|COORDINATOR_KEY_B64)=/);
  assert.match(source, /edge-secrets\.env/);
  assert.match(source, /ConvertFrom-SecureString/);
  assert.match(source, /finally\s*\{[\s\S]*?Remove-Item -LiteralPath \$tempRoot/);
  assert.match(source, /--allow-env=STAGE7_R5_PROVISION_DB_URL,STAGE7_R5_EXPECTED_POOLER_HOST,STAGE7_R5_CA_FILE/);
  assert.doesNotMatch(source, /--allow-env(?:\s|`)/);
});

test('database state is checked before remote secrets and only an exact saved key can reconcile an existing row', () => {
  assert.match(source, /Invoke-R5DatabaseKeyCheck '--check-empty'/);
  assert.match(source, /Invoke-R5DatabaseKeyCheck '--check-key' \$secretFile/);
  assert.ok(source.indexOf("Invoke-R5DatabaseKeyCheck '--check-key'") < source.indexOf('$remoteMayHaveChanged = $true'));
  assert.match(denoSource, /mode==='--check-empty'/);
  assert.match(denoSource, /mode==='--check-key'/);
  assert.match(denoSource, /hmac_secret=decode\(\$\{secretHex\},'hex'\)/);
  assert.match(denoSource, /existing\.length!==1\|\|matching\.length!==1/);
  assert.match(denoSource, /\['--check-empty','--check-key','--provision'\]\.includes\(mode\)/);
  assert.match(denoSource, /provision_r5_identity_assertion_key/);
});
