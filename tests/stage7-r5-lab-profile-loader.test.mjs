import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const loader = readFileSync(new URL('../scripts/stage7-r5/load-lab-profile.ps1', import.meta.url), 'utf8');

test('LAB profile loader is pinned to LAB and the restricted IPv4 checkpoint login with verify-full', () => {
  assert.match(loader, /uttzuegoegquowakyfoh\.supabase\.co/);
  assert.match(loader, /aws-1-us-east-1\.pooler\.supabase\.com/);
  assert.match(loader, /multiplan_stage7_checkpoint_login\.uttzuegoegquowakyfoh/);
  assert.match(loader, /sslmode=verify-full/);
  assert.match(loader, /NotBefore\.ToUniversalTime/);
  assert.match(loader, /NotAfter\.ToUniversalTime/);
  assert.match(loader, /plan-project-blueprint-v1-shadow/);
  assert.match(loader, /POSTGRES_CANONICAL_V1/);
  assert.match(loader, /MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64/);
  assert.match(loader, /R5_LAB_SHADOW_KEY_INVALID_OR_REUSED/);
});

test('DPAPI material is loaded from the protected vault in memory and process variables are restored', () => {
  assert.match(loader, /ConvertTo-SecureString -String \$encrypted/);
  assert.match(loader, /SecureStringToBSTR/);
  assert.match(loader, /ZeroFreeBSTR/);
  assert.match(loader, /SetEnvironmentVariable\(\$name, \$saved\[\$name\], 'Process'\)/);
  assert.match(loader, /R5_DPAPI_KEYS_RECOVERED_IN_MEMORY=PASS/);
  assert.match(loader, /R5_DPAPI_VAULT_ACL=PASS/);
  assert.match(loader, /shadow-coordinator-key\.dpapi/);
  assert.match(loader, /Assert-R5VaultAcl -Path \$shadowPath -Directory \$false/);
  assert.match(loader, /Read-R5DpapiText -Path \$shadowPath/);
  assert.match(loader, /SetEnvironmentVariable\('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64', \$shadowText, 'Process'\)/);
  assert.match(loader, /ZeroFreeBSTR\(\$shadowPtr\)/);
});

test('loader never writes credentials or persistent environment scopes and does not enable R5', () => {
  assert.doesNotMatch(loader, /WriteAllText|Set-Content|Add-Content|Out-File|Export-Clixml|SetEnvironmentVariable\([^\n]*'User'|SetEnvironmentVariable\([^\n]*'Machine'/);
  assert.doesNotMatch(loader, /Set-ExecutionPolicy|-ExecutionPolicy\s+(?:Bypass|Unrestricted)/i);
  assert.match(loader, /MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED/);
  assert.match(loader, /MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED/);
  assert.match(loader, /if \(\$Start\)[\s\S]*?& \$startScript/);
  assert.doesNotMatch(loader, /& \$startScript\s+-EnableR5ForAuthorizedLabTest/);
  const outputLines = loader.split(/\r?\n/).filter(line => /^\s*Write-Output/.test(line));
  for (const line of outputLines) {
    assert.doesNotMatch(line, /Write-Output\s+\$(?:coordinatorText|assertionText|checkpointUrl|token|publishableKey)\b/i);
    assert.doesNotMatch(line, /\+\s*\$(?:coordinatorText|assertionText|checkpointUrl|token|publishableKey)\b/i);
  }
});

test('R5 profile no longer requires a generic Shadow bearer token or identity', () => {
  for (const name of [
    'MULTIPLAN_STAGE7_R5_VERSIONS_JSON',
    'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL',
    'MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT',
  ]) assert.ok(loader.includes(name));
  assert.match(loader, /MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64/);
  assert.doesNotMatch(loader, /MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_(?:TOKEN|IDENTITY)/);
  assert.match(loader, /R5_LAB_PROFILE_MISSING=/);
  assert.doesNotMatch(loader, /CredentialManager|cmdkey|Get-StoredCredential|WindowsCredential/);
});
