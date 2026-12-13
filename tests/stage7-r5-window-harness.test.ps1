param([switch]$SelectorOnly)
$ErrorActionPreference = 'Stop'
$repoRoot = 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$windowScript = Join-Path $repoRoot 'scripts\stage7-r5\Invoke-Controlled-LabR5Window.ps1'
$oldDotSource = $env:MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY
$env:MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY = '1'
try { . $windowScript -DotSourceOnly } finally { [Environment]::SetEnvironmentVariable('MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY', $oldDotSource, 'Process') }

$passed = 0
function Assert-Test([bool]$Condition, [string]$Name) {
  if (-not $Condition) { throw ('ASSERTION_FAILED:' + $Name) }
  $script:passed++
  Write-Output ('PASS=' + $Name)
}

if ($SelectorOnly) {
  & {
    function Resolve-SupabaseCli { return 'MOCK_CLI' }
    function Assert-LabLocalProfile {}
    function New-RestrictedEnvFile { return 'synthetic.env' }
    $script:cli = 'R5_TEST_NO_NATIVE_CLI'
    foreach ($flag in @('--remote','--project-ref')) {
      $script:projectFlag = $flag
      $target = $flag + '=uttzuegoegquowakyfoh'
      $calls = [Collections.Generic.List[string]]::new()
      $script:labCliAdapter = {
        param([string[]]$arguments)
        $calls.Add(($arguments -join '|'))
        $output = if ($arguments[0] -ceq '--version') { '3.4.0' } else { '[]' }
        return [pscustomobject]@{ExitCode=0;Output=@($output)}
      }
      $missing = $false
      try { Invoke-R5ControlledWindow } catch { $missing = $_.Exception.Message -like 'R5_LAB_REQUIRED_SECRET_NAMES_MISSING:*' }
      Assert-Test ($missing -and $calls.Count -eq 2 -and $calls[0] -ceq '--version' -and $calls[1] -ceq "secrets|list|$target") "preflight-exact-$flag"
      $calls.Clear()
      Close-LabAdmission
      $names = $script:temporarySecretNames -join '|'
      $dir = "--workdir=$script:repoRoot"
      Assert-Test ($script:cleanupOk -and $calls.Count -eq 3 -and $calls[0] -ceq "secrets|set|$target|$dir|--env-file=synthetic.env|--yes" -and $calls[1] -ceq "secrets|unset|$names|$target|$dir|--yes" -and $calls[2] -ceq "secrets|list|$target") "cleanup-exact-$flag"
    }
  }
  return
}

# Exercise the actual installed 3.4.0 CLI discovery and help parser, without a
# remote request. The selected target flag must be explicit and supported by
# list, set and unset.
$resolved = Resolve-SupabaseCli
Assert-Test ([IO.Path]::IsPathRooted($resolved) -and $script:projectFlag -eq '--project-ref') 'resolve-installed-supabase-cli-3.4-and-project-ref-help'
$harnessSource = [IO.File]::ReadAllText($windowScript)
Assert-Test ($harnessSource.Contains('la bandera CANONICAL puede seguir activa') -and -not $harnessSource.Contains('el servidor cierra por expiracion')) 'cleanup-warning-does-not-claim-canonical-gate-auto-expires'
$existingRunId = '0af9aeeb-9a8b-4b78-b7a6-b8b4deca8f27'
Assert-Test ((Resolve-R5WindowInitializationId $existingRunId) -ceq $existingRunId) 'existing-run-id-can-be-pinned-for-explicit-recovery'
$invalidRunIdRejected = $false
try { Resolve-R5WindowInitializationId '0af9aeeb-9a8b-5b78-b7a6-b8b4deca8f27' | Out-Null } catch { $invalidRunIdRejected = $_.Exception.Message -ceq 'R5_LAB_INITIALIZATION_ID_INVALID' }
Assert-Test $invalidRunIdRejected 'recovery-run-id-must-be-v4-window-uuid'
Assert-Test ((Resolve-R5WindowInitializationId '') -match '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') 'new-window-still-mints-v4-uuid-by-default'

# Exercise the actual PowerShell 5.1 state-file writer with synthetic UUIDs.
$windowTestDir = Join-Path $env:TEMP ('r5-window-state-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $windowTestDir | Out-Null
$script:windowStatePath = Join-Path $windowTestDir 'active-window.json'
$script:windowVerifiedPath = Join-Path $windowTestDir 'active-window-verified.json'
try {
  Write-R5WindowState -OwnerId '20000000-0000-4000-8000-000000000001' -RunId '40000000-0000-4000-8000-000000000001' -StartsAt '2026-12-03T12:00:00.000Z' -ExpiresAt '2026-12-03T12:08:00.000Z'
  $savedWindow = Get-Content -LiteralPath $script:windowStatePath -Raw | ConvertFrom-Json
  Assert-Test ($savedWindow.initialization_id -ceq '40000000-0000-4000-8000-000000000001' -and (Get-Acl -LiteralPath $script:windowStatePath).AreAccessRulesProtected) 'window-state-written-with-restricted-acl'
  [IO.File]::WriteAllText($script:windowVerifiedPath,('{"initialization_id":"40000000-0000-4000-8000-000000000001","verified_at":"2026-12-03T12:01:00.000Z"}'))
  Assert-Test (Test-R5WindowProbePassed '40000000-0000-4000-8000-000000000001') 'effective-probe-marker-recognized-by-powershell-5.1'
} finally { Remove-Item -LiteralPath $windowTestDir -Recurse -Force -ErrorAction SilentlyContinue }

# Exercise the real local app health and UI checks; these are read-only HTTP GETs.
Assert-LabRuntimePage
Assert-Test $true 'active-lab-server-full-route-health-and-lab-only-ui'

# Exercise local profile validation using synthetic values only. The CA is the
# already-installed public root certificate; all keys/passwords are dummy data.
$envNames = @(
  'SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_PUBLISHABLE_KEYS','MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64',
  'MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64','MULTIPLAN_STAGE7_R5_ASSERTION_KID',
  'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_R5_VERSIONS_JSON',
  'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL','MULTIPLAN_STAGE7_R5_CA_FILE',
  'MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT'
)
$oldEnv = @{}
foreach ($name in $envNames) { $oldEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
  [Environment]::SetEnvironmentVariable('SUPABASE_URL','https://uttzuegoegquowakyfoh.supabase.co','Process')
  [Environment]::SetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEY','sb_publishable_synthetic_only','Process')
  [Environment]::SetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEYS','{"default":"sb_publishable_synthetic_only"}','Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64','A'.PadRight(43,'A'),'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64','B'.PadRight(43,'B'),'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_ASSERTION_KID',('r5-lab-' + ('a' * 32)),'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64','C'.PadRight(43,'C'),'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_VERSIONS_JSON','{"canonical_store":"POSTGRES_CANONICAL_V1","profile":"SYNTHETIC_TEST"}','Process')
  $testCa = 'C:\Users\Sanchez O\Downloads\prod-ca-2021.crt'
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_CA_FILE',$testCa,'Process')
  $fakePassword = [Uri]::EscapeDataString('not-a-real-secret')
  $dbUrl = 'postgresql://multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh:' + $fakePassword + '@aws-1-us-east-1.pooler.supabase.com:5432/postgres?sslmode=verify-full'
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_CHECKPOINT_DB_URL',$dbUrl,'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT','https://uttzuegoegquowakyfoh.supabase.co/functions/v1/plan-project-blueprint-v1-shadow','Process')
  Assert-LabLocalProfile
  Assert-Test ($script:versionsJson -match 'POSTGRES_CANONICAL_V1' -and $script:codeVersion -match '^[a-f0-9]{64}$') 'validate-full-local-r5-profile-and-derived-certified-contract'
} finally {
  foreach ($name in $envNames) { [Environment]::SetEnvironmentVariable($name, $oldEnv[$name], 'Process') }
}

# Install a local in-memory CLI adapter for all mutating-flow tests. It stores
# only synthetic names/values and asserts every invocation targets the exact LAB.
$script:mockNames = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
$script:mockValues = @{}
$script:mockWrites = 0
$script:mockListOutput = $null
$script:mockFailOnceAfterSet = $false
$script:mockSetHistory = [Collections.Generic.List[hashtable]]::new()
$script:operatorAnswers = [Collections.Generic.Queue[string]]::new()
$script:temporaryFiles = [Collections.Generic.List[string]]::new()
$script:remoteMutationAttempted = $false
$script:cleanupOk = $false
$script:stage = 'TEST'
$script:labRef = 'uttzuegoegquowakyfoh'
$script:productionRef = 'dvcrwzxznuqongutnifn'
$script:repoRoot = $repoRoot
$script:windowMinutes = 8
$script:projectFlag = '--project-ref'
$script:versionsJson = '{"canonical_store":"POSTGRES_CANONICAL_V1","profile":"SYNTHETIC_TEST"}'
$script:codeVersion = 'd'.PadLeft(64,'d')
$script:gateNames = @('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED','MULTIPLAN_R5_LAB_INITIALIZER_RELEASE','MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')
$script:temporarySecretNames = @(
  'MULTIPLAN_PLAN_RUN_TEST_USER_ID','MULTIPLAN_PLAN_RUN_TEST_RUN_ID','MULTIPLAN_PLAN_RUN_TEST_STARTS_AT','MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT',
  'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT','MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT','MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED',
  'MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON','MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'
)
foreach ($name in @(
  'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64','MULTIPLAN_STAGE7_R5_ASSERTION_KID',
  'MULTIPLAN_STAGE7_CANONICAL_DB_URL','MULTIPLAN_STAGE7_R5_DB_POOLER_HOST','MULTIPLAN_STAGE7_CHECKPOINT_DB_URL','SUPABASE_PUBLISHABLE_KEYS','SUPABASE_SECRET_KEYS','Multiplan',
  'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED','MULTIPLAN_R5_LAB_INITIALIZER_RELEASE'
)) { [void]$script:mockNames.Add($name) }
$script:gateNamesPresentAtStart = @('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED','MULTIPLAN_R5_LAB_INITIALIZER_RELEASE')

function Resolve-SupabaseCli { $script:cli = 'MOCK_CLI'; $script:projectFlag = '--project-ref'; return $script:cli }
function Assert-LabLocalProfile { $script:versionsJson = '{"canonical_store":"POSTGRES_CANONICAL_V1","profile":"SYNTHETIC_TEST"}'; $script:codeVersion = 'd'.PadLeft(64,'d') }
function Assert-LabRuntimePage { return }
function Get-R5CodeVersion { return ('d'.PadLeft(64,'d')) }
function Invoke-MockLabCli([string[]]$Arguments) {
  $target = '--project-ref=' + $script:labRef
  if ($Arguments.Count -gt 0 -and $Arguments[0] -eq '--version') { return [pscustomobject]@{ExitCode=0;Output=@('3.4.0')} }
  if ($Arguments.Count -lt 2 -or $Arguments[0] -ne 'secrets') { return [pscustomobject]@{ExitCode=90;Output=@('MOCK_UNEXPECTED_CLI_COMMAND')} }
  $targetMatches = @($Arguments | Where-Object { $_ -match '^--project-ref=' -and $_ -ceq $target }).Count -gt 0
  for ($i=0; $i -lt ($Arguments.Count - 1); $i++) {
    if ($Arguments[$i] -ceq '--project-ref' -and $Arguments[$i+1] -ceq $script:labRef) { $targetMatches = $true }
  }
  if (-not $targetMatches) { return [pscustomobject]@{ExitCode=91;Output=@('MOCK_TARGET_MISSING')} }
  if (@($Arguments | Where-Object { $_ -match '^--project-ref=' -and $_ -cne $target }).Count -gt 0) { return [pscustomobject]@{ExitCode=92;Output=@('MOCK_WRONG_PROJECT')} }
  for ($i=0; $i -lt ($Arguments.Count - 1); $i++) {
    if ($Arguments[$i] -ceq '--project-ref' -and $Arguments[$i+1] -cne $script:labRef) { return [pscustomobject]@{ExitCode=92;Output=@('MOCK_WRONG_PROJECT')} }
  }
  $script:mockWrites++
  if ($Arguments[1] -eq 'list') {
    if ($null -ne $script:mockListOutput) { return [pscustomobject]@{ExitCode=0;Output=@($script:mockListOutput)} }
    $rows = @($script:mockNames | Sort-Object | ForEach-Object { [pscustomobject]@{ name = $_ } })
    if ($rows.Count -eq 0) { return [pscustomobject]@{ExitCode=0;Output=@('[]')} }
    return [pscustomobject]@{ExitCode=0;Output=@((ConvertTo-Json -InputObject $rows -Depth 5 -Compress))}
  }
  if ($Arguments[1] -eq 'set') {
    $fileArg = @($Arguments | Where-Object { $_ -like '--env-file=*' } | Select-Object -First 1)
    if (-not $fileArg) { return [pscustomobject]@{ExitCode=93;Output=@('MOCK_ENV_FILE_MISSING')} }
    $file = $fileArg.Substring('--env-file='.Length)
    foreach ($line in [IO.File]::ReadAllLines($file)) {
      $index = $line.IndexOf('=')
      if ($index -lt 1) { return [pscustomobject]@{ExitCode=94;Output=@('MOCK_ENV_FILE_INVALID')} }
      $name = $line.Substring(0,$index); $value = $line.Substring($index+1)
      [void]$script:mockNames.Add($name); $script:mockValues[$name] = $value
    }
    $copy = @{}; foreach ($key in $script:mockValues.Keys) { $copy[$key] = $script:mockValues[$key] }
    $script:mockSetHistory.Add($copy)
    if ($script:mockFailOnceAfterSet) { $script:mockFailOnceAfterSet = $false; return [pscustomobject]@{ExitCode=73;Output=@('MOCK_NATIVE_SET_FAILURE')} }
    return [pscustomobject]@{ExitCode=0;Output=@()}
  }
  if ($Arguments[1] -eq 'unset') {
    foreach ($name in @($Arguments | Where-Object { $_ -match '^[A-Za-z][A-Za-z0-9_]*$' })) { [void]$script:mockNames.Remove($name); [void]$script:mockValues.Remove($name) }
    return [pscustomobject]@{ExitCode=0;Output=@()}
  }
  return [pscustomobject]@{ExitCode=95;Output=@('MOCK_UNEXPECTED_SECRETS_OPERATION')}
}
$script:labCliAdapter = { param($arguments) Invoke-MockLabCli -Arguments $arguments }.GetNewClosure()
function Get-R5OperatorValue([string]$Prompt) { if ($script:operatorAnswers.Count -eq 0) { throw 'MOCK_OPERATOR_INPUT_EXHAUSTED' }; return $script:operatorAnswers.Dequeue() }
function Write-R5Diagnostic([string]$Line) { $script:diagnostics += $Line }
function Wait-R5WindowStart([DateTime]$StartAt) { return }
function Write-R5WindowState([string]$OwnerId,[string]$RunId,[string]$StartsAt,[string]$ExpiresAt) { $script:windowStateWritten=@{OwnerId=$OwnerId;RunId=$RunId;StartsAt=$StartsAt;ExpiresAt=$ExpiresAt} }
function Test-R5WindowProbePassed([string]$RunId) { return ($script:windowStateWritten.RunId -ceq $RunId) }
function Wait-R5WindowProbe([string]$RunId,[DateTime]$ExpiresAt) { $script:probeWaitCalled=$true; return (Test-R5WindowProbePassed $RunId) }
function Wait-R5WindowEnd([DateTime]$ExpiresAt) { if (-not $script:probeWaitCalled) { throw 'MOCK_WINDOW_ANNOUNCED_BEFORE_PROBE' } }

# HashSet must remain one object after PowerShell's function return semantics.
$secretSet = Get-LabSecretNames
Assert-Test ($secretSet -is [Collections.Generic.HashSet[string]] -and $secretSet.Contains('Multiplan')) 'secret-name-hashset-preserved'

# Installed CLI output variants observed across 3.4.0 builds: empty JSON,
# one-row JSON and decorated table output. Banners do not become parse failures.
$script:mockListOutput='[]'
$emptySet=Get-LabSecretNames
Assert-Test ($emptySet -is [Collections.Generic.HashSet[string]] -and $emptySet.Count -eq 0) 'cli-secret-parser-accepts-explicit-empty-json'
$script:mockListOutput='[{"name":"Multiplan"}]'
$oneSet=Get-LabSecretNames
Assert-Test ($oneSet -is [Collections.Generic.HashSet[string]] -and $oneSet.Contains('Multiplan')) 'cli-secret-parser-accepts-singleton-json-array'
$script:mockListOutput=@('Target: project MULTIPLAN-LAB (uttzuegoegquowakyfoh)','NAME | DIGEST','Multiplan | ' + ('a' * 64))
$tableSet=Get-LabSecretNames
Assert-Test ($tableSet.Contains('Multiplan')) 'cli-secret-parser-ignores-banner-and-parses-table'
$script:mockListOutput=$null

# Read-only preflight succeeds, does not mutate, and classifies only stable
# remote requirements; temporary values are not required until the open path.
$writesBefore = $script:mockWrites
Invoke-R5ControlledWindow
Assert-Test ($script:mockWrites -eq ($writesBefore + 1)) 'readonly-preflight-lists-only-and-does-not-write'

# Colon-bearing missing-name errors remain visible as safe codes; arbitrary
# exceptions never expose their text.
Assert-Test ((Get-SafeR5ErrorCode 'R5_LAB_REQUIRED_SECRET_NAMES_MISSING:Multiplan') -ceq 'R5_LAB_REQUIRED_SECRET_NAMES_MISSING:Multiplan') 'colon-error-code-preserved'
Assert-Test ((Get-SafeR5ErrorCode 'password=do-not-print') -ceq 'R5_LAB_UNEXPECTED_FAILURE') 'unsafe-error-text-redacted'

$script:mockNames.Remove('Multiplan') | Out-Null
$writesBefore = $script:mockWrites
$missingObserved = $false
try { Invoke-R5ControlledWindow } catch { $missingObserved = $_.Exception.Message -ceq 'R5_LAB_REQUIRED_SECRET_NAMES_MISSING: Multiplan' }
Assert-Test ($missingObserved -and $script:mockWrites -eq ($writesBefore + 1)) 'preflight-reports-missing-required-name-without-writes'
$script:mockNames.Add('Multiplan') | Out-Null

$script:mockNames.Add('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED') | Out-Null
$writesBefore = $script:mockWrites
$collisionObserved = $false
try { Invoke-R5ControlledWindow } catch { $collisionObserved = $_.Exception.Message -like 'R5_LAB_TEMPORARY_SECRET_NAME_COLLISION:*' }
Assert-Test ($collisionObserved -and $script:mockWrites -eq ($writesBefore + 1)) 'preflight-fails-closed-on-preexisting-worker-gate'
$script:mockNames.Remove('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED') | Out-Null

# Run the controlled window through synthetic CLI state with the optional
# ACK-loss probe explicitly requested. Cleanup removes its temporary flag and
# leaves pre-existing initializer gates present but closed.
$script:operatorAnswers.Enqueue('20000000-0000-4000-8000-000000000001')
$script:operatorAnswers.Enqueue('OPEN LAB R5 WINDOW')
$writesBefore = $script:mockWrites
Invoke-R5ControlledWindow -Open -AckLossProbe
Assert-Test ($script:cleanupOk -and $script:mockWrites -gt $writesBefore -and $script:probeWaitCalled -and $script:windowStateWritten.RunId -match '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') 'window-flow-mints-ui-synced-uuid-and-waits-for-authenticated-probe-before-operational-state'
Assert-Test ((-not $script:mockNames.Contains('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED')) -and (-not $script:mockNames.Contains('MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED')) -and (-not $script:mockNames.Contains('MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON')) -and (-not $script:mockNames.Contains('MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'))) 'temporary-worker-gates-and-contract-cleaned'
Assert-Test (($script:mockNames.Contains('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED')) -and $script:mockValues.MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED -eq '0' -and $script:mockValues.MULTIPLAN_R5_LAB_INITIALIZER_RELEASE -eq '0') 'existing-initializer-gates-preserved-closed'
Assert-Test (@($script:mockSetHistory | Where-Object { $_.MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED -eq '1' }).Count -gt 0 -and -not $script:mockNames.Contains('MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')) 'ack-loss-probe-explicit-only-and-removed-after-window'
Assert-Test (@($script:temporaryFiles | Where-Object { Test-Path -LiteralPath $_ }).Count -eq 0) 'restricted-env-files-deleted-after-success'

# Recovery flow pins the already-created plan_run. All CLI writes below are
# still intercepted by the synthetic adapter; no LAB window is opened.
$script:operatorAnswers.Enqueue('20000000-0000-4000-8000-000000000001')
$script:operatorAnswers.Enqueue('CONTINUE EXISTING LAB R5 RUN')
$writesBefore = $script:mockWrites
Invoke-R5ControlledWindow -Open -InitializationId $existingRunId
$authorizedRun = @($script:mockSetHistory | Where-Object { $_.MULTIPLAN_PLAN_RUN_TEST_RUN_ID -ceq $existingRunId }).Count -gt 0
Assert-Test ($authorizedRun -and $script:windowStateWritten.RunId -ceq $existingRunId -and $script:cleanupOk -and $script:mockWrites -gt $writesBefore) 'existing-plan-recovery-window-keeps-same-run-id-and-cleans'
Assert-Test (-not $script:mockNames.Contains('MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')) 'existing-run-recovery-keeps-ack-loss-disabled-by-default'

# Reopening after successful cleanup is a fresh read-only preflight; no stale
# run, owner, timestamps, runtime contract or activation names remain.
$writesBefore = $script:mockWrites
Invoke-R5ControlledWindow
Assert-Test ($script:mockWrites -eq ($writesBefore + 1)) 'preflight-reopens-after-cleanup'

# A failure after a partial remote write still goes through close + unset. This
# also covers the catch diagnostics without including native error text.
$script:mockFailOnceAfterSet = $true
$script:diagnostics = @()
$script:operatorAnswers.Enqueue('20000000-0000-4000-8000-000000000001')
$script:operatorAnswers.Enqueue('OPEN LAB R5 WINDOW')
try { Invoke-R5ControlledWindow -Open } catch { $failure = $_.Exception.Message }
$diagnosticText = (@($script:diagnostics | ForEach-Object { [string]$_ }) -join "`n")
Assert-Test ($failure -match '^R5_LAB_CLI_EXIT_CODE:73$' -and $script:cleanupOk) 'partial-cli-failure-propagates-and-finally-cleans'
Assert-Test (($diagnosticText -match 'R5_LAB_WINDOW_ERROR_STAGE=REMOTE_CLOSED_CONFIGURATION') -and ($diagnosticText -match 'R5_LAB_WINDOW_EXCEPTION_TYPE=') -and ($diagnosticText -match 'R5_LAB_WINDOW_ERROR_LINE=\d+')) 'safe-stage-type-line-diagnostics'
Assert-Test (-not $diagnosticText.Contains('MOCK_NATIVE_SET_FAILURE')) 'native-error-details-not-printed'
Assert-Test (@($script:temporaryFiles | Where-Object { Test-Path -LiteralPath $_ }).Count -eq 0) 'restricted-env-files-deleted-after-failure'

Write-Output ("R5_WINDOW_HARNESS_TESTS={0}/{0} PASS" -f $passed)
