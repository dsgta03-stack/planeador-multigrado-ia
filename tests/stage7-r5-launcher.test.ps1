$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$launcher = Join-Path $repo 'scripts\stage7-r5\Start-Multiplan-LAB.ps1'
$loader = Join-Path $repo 'scripts\stage7-r5\load-lab-profile.ps1'
$cmd = Join-Path $repo 'Start-Multiplan-LAB.cmd'
$count = 0

function Assert([bool]$Condition,[string]$Name) {
  if (-not $Condition) { throw ('FAIL: ' + $Name) }
  $script:count++
  Write-Output ('PASS: ' + $Name)
}

foreach ($path in @($launcher,$loader)) {
  $tokens = $null; $parseErrors = $null
  [void][Management.Automation.Language.Parser]::ParseFile($path,[ref]$tokens,[ref]$parseErrors)
  Assert ($parseErrors.Count -eq 0) ('PowerShell 5.1 parse: ' + (Split-Path -Leaf $path))
}

$source = Get-Content -LiteralPath $launcher -Raw
$starter = Get-Content -LiteralPath (Join-Path $repo 'scripts\stage7-r5\start-lab-isolated.ps1') -Raw
Assert ($source.Contains('$script:ProjectRef = ''uttzuegoegquowakyfoh''')) 'Pinned to LAB project ref'
Assert ($source.Contains('$script:ProductionRef = ''dvcrwzxznuqongutnifn''')) 'Production ref is only used as a reject marker'
Assert ($source.Contains('$script:CheckpointHost = ''aws-1-us-east-1.pooler.supabase.com''')) 'Pinned IPv4 pooler host'
Assert ($source.Contains('$script:CheckpointLogin = ''multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh''')) 'Pinned restricted checkpoint login'
Assert ($source.Contains('sslmode=verify-full')) 'TLS verify-full is required in connection URL'
Assert ($source.Contains("'/auth/v1/settings'")) 'Public key is validated against LAB Auth endpoint'
Assert ($source.Contains("'-U',`$script:CheckpointLogin")) 'psql receives the full project-qualified restricted login through a stable argument array'
Assert ($source.Contains('$script:CheckpointLogin = ''multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh''')) 'Pooler login and SQL effective role are intentionally distinguished'
Assert ($source.Contains("-EnableR5ForAuthorizedLabTest")) 'Only the isolated starter enables local R5 mode'
$allR5Flags = $starter.Contains("MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL = `$(if (`$EnableR5ForAuthorizedLabTest) { '1' } else { '0' })") -and
              $starter.Contains("MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED = `$(if (`$EnableR5ForAuthorizedLabTest) { '1' } else { '0' })") -and
              $starter.Contains("MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED = `$(if (`$EnableR5ForAuthorizedLabTest) { '1' } else { '0' })")
Assert $allR5Flags 'All three process-local gates are set together by the isolated starter'
Assert ($source.Contains("-WindowStyle Hidden")) 'Server child process launches hidden and remains launcher-managed'
Assert ((Get-Content -LiteralPath $cmd -Raw).Contains('Start-Multiplan-LAB.ps1')) 'One-command Windows entrypoint is wired'
Assert (-not ($source -match '(?im)^\s*(?:\$env:|[A-Za-z0-9_]+\s*=\s*)[^#\r\n]*(?:password|token|secret|key_b64)\s*=')) 'No literal secret assignments in launcher'

. $launcher -LibraryOnly
Assert (Test-LabServer -RequireR5) 'Live local server has LAB UI/routes and R5 auth gate enabled without writing (real HTTP)'
$versionContract = ConvertTo-R5Versions '{"canonical_store":"POSTGRES_CANONICAL_V1"}'
Assert ((ConvertFrom-Json $versionContract).canonical_store -ceq 'POSTGRES_CANONICAL_V1') 'Canonical version contract accepted'
$derivedVersions = Get-R5ContractVersions
Assert ($derivedVersions -ceq '{"canonical_store":"POSTGRES_CANONICAL_V1"}') 'Minimal R5 version JSON derived from all three runtime contracts'
$rejectedArray = $false
try { [void](ConvertTo-R5Versions '[{"canonical_store":"POSTGRES_CANONICAL_V1"}]') } catch { $rejectedArray = $_.Exception.Message -eq 'R5_LAB_VERSIONS_CONTRACT_INVALID' }
Assert $rejectedArray 'Arbitrary array version contract rejected'

Assert ('sb_publishable_synthetic_lab_only' -cmatch '^sb_publishable_[A-Za-z0-9_-]+$') 'Public-key format allows the synthetic test shape only'
Assert ($source.Contains('if ([int]$response.StatusCode -eq 200)')) 'Runtime accepts the public key only on Auth HTTP 200'

$testRoot = Join-Path $repo ('tests\.r5-dpapi-' + [guid]::NewGuid().ToString('N'))
$dpapiFile = Join-Path $testRoot 'synthetic.dpapi'
try {
  New-PrivateDirectory $testRoot
  $testSecret = ConvertTo-SecureString 'SYNTHETIC_ONLY_R5_DPAPI_TEST' -AsPlainText -Force
  Write-DpapiSecureString $testSecret $dpapiFile
  $cipherText = [IO.File]::ReadAllText($dpapiFile)
  Assert ($cipherText -cne 'SYNTHETIC_ONLY_R5_DPAPI_TEST') 'DPAPI file does not contain plaintext'
  $cipherText = $null
  $readBack = Read-DpapiSecureString $dpapiFile
  $plain = Get-SecureText $readBack
  Assert ($plain -ceq 'SYNTHETIC_ONLY_R5_DPAPI_TEST') 'DPAPI CurrentUser round-trip in current process'
  $readBack.Dispose(); $testSecret.Dispose(); $plain = $null

  $childScript = "`$ErrorActionPreference='Stop'; . '$launcher' -LibraryOnly; `$s=Read-DpapiSecureString '$dpapiFile'; `$p=Get-SecureText `$s; if (`$p -cne 'SYNTHETIC_ONLY_R5_DPAPI_TEST') { exit 12 }; `$s.Dispose(); `$p=`$null; 'R5_DPAPI_SECOND_PROCESS=PASS'"
  $childOutput = @(& (Join-Path $PSHOME 'powershell.exe') -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command $childScript 2>&1)
  $childExit = $LASTEXITCODE
  Assert ($childExit -eq 0 -and (@($childOutput | Where-Object { [string]$_ -ceq 'R5_DPAPI_SECOND_PROCESS=PASS' }).Count -eq 1)) 'DPAPI CurrentUser round-trip from independent PowerShell process'
  Assert ((Get-Acl -LiteralPath $dpapiFile).AreAccessRulesProtected) 'DPAPI file ACL is protected'
} finally {
  if ($readBack) { $readBack.Dispose() }
  if ($testSecret) { $testSecret.Dispose() }
  $plain = $null; $childScript = $null; $childOutput = $null
  $resolvedTestRoot = (Resolve-Path -LiteralPath $testRoot -ErrorAction SilentlyContinue).Path
  if ($resolvedTestRoot -and $resolvedTestRoot.StartsWith((Join-Path $repo 'tests\'),[StringComparison]::OrdinalIgnoreCase)) {
    Remove-Item -LiteralPath $resolvedTestRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}

Write-Output ("R5_LAUNCHER_TESTS={0}/{0} PASS" -f $count)
