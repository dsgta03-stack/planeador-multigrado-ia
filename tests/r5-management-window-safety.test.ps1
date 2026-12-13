$ErrorActionPreference = 'Stop'
$root = 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$scriptPath = Join-Path $root 'scripts\stage7-r5\Invoke-R5ManagementWindow.ps1'
. $scriptPath -LibraryOnly

$passed=0
function Assert-Check([bool]$condition,[string]$name) {
  if (-not $condition) { throw ('ASSERTION_FAILED:'+$name) }
  $script:passed++
  Write-Output ('PASS='+$name)
}

$script:mockRemote=@{}
$script:mockCalls=[Collections.Generic.List[string]]::new()
function Invoke-R5ManagementApi {
  param([string]$Method,[string]$Path,[AllowNull()][string]$Body)
  if ($Path -cne '/v1/projects/uttzuegoegquowakyfoh/secrets') { throw 'MOCK_WRONG_PROJECT_OR_PATH' }
  $script:mockCalls.Add($Method)
  switch ($Method) {
    'GET' {
      $items=@($script:mockRemote.Keys | Sort-Object | ForEach-Object { [pscustomobject]@{name=$_;value=[string]$script:mockRemote[$_]} })
      return [pscustomobject]@{Status=200;Content=(ConvertTo-Json -InputObject $items -Depth 4 -Compress)}
    }
    'POST' {
      $postItems=ConvertFrom-Json -InputObject $Body -ErrorAction Stop
      foreach($item in $postItems) { $script:mockRemote[[string]$item.name]=[string]$item.value }
      return [pscustomobject]@{Status=200;Content='{}'}
    }
    'DELETE' {
      $deleteItems=ConvertFrom-Json -InputObject $Body -ErrorAction Stop
      foreach($name in $deleteItems) { [void]$script:mockRemote.Remove([string]$name) }
      return [pscustomobject]@{Status=200;Content='{}'}
    }
  }
}

$script:mockRemote=@{
  MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'
  MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'
  MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64='synthetic-unrelated-value-must-not-be-backed-up'
  Multiplan='synthetic-provider-value-must-not-be-backed-up'
}
$script:R5CurrentSecrets=$null
$script:R5WindowMode=$false
$script:R5BackupCreated=$false
$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-backup-test-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$listArgs=[string[]]@('secrets','list','--project-ref=uttzuegoegquowakyfoh')
$list=Invoke-R5ManagementAdapter -Arguments $listArgs
$joined=(@($list.Output | ForEach-Object {[string]$_}) -join "`n")
Assert-Check ($list.ExitCode -eq 0 -and $joined.Contains('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED')) 'readonly-adapter-lists-only-lab-names'
Assert-Check ($script:mockCalls.Count -eq 1 -and $script:mockCalls[0] -ceq 'GET') 'readonly-preflight-has-no-write-call'
Assert-Check (-not $joined.Contains('synthetic-provider-value') -and -not $joined.Contains('synthetic-unrelated-value')) 'secret-values-never-enter-adapter-output'
$script:R5ProjectRef='uttzuegoegquowakyfoh'
$script:R5ProductionRef='dvcrwzxznuqongutnifn'
$script:R5ManagementToken='synthetic-management-token-never-real'
$beforeReadOnlyCount=$script:mockCalls.Count
$readOnlyCount=Invoke-R5ManagementSecretsReadPreflight
Assert-Check ($readOnlyCount -eq 4 -and $script:mockCalls.Count -eq ($beforeReadOnlyCount+1) -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET') 'operator-readonly-preflight-uses-one-lab-get-and-reports-count-only'
$remoteSummary=Get-R5RemoteCurrentStateSummary
Assert-Check ($remoteSummary.Project -ceq 'uttzuegoegquowakyfoh' -and $remoteSummary.Gates.Contains('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED:PRESENT_CLOSED') -and $remoteSummary.Values -ceq 'NOT_DISPLAYED') 'remote-window-summary-reports-derived-lab-state-without-secret-values'
$remoteSummary=$null
Clear-R5ManagementToken

$openedGateRejected=$false
try { Test-R5SecretBaselineSafe @{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='1'} } catch { $openedGateRejected=$_.Exception.Message -ceq 'R5_MGMT_BASELINE_GATE_ALREADY_OPEN' }
Assert-Check $openedGateRejected 'preflight-refuses-pre-opened-initializer-gate'
$temporaryStateAccepted=$true
try { Test-R5SecretBaselineSafe @{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0';MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0';MULTIPLAN_PLAN_RUN_TEST_RUN_ID='synthetic'} } catch { $temporaryStateAccepted=$false }
Assert-Check $temporaryStateAccepted 'temporary-name-collision-is-preserved-by-exact-encrypted-baseline'
$activeWindowRejected=$false
try {
  $starts=[DateTimeOffset]::UtcNow.AddMinutes(-1).ToString('o')
  $expires=[DateTimeOffset]::UtcNow.AddMinutes(5).ToString('o')
  Test-R5SecretBaselineSafe @{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0';MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0';MULTIPLAN_PLAN_RUN_TEST_STARTS_AT=$starts;MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=$expires}
} catch { $activeWindowRejected=$_.Exception.Message -ceq 'R5_MGMT_EXISTING_WINDOW_ACTIVE_OR_SCHEDULED' }
Assert-Check $activeWindowRejected 'valid-current-or-scheduled-window-is-never-overwritten'
$wrongProjectRejected=$false
try { Assert-R5AdapterTarget ([string[]]@('secrets','list','--project-ref=dvcrwzxznuqongutnifn')) } catch { $wrongProjectRejected=$_.Exception.Message -ceq 'R5_MGMT_TARGET_PIN_FAILED' }
Assert-Check $wrongProjectRejected 'production-project-ref-is-rejected'

# Exercise the same-user DPAPI unprotect path with synthetic material only.
$oldTokenPath=$script:R5TokenPath
$script:R5TokenPath=Join-Path $env:TEMP ('r5-mgmt-token-test-'+[guid]::NewGuid().ToString('N')+'.dpapi')
try {
  New-R5PrivateEncryptedFile -Path $script:R5TokenPath -PlainText 'synthetic-management-token-never-real'
  Get-R5ManagementToken
  Assert-Check ($script:R5ManagementToken -ceq 'synthetic-management-token-never-real') 'same-user-dpapi-token-unprotect-path'
} finally {
  Clear-R5ManagementToken
  Remove-Item -LiteralPath $script:R5TokenPath -Force -ErrorAction SilentlyContinue
  $script:R5TokenPath=$oldTokenPath
}

# Windows PowerShell 5.1 Set-Content -Encoding UTF8 writes a UTF-8 BOM and
# terminates the line. Reproduce that exact on-disk format with synthetic
# DPAPI ciphertext; the management token itself is never read by this test.
$script:R5TokenPath=Join-Path $env:TEMP ('r5-mgmt-token-utf8-test-'+[guid]::NewGuid().ToString('N')+'.dpapi')
try {
  New-R5PrivateEncryptedFile -Path $script:R5TokenPath -PlainText 'synthetic-management-token-never-real'
  $testSecure=ConvertTo-SecureString -String 'synthetic-management-token-never-real' -AsPlainText -Force
  try { $testCipher=ConvertFrom-SecureString -SecureString $testSecure -ErrorAction Stop }
  finally { $testSecure.Dispose() }
  [IO.File]::WriteAllText($script:R5TokenPath,$testCipher+"`r`n",[Text.UTF8Encoding]::new($true))
  Get-R5ManagementToken
  Assert-Check ($script:R5ManagementToken -ceq 'synthetic-management-token-never-real') 'dpapi-reader-accepts-powershell-51-utf8-bom-and-crlf-file'
  Clear-R5ManagementToken

  [IO.File]::WriteAllText($script:R5TokenPath,('Z'+$testCipher),[Text.UTF8Encoding]::new($false))
  $malformedRejected=$false
  try { Get-R5ManagementToken } catch { $malformedRejected=$_.Exception.Message -ceq 'R5_MGMT_DPAPI_CIPHERTEXT_FORMAT_INVALID' }
  Assert-Check $malformedRejected 'dpapi-reader-rejects-malformed-ciphertext-with-sanitized-error'
  $testCipher=$null
} finally {
  Clear-R5ManagementToken
  Remove-Item -LiteralPath $script:R5TokenPath -Force -ErrorAction SilentlyContinue
  $script:R5TokenPath=$oldTokenPath
}

# Exercise the DPAPI baseline format with a synthetic LAB-only snapshot. The
# temporary file is encrypted under this test identity and removed afterward.
$cleanBaseline=@{
  MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'
  MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'
}
$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-baseline-'+[guid]::NewGuid().ToString('N')+'.dpapi')
try {
  Save-R5RemoteBaseline $cleanBaseline
  $cipher=[IO.File]::ReadAllText($script:R5BackupPath)
  Assert-Check (-not $cipher.Contains('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED') -and -not $cipher.Contains('"value":"0"')) 'baseline-file-is-dpapi-ciphertext'
  $acl=Get-Acl -LiteralPath $script:R5BackupPath
  Assert-Check ($acl.AreAccessRulesProtected -and $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -eq (Get-R5CurrentSid)) 'baseline-file-acl-restricted-to-current-user-and-system'

  $script:mockRemote=@{
  MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'
  MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'
  }
  $script:R5RestoreSucceeded=$false
  $script:cleanupOk=$false
$callsBeforeSafeRestore=$script:mockCalls.Count
Restore-R5RemoteBaseline
Assert-Check ($script:R5RestoreSucceeded -and $script:cleanupOk -and (Test-Path -LiteralPath $script:R5BackupPath)) 'restore-verifies-exact-original-secret-presence-and-values-and-retains-backup'
Assert-Check ($script:mockRemote.Count -eq 2 -and $script:mockRemote.MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED -ceq '0' -and $script:mockRemote.MULTIPLAN_R5_LAB_INITIALIZER_RELEASE -ceq '0') 'restore-retains-original-closed-gates'
Assert-Check (($script:mockCalls.Count - $callsBeforeSafeRestore) -eq 1 -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET') 'matching-restore-keeps-dpapi-backup-and-does-not-write'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

# Existing closed activation flags are not blindly overwritten: the manager
# captures their exact present/value state in a DPAPI baseline, permits the
# temporary window only from that baseline, then restores values and absence.
$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-existing-flags-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$script:mockRemote=@{
  MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'
  MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'
  MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='false'
  MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED='off'
  synthetic_unrelated='must-remain-untouched'
}
try {
  Test-R5SecretBaselineSafe $script:mockRemote
  Save-R5RemoteBaseline $script:mockRemote
  Assert-Check ($script:R5BackupCreated -and (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) 'preexisting-closed-flags-require-durable-encrypted-baseline'

  $script:mockRemote.MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='1'
  $script:mockRemote.MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED='1'
  $script:mockRemote.MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED='1'
  $inspection=Get-R5ReadOnlyBaselineInspection -Remote $script:mockRemote
  Assert-Check ($inspection.State -ceq 'RESTORE_PENDING') 'baseline-inspection-detects-temporary-difference-without-exposing-values'
  $inspection=$null

  $script:R5RestoreSucceeded=$false
  $script:cleanupOk=$false
  $script:mockRemote.MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='false'
  $script:mockRemote.MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED='off'
  [void]$script:mockRemote.Remove('MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')
  $callsBeforeRestore=$script:mockCalls.Count
  Restore-R5RemoteBaseline
  Assert-Check ($script:R5RestoreSucceeded -and $script:cleanupOk -and (Test-Path -LiteralPath $script:R5BackupPath)) 'temporary-flag-mutation-restores-verifies-and-retains-baseline'
  Assert-Check ($script:mockRemote.MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED -ceq 'false' -and $script:mockRemote.MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED -ceq 'off') 'preexisting-closed-flags-restore-exact-values'
  Assert-Check (-not $script:mockRemote.ContainsKey('MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')) 'originally-absent-ack-loss-flag-returns-to-absent'
  Assert-Check ($script:mockRemote.synthetic_unrelated -ceq 'must-remain-untouched') 'baseline-restore-does-not-touch-unrelated-secrets'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

$unsafeOpenGateRejected=$false
try { Test-R5SecretBaselineSafe @{MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='1'} } catch { $unsafeOpenGateRejected=$_.Exception.Message -ceq 'R5_MGMT_BASELINE_GATE_ALREADY_OPEN' }
Assert-Check $unsafeOpenGateRejected 'preexisting-open-worker-gate-is-not-captured-as-safe-baseline'
$activeGateDigest='6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b'
Assert-Check ((Get-R5StateLabel -Secrets @{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED=$activeGateDigest} -Name 'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED') -ceq 'PRESENT_OPEN') 'sha256-fingerprint-of-active-gate-is-never-misreported-closed'
$digestOpenGateRejected=$false
try { Assert-R5RemoteRestorePreconditions -Remote @{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED=$activeGateDigest} } catch { $digestOpenGateRejected=$_.Exception.Message -ceq 'R5_MGMT_RESTORE_BLOCKED_GATE_OPEN' }
Assert-Check $digestOpenGateRejected 'restore-preflight-recognizes-active-gate-fingerprint'
$noBaselineInspection=Get-R5ReadOnlyBaselineInspection -Remote @{}
Assert-Check ($noBaselineInspection.State -ceq 'NO_BASELINE') 'missing-baseline-is-explicitly-unclassified-not-treated-as-absent-flags'

# Read-only reconciliation reports per-name fingerprint correspondence while
# emitting no values and issuing only the pinned Management API GET.
$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-reconciliation-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$reconciliationEntries=@(foreach($name in $script:R5AllowNames) {
  if ($name -ceq 'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED') { [pscustomobject]@{name=$name;present=$true;value=('a'*64)} }
  elseif ($name -ceq 'MULTIPLAN_R5_LAB_INITIALIZER_RELEASE') { [pscustomobject]@{name=$name;present=$true;value=('b'*64)} }
  elseif ($name -ceq 'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED') { [pscustomobject]@{name=$name;present=$false;value=$null} }
  else { [pscustomobject]@{name=$name;present=$false;value=$null} }
})
$reconciliationRecord=[ordered]@{schema='MULTIPLAN_R5_REMOTE_BASELINE_V1';project_ref=$script:R5ProjectRef;captured_at=[DateTime]::UtcNow.ToString('o');entries=$reconciliationEntries}
try {
  New-R5PrivateEncryptedFile -Path $script:R5BackupPath -PlainText (ConvertTo-Json -InputObject $reconciliationRecord -Depth 8 -Compress)
  $script:mockRemote=@{
    MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED=('a'*64)
    MULTIPLAN_R5_LAB_INITIALIZER_RELEASE=('c'*64)
    MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='0'
  }
  $beforeReconciliationCalls=$script:mockCalls.Count
  $reconciliationOutput=(& { Invoke-R5BaselineReconciliationReadOnly } *>&1 | Out-String)
  Assert-Check ($reconciliationOutput.Contains('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED;BASELINE_CURRENT=FINGERPRINT_MATCH') -and $reconciliationOutput.Contains('MULTIPLAN_R5_LAB_INITIALIZER_RELEASE;BASELINE_CURRENT=FINGERPRINT_DIFFERENT') -and $reconciliationOutput.Contains('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED;BASELINE_CURRENT=PRESENT_ONLY_CURRENT')) 'readonly-reconciliation-classifies-match-difference-and-added-variable'
  Assert-Check (-not $reconciliationOutput.Contains(('a'*64)) -and -not $reconciliationOutput.Contains(('b'*64)) -and -not $reconciliationOutput.Contains(('c'*64)) -and $reconciliationOutput.Contains('R5_REMOTE_WRITES=NONE')) 'readonly-reconciliation-never-emits-fingerprints-or-values'
  Assert-Check (($script:mockCalls.Count-$beforeReconciliationCalls) -eq 1 -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET' -and (Test-Path -LiteralPath $script:R5BackupPath)) 'reconciliation-uses-only-read-and-retains-dpapi-baseline'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

$candidateScanRoot=Join-Path $env:TEMP ('r5-candidate-scan-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $candidateScanRoot | Out-Null
try {
  $syntheticCandidate='50000000-0000-4000-8000-000000000001'
  $candidateFile=Join-Path $candidateScanRoot 'recovery-note.md'
  [IO.File]::WriteAllText($candidateFile,('synthetic owner identifier: '+$syntheticCandidate),[Text.Encoding]::UTF8)
  $candidateBaseline=[pscustomobject]@{entries=@([pscustomobject]@{name='MULTIPLAN_PLAN_RUN_TEST_USER_ID';present=$true;value=(Get-R5Sha256Hex -Value $syntheticCandidate)})}
  $candidateMatches=@(Find-R5BaselineCandidateSources -Baseline $candidateBaseline -Remote @{} -RootPaths @($candidateScanRoot))
  Assert-Check ($candidateMatches.Count -eq 1 -and $candidateMatches[0].Variable -ceq 'MULTIPLAN_PLAN_RUN_TEST_USER_ID' -and $candidateMatches[0].Matches -ceq 'BASELINE' -and $candidateMatches[0].Source -ceq 'recovery-note.md') 'local-source-scan-finds-exact-baseline-candidate-without-returning-value'
  Assert-Check (-not ($candidateMatches[0].PSObject.Properties.Name -contains 'Candidate')) 'local-source-scan-result-has-no-candidate-secret-field'
} finally { Remove-Item -LiteralPath $candidateScanRoot -Recurse -Force -ErrorAction SilentlyContinue }

# A digest-only DPAPI payload is not a source of original secret values. It
# must remain intact, and restore must stop before even issuing a write.
$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-hash-only-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$digestEntries=@(foreach($name in $script:R5AllowNames) {
  if ($name -ceq 'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED') {
    [pscustomobject]@{name=$name;present=$true;value=('a'*64)}
  } else { [pscustomobject]@{name=$name;present=$false;value=$null} }
})
$digestRecord=[ordered]@{schema='MULTIPLAN_R5_REMOTE_BASELINE_V1';project_ref=$script:R5ProjectRef;captured_at=[DateTime]::UtcNow.ToString('o');entries=$digestEntries}
try {
  New-R5PrivateEncryptedFile -Path $script:R5BackupPath -PlainText (ConvertTo-Json -InputObject $digestRecord -Depth 8 -Compress)
  $script:mockRemote=@{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'}
  $beforeDigestRestoreCalls=$script:mockCalls.Count
  $hashOnlyRestoreRejected=$false
  try { Restore-R5RemoteBaseline } catch { $hashOnlyRestoreRejected=$_.Exception.Message -ceq 'R5_MGMT_BASELINE_HASH_ONLY_NOT_RESTORABLE' }
  Assert-Check ($hashOnlyRestoreRejected -and (Test-Path -LiteralPath $script:R5BackupPath)) 'digest-only-baseline-is-blocked-and-preserved'
  Assert-Check ($script:mockCalls.Count -eq $beforeDigestRestoreCalls) 'digest-only-baseline-blocks-before-remote-write-or-read'
  $remoteDigestInspection=Get-R5ReadOnlyBaselineInspection -Remote $script:mockRemote
  Assert-Check ($remoteDigestInspection.State -ceq 'RESTORE_BLOCKED_HASH_ONLY' -and $null -eq $remoteDigestInspection.Baseline) 'readonly-inspection-distinguishes-hash-only-from-restorable-pending'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-no-digest-snapshot-'+[guid]::NewGuid().ToString('N')+'.dpapi')
try {
  $snapshotFromManagementApiRejected=$false
  try { Save-R5RemoteBaseline @{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED=('c'*64)} }
  catch { $snapshotFromManagementApiRejected=$_.Exception.Message -ceq 'R5_MGMT_REMOTE_VALUES_HASH_ONLY_CANNOT_CREATE_RESTORABLE_BASELINE' }
  Assert-Check ($snapshotFromManagementApiRejected -and -not (Test-Path -LiteralPath $script:R5BackupPath)) 'hash-valued-management-response-cannot-be-saved-as-restorable-baseline'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

# Exact values can be restored from a real value-bearing baseline even when
# the Management API's current gate listing is fingerprint-shaped, provided
# the five gates are closed and both windows are verifiably absent/expired.
$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-exact-from-digest-state-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$script:mockRemote=@{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0';MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'}
try {
  Save-R5RemoteBaseline $script:mockRemote
  $sha=[Security.Cryptography.SHA256]::Create()
  try {
    $zeroDigest=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes('0')))).Replace('-','').ToLowerInvariant()
  } finally { $sha.Dispose() }
  $script:mockRemote.MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED=$zeroDigest
  $script:mockRemote.MULTIPLAN_R5_LAB_INITIALIZER_RELEASE=$zeroDigest
  $callsBeforeDigestStateRestore=$script:mockCalls.Count
  Restore-R5RemoteBaseline
  Assert-Check ($script:R5RestoreSucceeded -and (Test-R5RemoteValueMatchesExpected -RemoteValue $script:mockRemote.MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED -ExpectedValue '0') -and (Test-R5RemoteValueMatchesExpected -RemoteValue $script:mockRemote.MULTIPLAN_R5_LAB_INITIALIZER_RELEASE -ExpectedValue '0')) 'exact-value-baseline-matches-closed-fingerprint-gates'
  Assert-Check ($script:mockCalls.Count -gt $callsBeforeDigestStateRestore -and (Test-Path -LiteralPath $script:R5BackupPath)) 'exact-restoration-verifies-remotely-and-retains-dpapi-backup'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-expired-window-fingerprint-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$windowStart=[DateTimeOffset]::UtcNow.AddMinutes(-12).ToString('o')
$windowEnd=[DateTimeOffset]::UtcNow.AddMinutes(-7).ToString('o')
$script:mockRemote=@{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0';MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0';MULTIPLAN_PLAN_RUN_TEST_STARTS_AT=$windowStart;MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=$windowEnd}
try {
  Save-R5RemoteBaseline $script:mockRemote
  $script:mockRemote.MULTIPLAN_PLAN_RUN_TEST_STARTS_AT=Get-R5Sha256Hex -Value $windowStart
  $script:mockRemote.MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=Get-R5Sha256Hex -Value $windowEnd
  $callsBeforeExpiredWindowCheck=$script:mockCalls.Count
  Restore-R5RemoteBaseline
  Assert-Check ($script:R5RestoreSucceeded -and (Test-Path -LiteralPath $script:R5BackupPath)) 'expired-window-is-verified-by-matching-management-api-fingerprints'
  Assert-Check (($script:mockCalls.Count - $callsBeforeExpiredWindowCheck) -eq 1 -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET') 'matching-expired-window-fingerprint-requires-read-only-verification'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-window-fingerprint-mismatch-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$script:mockRemote=@{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0';MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0';MULTIPLAN_PLAN_RUN_TEST_STARTS_AT=$windowStart;MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=$windowEnd}
try {
  Save-R5RemoteBaseline $script:mockRemote
  $script:mockRemote.MULTIPLAN_PLAN_RUN_TEST_STARTS_AT=Get-R5Sha256Hex -Value $windowStart
  $script:mockRemote.MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=Get-R5Sha256Hex -Value ([DateTimeOffset]::UtcNow.AddMinutes(5).ToString('o'))
  $callsBeforeWindowMismatch=$script:mockCalls.Count
  $windowFingerprintMismatchRejected=$false
  try { Restore-R5RemoteBaseline } catch { $windowFingerprintMismatchRejected=$_.Exception.Message -ceq 'R5_MGMT_RESTORE_BLOCKED_WINDOW_STATE_UNVERIFIABLE' }
  Assert-Check ($windowFingerprintMismatchRejected -and (Test-Path -LiteralPath $script:R5BackupPath)) 'mismatched-window-fingerprint-blocks-restoration-and-keeps-backup'
  Assert-Check (($script:mockCalls.Count - $callsBeforeWindowMismatch) -eq 1 -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET') 'window-fingerprint-mismatch-does-not-write'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

# Any active or unverifiable window blocks all writes and preserves the exact
# encrypted baseline for later recovery.
$script:R5BackupPath=Join-Path $env:TEMP ('r5-management-active-window-block-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$script:mockRemote=@{MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0';MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'}
try {
  Save-R5RemoteBaseline $script:mockRemote
  $script:mockRemote.MULTIPLAN_PLAN_RUN_TEST_STARTS_AT=[DateTimeOffset]::UtcNow.AddMinutes(-1).ToString('o')
  $script:mockRemote.MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=[DateTimeOffset]::UtcNow.AddMinutes(5).ToString('o')
  $beforeActiveRestoreCalls=$script:mockCalls.Count
  $activeRestoreRejected=$false
  try { Restore-R5RemoteBaseline } catch { $activeRestoreRejected=$_.Exception.Message -ceq 'R5_MGMT_RESTORE_BLOCKED_WINDOW_ACTIVE_OR_SCHEDULED' }
  Assert-Check ($activeRestoreRejected -and (Test-Path -LiteralPath $script:R5BackupPath)) 'active-window-blocks-restore-and-retains-backup'
  Assert-Check ($script:mockCalls.Count -eq ($beforeActiveRestoreCalls+1) -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET') 'active-window-preflight-performs-read-only-get-before-any-write'
  [void]$script:mockRemote.Remove('MULTIPLAN_PLAN_RUN_TEST_STARTS_AT')
  $script:mockRemote.MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=('b'*64)
  $beforeUnknownWindowCalls=$script:mockCalls.Count
  $unknownWindowRejected=$false
  try { Restore-R5RemoteBaseline } catch { $unknownWindowRejected=$_.Exception.Message -ceq 'R5_MGMT_RESTORE_BLOCKED_WINDOW_STATE_UNVERIFIABLE' }
  Assert-Check ($unknownWindowRejected -and (Test-Path -LiteralPath $script:R5BackupPath)) 'unverifiable-window-blocks-restore-and-retains-backup'
  Assert-Check ($script:mockCalls.Count -eq ($beforeUnknownWindowCalls+1) -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET') 'unverifiable-window-check-is-read-only'
} finally { Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue }

$harness=Join-Path $root 'scripts\stage7-r5\Invoke-Controlled-LabR5Window.ps1'
$oldDotSource=$env:MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY
$env:MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY='1'
try { . $harness -DotSourceOnly } finally { [Environment]::SetEnvironmentVariable('MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY',$oldDotSource,'Process') }

# Regression: dot-sourcing the harness binds its own param() names in the
# caller's scope. The manager must dispatch from the immutable request captured
# before that import, not from the potentially rebound $OpenWindow variables.
$explicitOpenRequest=New-R5ManagementInvocationRequest -OpenWindow $true -InitializationId '0af9aeeb-9a8b-4b78-b7a6-b8b4deca8f27'
$OpenWindow=$false
$InitializationId=''
$script:capturedWindowDispatch=$null
Invoke-R5WindowRequest -Request $explicitOpenRequest -Invoker {
  param($open,$ackLoss,$initializationId)
  $script:capturedWindowDispatch=[pscustomobject]@{Open=[bool]$open;AckLoss=[bool]$ackLoss;InitializationId=[string]$initializationId}
}
Assert-Check ($script:capturedWindowDispatch.Open -and -not $script:capturedWindowDispatch.AckLoss -and $script:capturedWindowDispatch.InitializationId -ceq '0af9aeeb-9a8b-4b78-b7a6-b8b4deca8f27') 'explicit-open-and-initialization-id-survive-harness-param-rebinding'
Assert-Check ((Get-R5ManagementDispatchMode -Request $explicitOpenRequest) -ceq 'OPEN_WINDOW') 'explicit-open-selects-confirmed-window-dispatch'

$defaultReadOnlyRequest=New-R5ManagementInvocationRequest
$script:capturedWindowDispatch=$null
Invoke-R5WindowRequest -Request $defaultReadOnlyRequest -Invoker {
  param($open,$ackLoss,$initializationId)
  $script:capturedWindowDispatch=[pscustomobject]@{Open=[bool]$open;AckLoss=[bool]$ackLoss;InitializationId=[string]$initializationId}
}
Assert-Check ((Get-R5ManagementDispatchMode -Request $defaultReadOnlyRequest) -ceq 'READ_ONLY_PREFLIGHT' -and -not $script:capturedWindowDispatch.Open -and -not $script:capturedWindowDispatch.AckLoss) 'default-dispatch-remains-read-only-with-no-window-write-request'

$managerSource=[IO.File]::ReadAllText($scriptPath)
Assert-Check ($managerSource.Contains('Invoke-R5ManagementWindow -Request $script:R5InvocationRequest') -and $managerSource.Contains('Invoke-R5WindowRequest -Request $Request')) 'entrypoint-forwards-captured-request-to-window-manager'
$harnessSource=[IO.File]::ReadAllText($harness)
Assert-Check ($harnessSource.Contains('R5_REMOTE_CURRENT_STATE=') -and $harnessSource.Contains('R5_CONFIGURATION_PROPOSED=') -and $harnessSource.Contains('STATUS=NOT_APPLIED')) 'window-output-separates-remote-state-from-proposed-configuration'
$capturedWindowDispatch=$null
$explicitOpenRequest=$null
$defaultReadOnlyRequest=$null

$oldBaselinePath=$script:R5BackupPath
$oldWindowMode=$script:R5WindowMode
$oldBackupCreated=$script:R5BackupCreated
$oldManagerAdapter=$script:labCliAdapterMode
$oldBaselineAction=$script:labExistingGateBaselineAction
$script:R5BackupPath=Join-Path $env:TEMP ('r5-managed-gate-baseline-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$script:R5WindowMode=$true
$script:R5BackupCreated=$false
$script:labCliAdapterMode=$true
$script:mockRemote=@{
  MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'
  MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'
  MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='0'
  MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED='0'
}
try {
  $managedList=Invoke-R5ManagementAdapter -Arguments ([string[]]@('secrets','list','--project-ref=uttzuegoegquowakyfoh'))
  Assert-Check ($managedList.ExitCode -eq 0 -and $script:R5BackupCreated -and (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) 'window-read-captures-baseline-before-any-remote-write'
  $script:labExistingGateBaselineAction={ Test-R5WindowBaselineMatchesCurrentRemote }
  $gateNames=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  [void]$gateNames.Add('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED')
  [void]$gateNames.Add('MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED')
  Assert-Check (Test-R5ExistingGateBaseline -RemoteNames $gateNames) 'managed-window-permits-preexisting-gates-only-with-exact-closed-baseline'
  $script:mockRemote.MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='1'
  Assert-Check (-not (Test-R5ExistingGateBaseline -RemoteNames $gateNames)) 'managed-window-rejects-baseline-drift-before-any-new-window'
  $beforeOpenGateRestore=$script:mockCalls.Count
  $openGateRestoreRejected=$false
  try { Restore-R5RemoteBaseline } catch { $openGateRestoreRejected=$_.Exception.Message -ceq 'R5_MGMT_RESTORE_BLOCKED_GATE_OPEN' }
  Assert-Check ($openGateRestoreRejected -and (Test-Path -LiteralPath $script:R5BackupPath)) 'restore-refuses-open-gate-without-discarding-baseline'
  Assert-Check ($script:mockCalls.Count -eq ($beforeOpenGateRestore+1) -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET') 'open-gate-restore-preflight-is-read-only'
  $script:mockRemote.MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='false'
  Restore-R5RemoteBaseline
  Assert-Check ((Test-Path -LiteralPath $script:R5BackupPath) -and $script:mockRemote.MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED -ceq '0') 'managed-window-reconciles-closed-synthetic-pending-baseline-first-and-retains-backup'
} finally {
  Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue
  $script:R5BackupPath=$oldBaselinePath
  $script:R5WindowMode=$oldWindowMode
  $script:R5BackupCreated=$oldBackupCreated
  $script:labCliAdapterMode=$oldManagerAdapter
  $script:labExistingGateBaselineAction=$oldBaselineAction
}

# Reproduce the management script's nested function scope. The Management API
# adapter must handle the read-only secret-name request, and CLI-only commands
# must be rejected by the adapter without falling back to an executable.
function Invoke-ManagementAdapterNestedScopeTest {
  $callStart=$script:mockCalls.Count
  $oldAdapter=$script:labCliAdapter
  $oldAdapterMode=$script:labCliAdapterMode
  $oldCliPrefix=$script:cliPrefixArguments
  $oldProjectFlag=$script:projectFlag
  $oldLabRef=$script:labRef
  $script:labCliAdapterMode=$true
  $script:cliPrefixArguments=@()
  $script:projectFlag='--project-ref'
  $script:labRef='uttzuegoegquowakyfoh'
  $script:labCliAdapter={ param([string[]]$arguments) Invoke-R5ManagementAdapter -Arguments $arguments }
  try {
    $cliOnlyRejected=$false
    try { [void](Invoke-LabCli -Arguments ([string[]]@('--version'))) }
    catch { $cliOnlyRejected=$_.Exception.Message -ceq 'R5_MGMT_ADAPTER_COMMAND_NOT_ALLOWED' }
    $names=Get-LabSecretNames
    return [pscustomobject]@{CliOnlyRejected=$cliOnlyRejected;Names=$names;CallCount=($script:mockCalls.Count-$callStart);LastCall=$script:mockCalls[$script:mockCalls.Count-1]}
  } finally {
    $script:labCliAdapter=$oldAdapter
    $script:labCliAdapterMode=$oldAdapterMode
    $script:cliPrefixArguments=$oldCliPrefix
    $script:projectFlag=$oldProjectFlag
    $script:labRef=$oldLabRef
  }
}
$transportTest=Invoke-ManagementAdapterNestedScopeTest
Assert-Check $transportTest.CliOnlyRejected 'management-adapter-rejects-cli-only-command-without-process-fallback'
Assert-Check ($transportTest.Names -is [Collections.Generic.HashSet[string]] -and $transportTest.Names.Contains('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED')) 'management-api-readonly-secret-names-use-existing-adapter'
Assert-Check ($transportTest.CallCount -eq 1 -and $transportTest.LastCall -ceq 'GET') 'management-api-preflight-is-read-only'

$previousStage=$script:stage
$script:stage='LOCAL_PROFILE_PREFLIGHT'
$derivedCodeVersion=Get-R5CodeVersion
Assert-Check ($derivedCodeVersion -cmatch '^[a-f0-9]{64}$' -and $script:stage -ceq 'LOCAL_PROFILE_PREFLIGHT') 'successful-code-version-derivation-restores-caller-stage'

Assert-Check ((Get-R5ManagementApiFailureCode -Method GET -HttpStatus 401) -ceq 'R5_MGMT_TOKEN_INVALID_OR_EXPIRED') 'management-http-401-classified-as-authentication'
Assert-Check ((Get-R5ManagementApiFailureCode -Method GET -HttpStatus 403) -ceq 'R5_MGMT_SECRETS_READ_PERMISSION_DENIED') 'management-http-403-read-classified-as-permission'
Assert-Check ((Get-R5ManagementApiFailureCode -Method POST -HttpStatus 403) -ceq 'R5_MGMT_SECRETS_WRITE_PERMISSION_DENIED') 'management-http-403-write-classified-as-permission'
Assert-Check ((Get-R5ManagementApiFailureCode -Method GET -HttpStatus 404) -ceq 'R5_MGMT_API_ENDPOINT_OR_PROJECT_NOT_FOUND:GET_404') 'management-http-404-classified-with-method-and-status'
Assert-Check ((Get-R5ManagementApiFailureCode -Method GET -HttpStatus 0 -WebStatus 'NameResolutionFailure') -ceq 'R5_MGMT_DNS_FAILURE') 'management-dns-error-classified'
Assert-Check ((Get-R5ManagementApiFailureCode -Method GET -HttpStatus 0 -WebStatus 'TrustFailure') -ceq 'R5_MGMT_TLS_CERTIFICATE_FAILURE') 'management-tls-error-classified'
Assert-Check ((Get-R5ManagementApiFailureCode -Method GET -HttpStatus 0 -ExceptionType 'InvalidOperationException') -ceq 'R5_MGMT_REQUEST_FAILED:GET_InvalidOperationException') 'unexpected-management-error-keeps-sanitized-exception-type'

$script:labCliAdapter={ param([string[]]$arguments) throw 'R5_MGMT_SECRETS_WRITE_PERMISSION_DENIED' }
$script:labCliAdapterMode=$true
$permissionError=$null
try { Invoke-LabCli -Arguments ([string[]]@('secrets','set','--project-ref=uttzuegoegquowakyfoh')) } catch { $permissionError=$_.Exception.Message }
Assert-Check ($permissionError -ceq 'R5_MGMT_SECRETS_WRITE_PERMISSION_DENIED') 'management-api-permission-error-remains-specific'

# Controlled reconciliation: persist only fingerprints to a separate DPAPI
# evidence file, then validate the allowlisted operation against a synthetic
# LAB response. The Management API transport remains mocked; no remote write.
$script:mockCimProcesses=@()
function Get-CimInstance {
  [CmdletBinding()]
  param([string]$ClassName)
  return @($script:mockCimProcesses)
}
$processSelfPid=[Diagnostics.Process]::GetCurrentProcess().Id
$script:mockCimProcesses=@(
  [pscustomobject]@{ProcessId=$processSelfPid;ParentProcessId=45001;Name='powershell.exe';CommandLine='Invoke-R5ManagementWindow.ps1 -PrepareReconciliation'},
  [pscustomobject]@{ProcessId=45001;ParentProcessId=0;Name='powershell.exe';CommandLine='Invoke-R5ManagementWindow.ps1 -PrepareReconciliation'}
)
Assert-Check (Test-R5NoActiveLocalWindowProcess) 'process-preflight-excludes-current-process-and-its-launching-ancestors'
$script:mockCimProcesses+=,[pscustomobject]@{ProcessId=45002;ParentProcessId=0;Name='powershell.exe';CommandLine='Invoke-Controlled-LabR5Window.ps1 -Open'}
$activeProcessRejected=$false
try { [void](Test-R5NoActiveLocalWindowProcess) } catch { $activeProcessRejected=$_.Exception.Message -ceq 'R5_RECONCILIATION_ACTIVE_LOCAL_TEST_OR_WINDOW' }
Assert-Check $activeProcessRejected 'process-preflight-blocks-independent-active-r5-window-process'
$script:mockCimProcesses=$null
$oldReconciliationProfileHome=$script:R5ProfileHome
$oldReconciliationBackupPath=$script:R5BackupPath
$oldReconciliationRemote=$script:mockRemote
$reconciliationProfileHome=Join-Path $env:TEMP ('r5-reconciliation-profile-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $reconciliationProfileHome | Out-Null
$script:R5ProfileHome=$reconciliationProfileHome
$script:R5BackupPath=Join-Path $env:TEMP ('r5-reconciliation-source-'+[guid]::NewGuid().ToString('N')+'.dpapi')
$versionsFixture='{"contract":"synthetic-v1","curriculum":"synthetic-v2"}'
[IO.File]::WriteAllText((Join-Path $reconciliationProfileHome 'lab-profile.json'),(ConvertTo-Json -InputObject ([ordered]@{project_ref='uttzuegoegquowakyfoh';supabase_url='https://uttzuegoegquowakyfoh.supabase.co';versions_json=$versionsFixture}) -Compress),[Text.UTF8Encoding]::new($false))
$originalVersionsFingerprint=Get-R5Sha256Hex -Value $versionsFixture
$baselineItems=@(foreach($name in $script:R5AllowNames) {
  $candidate=if($name -in @('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED','MULTIPLAN_R5_LAB_INITIALIZER_RELEASE','MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED')){Get-R5Sha256Hex -Value '1'}
    elseif($name -ceq 'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED'){Get-R5Sha256Hex -Value '0'}
    elseif($name -ceq 'MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON'){$originalVersionsFingerprint}
    else{Get-R5Sha256Hex -Value ('synthetic-original-'+$name)}
  [pscustomobject]@{name=$name;present=$true;value=$candidate}
})
$syntheticBaseline=[ordered]@{schema='MULTIPLAN_R5_REMOTE_BASELINE_V1';project_ref='uttzuegoegquowakyfoh';captured_at=[DateTime]::UtcNow.ToString('o');entries=$baselineItems}
try {
  New-R5PrivateEncryptedFile -Path $script:R5BackupPath -PlainText (ConvertTo-Json -InputObject $syntheticBaseline -Depth 8 -Compress)
  $script:mockRemote=@{}
  foreach($entry in $baselineItems) {
    if($entry.name -in $script:R5ActivationGates){$script:mockRemote[[string]$entry.name]=Get-R5Sha256Hex -Value '0'}
    else{$script:mockRemote[[string]$entry.name]=Get-R5Sha256Hex -Value ([string]$entry.value)}
  }
  $script:mockRemote['Multiplan']=Get-R5Sha256Hex -Value 'synthetic-unrelated-provider-secret'
  $applyWithoutApprovalRejected=$false
  try { Invoke-R5ReconciliationApply -Approved $false } catch { $applyWithoutApprovalRejected=$_.Exception.Message -ceq 'R5_RECONCILIATION_EXPLICIT_APPROVAL_REQUIRED' }
  Assert-Check $applyWithoutApprovalRejected 'reconciliation-apply-requires-explicit-approval-token'

  $callsBeforePrepare=$script:mockCalls.Count
  $script:mockCimProcesses=@(
    [pscustomobject]@{ProcessId=$processSelfPid;ParentProcessId=45001;Name='powershell.exe';CommandLine='r5-management-window-safety.test.ps1'},
    [pscustomobject]@{ProcessId=45001;ParentProcessId=0;Name='powershell.exe';CommandLine='r5-management-window-safety.test.ps1'}
  )
  $preparedOutput=(& { Invoke-R5ReconciliationPreparation -ProfileHome $reconciliationProfileHome } *>&1 | Out-String)
  $snapshotPathMatch=[regex]::Match($preparedOutput,'(?m)^R5_RECONCILIATION_SNAPSHOT_FILE=(.+)$')
  $preparedSnapshotPath=if($snapshotPathMatch.Success){Join-Path $reconciliationProfileHome $snapshotPathMatch.Groups[1].Value.Trim()}else{''}
  Assert-Check ($preparedOutput.Contains('R5_RECONCILIATION_PREPARED=PASS;PROJECT=uttzuegoegquowakyfoh') -and $preparedOutput.Contains('REMOTE_WRITES=NONE')) 'reconciliation-preparation-is-lab-pinned-and-read-only'
  $preparedFiles=@(Get-ChildItem -LiteralPath $reconciliationProfileHome -Filter 'reconciliation-fingerprints-*.dpapi' -File -ErrorAction SilentlyContinue)
  Assert-Check (($script:mockCalls.Count-$callsBeforePrepare) -eq 1 -and $script:mockCalls[$script:mockCalls.Count-1] -ceq 'GET' -and (Test-Path -LiteralPath $preparedSnapshotPath -PathType Leaf) -and $preparedFiles.Count -eq 1) 'reconciliation-preparation-does-one-get-and-creates-protected-evidence'
  $snapshotPlain=Read-R5PrivateEncryptedFile -Path $preparedSnapshotPath
  try {
    $snapshot=ConvertFrom-Json -InputObject $snapshotPlain -ErrorAction Stop
    $sixEntries=@($snapshot.entries | Where-Object {$_.name -in $script:R5InvalidTemporaryNames})
    Assert-Check ($snapshot.schema -ceq 'MULTIPLAN_R5_RECONCILIATION_FINGERPRINT_SNAPSHOT_V1' -and $snapshot.purpose -ceq 'PRE_DELETE_RECONCILIATION_EVIDENCE_NOT_RESTORABLE' -and $sixEntries.Count -eq 6 -and @($snapshot.entries | Where-Object {$_.name -ceq 'Multiplan'}).Count -eq 1) 'snapshot-captures-target-presence-and-fingerprints-plus-other-name-baseline'
    Assert-Check (($snapshotPlain -notmatch [regex]::Escape('synthetic-unrelated-provider-secret')) -and ($snapshotPlain -notmatch [regex]::Escape([string]$script:mockRemote['Multiplan'])) -and @($snapshot.entries | Where-Object {$_.name -ceq 'MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'}).Count -eq 1) 'snapshot-contains-no-raw-value-and-includes-unchanged-code-version-fingerprint'
    $snapshot=$null
  } finally {$snapshotPlain=$null}

  $callsBeforeApply=$script:mockCalls.Count
  $appliedOutput=(& { Invoke-R5ReconciliationApply -Approved $true -ProfileHome $reconciliationProfileHome } *>&1 | Out-String)
  Assert-Check ($appliedOutput.Contains('R5_RECONCILIATION_APPLY=PASS') -and $appliedOutput.Contains('VERSIONS_JSON=RESTORED_EXACTLY') -and $appliedOutput.Contains('SIX_TEMPORARY_NAMES=ABSENT') -and $appliedOutput.Contains('FIVE_GATES=CLOSED') -and $appliedOutput.Contains('WINDOW=NOT_OPENED;GENERATION=NOT_RUN')) 'reconciliation-verifies-exact-changes-and-does-not-open-window'
  Assert-Check (($script:mockCalls.Count-$callsBeforeApply) -eq 4 -and $script:mockCalls[$callsBeforeApply] -ceq 'GET' -and $script:mockCalls[$callsBeforeApply+1] -ceq 'POST' -and $script:mockCalls[$callsBeforeApply+2] -ceq 'DELETE' -and $script:mockCalls[$callsBeforeApply+3] -ceq 'GET') 'reconciliation-order-is-read-snapshot-restore-delete-then-verify-get'
  Assert-Check ($script:mockRemote['MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON'] -ceq $versionsFixture -and $script:mockRemote['Multiplan'] -ceq (Get-R5Sha256Hex -Value 'synthetic-unrelated-provider-secret')) 'reconciliation-restores-exact-profile-value-and-preserves-unrelated-secret'
  Assert-Check (@($script:R5InvalidTemporaryNames | Where-Object {$script:mockRemote.ContainsKey($_)}).Count -eq 0 -and @($script:R5ActivationGates | Where-Object {-not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$script:mockRemote[$_]) -ExpectedValue '0')}).Count -eq 0) 'reconciliation-clears-only-six-and-keeps-all-five-gates-closed'
  Assert-Check ((Get-ChildItem -LiteralPath $reconciliationProfileHome -Filter 'reconciliation-fingerprints-*.dpapi' -File).Count -ge 2) 'reconciliation-retains-separate-encrypted-evidence-before-each-mutation-sequence'
} finally {
  Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $reconciliationProfileHome -Recurse -Force -ErrorAction SilentlyContinue
  $script:R5ProfileHome=$oldReconciliationProfileHome
  $script:R5BackupPath=$oldReconciliationBackupPath
  $script:mockRemote=$oldReconciliationRemote
  $script:mockCimProcesses=$null
}

Write-Output ("R5_MANAGEMENT_WINDOW_SAFETY_TESTS={0}/{0} PASS" -f $passed)
