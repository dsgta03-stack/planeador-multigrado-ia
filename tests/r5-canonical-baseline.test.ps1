$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\scripts\stage7-r5\Invoke-R5ManagementWindow.ps1') -LibraryOnly

$script:checks = 0
function Assert-Case($condition,[string]$name) {
  if (-not $condition) { throw "FAIL=$name" }
  $script:checks++
  Write-Host "PASS=$name"
}

$scratch = Join-Path $env:TEMP ('multiplan-baseline-test-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($scratch)
$script:R5ProfileHome = $scratch
$script:R5BackupPath = Join-Path $scratch 'legacy.dpapi'
$script:R5JournalPath = Join-Path $scratch 'journal.dpapi'
$script:mockFiles = @{}
$script:history = [Collections.Generic.List[object]]::new()
$script:versionsJson = '{"canonical_store":"POSTGRES_CANONICAL_V1"}'
$script:codeVersion = $script:R5ApprovedCanonicalVersion
$script:legacyDigest = 'f' * 64
$script:remote = @{ Unrelated=(Get-R5Sha256Hex 'test synthetic') }
$script:visible = $true
$script:checkpoints = 0
$script:conflictingRefresh = $false
$script:readCount = 0
$script:readOnlyEndpointDenied = $false
$script:mockDnsFailures = 0
foreach ($name in $script:R5ActivationGates) { $script:remote[$name] = Get-R5Sha256Hex '0' }
$script:remote[$script:R5VersionsName] = Get-R5Sha256Hex $script:versionsJson
$script:remote[$script:R5CanonicalName] = Get-R5Sha256Hex $script:legacyDigest

function Get-R5LiveCanonicalVersion { return $script:codeVersion }
function Get-R5VerifiedVersionsRestoreCandidate { return [pscustomobject]@{Value=$script:versionsJson} }
function Test-R5NoActiveLocalWindowProcess { return $true }
function Read-R5BaselineRecord { return [pscustomobject]@{entries=@([pscustomobject]@{name=$script:R5CanonicalName;present=$true;value=$script:legacyDigest})} }
function Save-R5ReconciliationFingerprintSnapshot([hashtable]$Remote) {
  $script:history.Add('DPAPI_EVIDENCE')
  return 'synthetic-evidence.dpapi'
}
function New-R5PrivateEncryptedFile([string]$Path,[string]$PlainText) {
  $script:mockFiles[$Path] = $PlainText
  [IO.File]::WriteAllText($Path,'synthetic ciphertext marker')
}
function Read-R5PrivateEncryptedFile([string]$Path) { return $script:mockFiles[$Path] }
function Get-R5RemoteSecrets {
  $script:readCount++
  $script:history.Add('GET')
  if ($script:mockDnsFailures -gt 0) { $script:mockDnsFailures--; throw 'R5_MGMT_DNS_FAILURE' }
  $result = $script:remote.Clone()
  if ($script:conflictingRefresh -and $script:readCount -eq 2) { $result[$script:R5ActivationGates[0]] = Get-R5Sha256Hex '1' }
  return $result
}
function Invoke-R5ManagementApi([string]$Method,[string]$Path,[string]$Body) {
  if ($Path -like '*/database/query*') {
    $query = ConvertFrom-Json -InputObject $Body
    if ($query.query -cne $script:R5BaselineQuery) { throw 'UNEXPECTED_TEST_QUERY' }
    if ($Path -ceq '/v1/projects/uttzuegoegquowakyfoh/database/query/read-only' -and $script:readOnlyEndpointDenied) {
      throw 'R5_BASELINE_DATABASE_READ_PERMISSION_REQUIRED'
    }
    if ($Path -ceq '/v1/projects/uttzuegoegquowakyfoh/database/query' -and $query.read_only -ne $true) { throw 'UNEXPECTED_TEST_QUERY_MODE' }
    $script:history.Add('SELECT')
    $rows = @(@{full_visibility=$script:visible; contexts=0; attempts=0; checkpoints=$script:checkpoints; operations=0})
    return [pscustomobject]@{Status=200;Content=(ConvertTo-Json -InputObject $rows -Compress)}
  }
  if ($Path -cne '/v1/projects/uttzuegoegquowakyfoh/secrets') { throw 'UNEXPECTED_TEST_TARGET' }
  $items = @(ConvertFrom-Json -InputObject $Body)
  if ($items.Count -eq 1 -and $items[0] -is [array]) { $items = @($items[0]) }
  $script:history.Add($Method)
  if ($Method -ceq 'POST') { foreach ($item in $items) { $script:remote[$item.name] = Get-R5Sha256Hex $item.value } }
  elseif ($Method -ceq 'DELETE') { foreach ($name in $items) { [void]$script:remote.Remove($name) } }
  else { throw 'UNEXPECTED_TEST_METHOD' }
  return [pscustomobject]@{Status=200}
}

try {
  [IO.File]::WriteAllText($script:R5BackupPath,'synthetic historical ciphertext')
  foreach ($blocked in @('checkpoint','visibility','race')) {
    $script:checkpoints = [int]($blocked -eq 'checkpoint')
    $script:visible = $blocked -ne 'visibility'
    $script:conflictingRefresh = $blocked -eq 'race'
    $script:history.Clear()
    $script:readCount = 0
    $rejected = $false
    try { Invoke-R5CanonicalBaselineEstablishment } catch { $rejected = $_.Exception.Message -like 'R5_BASELINE_*' }
    Assert-Case ($rejected -and -not $script:history.Contains('POST') -and (Test-Path -LiteralPath $script:R5BackupPath)) "no-write-$blocked"
  }
  $script:conflictingRefresh = $false
  $script:history.Clear()
  Invoke-R5CanonicalBaselineEstablishment
  Assert-Case (($script:history -join ',') -ceq 'GET,DPAPI_EVIDENCE,SELECT,GET,POST,GET') 'dependency-and-gate-refresh-precede-the-single-write'
  $archive = Join-Path $scratch 'management-window-baseline-historical.dpapi'
  Assert-Case (([IO.File]::ReadAllText($archive) -ceq 'synthetic historical ciphertext') -and -not (Test-Path -LiteralPath $script:R5BackupPath)) 'history-archived-byte-for-byte-after-verification'
  $script:history.Clear()
  Invoke-R5CanonicalBaselineEstablishment
  Assert-Case (-not $script:history.Contains('POST')) 'new-baseline-rerun-does-not-write'
  $script:readOnlyEndpointDenied = $true
  $script:history.Clear()
  Assert-R5CanonicalDependenciesAbsent
  Assert-Case (($script:history -join ',') -ceq 'SELECT') 'alternate-database-endpoint-requires-read-only'

  $window = [ordered]@{}
  foreach ($name in $script:R5InvalidTemporaryNames) { $window[$name] = 'synthetic ' + $name }
  Save-R5AdmissionJournal -Remote $script:remote -Values $window
  foreach ($name in $window.Keys) { $script:remote[$name] = Get-R5Sha256Hex $window[$name] }
  $script:remote[$script:R5ActivationGates[0]] = Get-R5Sha256Hex '1'
  $foreign = $script:R5InvalidTemporaryNames[0]
  $script:remote[$foreign] = Get-R5Sha256Hex 'different window'
  $script:history.Clear()
  $rejected = $false
  try { Restore-R5ManagedAdmission } catch { $rejected = $_.Exception.Message -ceq 'R5_ADMISSION_FOREIGN_WINDOW' }
  Assert-Case ($rejected -and ($script:history -join ',') -ceq 'GET') 'foreign-window-is-not-closed-or-deleted'
  $script:remote[$foreign] = Get-R5Sha256Hex $window[$foreign]
  $script:history.Clear()
  $expectedVersions = $script:remote[$script:R5VersionsName]
  $expectedCode = $script:remote[$script:R5CanonicalName]
  $script:mockDnsFailures = 1
  Restore-R5ManagedAdmission
  Assert-Case (($script:history -join ',') -ceq 'GET,GET,POST,GET,DELETE,GET') 'close-retries-transient-dns-before-proven-close-and-deletion'
  Assert-Case (($script:remote[$script:R5CanonicalName] -ceq $expectedCode) -and ($script:remote[$script:R5VersionsName] -ceq $expectedVersions) -and -not (Test-Path -LiteralPath $script:R5JournalPath)) 'close-preserves-versions-and-archives-journal'
  Save-R5AdmissionJournal -Remote $script:remote -Values $window
  Restore-R5ManagedAdmission
  Assert-Case ($script:R5RestoreSucceeded -and -not (Test-Path -LiteralPath $script:R5JournalPath)) 'can-stage-again-and-reconcile-unapplied-window'

  . (Join-Path $PSScriptRoot '..\scripts\stage7-r5\Invoke-Controlled-LabR5Window.ps1') -DotSourceOnly
  $script:windowVerifiedPath = Join-Path $scratch 'probe-proof.json'
  $now = [DateTime]::UtcNow
  $start = $now.AddTicks(-($now.Ticks % [TimeSpan]::TicksPerMillisecond)).AddSeconds(-30)
  $end = $start.AddMinutes(8)
  $runId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  $proof = @{initialization_id=$runId;starts_at=$start.ToString('o');expires_at=$end.ToString('o');verified_at=$now.AddSeconds(-1).ToString('o')}
  [IO.File]::WriteAllText($script:windowVerifiedPath,(ConvertTo-Json -InputObject $proof -Compress))
  Assert-Case (Test-R5WindowProbePassed -RunId $runId -StartsAt $start -ExpiresAt $end) 'powershell-accepts-proof-for-current-utc-window'
  Assert-Case (-not (Test-R5WindowProbePassed -RunId $runId -StartsAt $start.AddMinutes(8) -ExpiresAt $end.AddMinutes(8))) 'powershell-rejects-stale-proof-for-same-run'
  Write-Host "R5_CANONICAL_BASELINE_TESTS=$script:checks/$script:checks PASS"
} finally {
  Get-ChildItem -LiteralPath $scratch -File | Remove-Item -Force
  Remove-Item -LiteralPath $scratch -Force
}
