[CmdletBinding()]
param(
  [switch]$OpenWindow,
  [switch]$EnableAckLossProbe,
  [string]$InitializationId,
  [switch]$DotSourceOnly
)

$ErrorActionPreference = 'Stop'
$script:labRef = 'uttzuegoegquowakyfoh'
$script:productionRef = 'dvcrwzxznuqongutnifn'
$script:repoRoot = 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$script:labCandidateVersionAdmission = $false
$script:windowMinutes = 8
$script:temporaryFiles = [Collections.Generic.List[string]]::new()
$script:windowStatePath = Join-Path (Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Profile') 'active-window.json'
$script:windowVerifiedPath = Join-Path (Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Profile') 'active-window-verified.json'
$script:remoteMutationAttempted = $false
$script:windowStateCreated = $false
$script:cleanupOk = $false
$script:stage = 'NOT_STARTED'
$script:cli = $null
$script:projectFlag = $null
$script:cliPrefixArguments = @()
$script:labCliAdapter = $null
$script:labCliAdapterMode = $false
$script:labRemoteRestoreAction = $null
$script:labRemoteStateReadAction = $null
$script:labExistingGateBaselineAction = $null
$script:labManagedAdmissionMode = $false
$script:labCanonicalVersionsPinned = $false
$script:labPauseAfterFirstStage = $false
$script:labAuthorizedTeacherId = ''
$script:initialSecretNames = $null
$script:temporarySecretNames = @(
  'MULTIPLAN_PLAN_RUN_TEST_USER_ID',
  'MULTIPLAN_PLAN_RUN_TEST_RUN_ID',
  'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT',
  'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT',
  'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED',
  'MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED',
  'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT',
  'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT',
  'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED',
  'MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON',
  'MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'
)
$script:gateNames = @(
  'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED',
  'MULTIPLAN_R5_LAB_INITIALIZER_RELEASE',
  'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED',
  'MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED',
  'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED'
)
$script:gateNamesPresentAtStart = @()
$script:versionsJson = $null
$script:codeVersion = $null

function Get-SupabaseCliCandidates {
  $items = [Collections.Generic.List[string]]::new()
  foreach ($commandName in @('supabase.exe', 'supabase')) {
    foreach ($command in @(Get-Command $commandName -All -ErrorAction SilentlyContinue)) {
      if ($command.CommandType -eq 'Application' -and -not [string]::IsNullOrWhiteSpace($command.Source)) {
        $items.Add($command.Source)
      }
    }
  }

  $npxRoot = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx'
  if (Test-Path -LiteralPath $npxRoot -PathType Container) {
    foreach ($directory in @(Get-ChildItem -LiteralPath $npxRoot -Directory -ErrorAction SilentlyContinue)) {
      $candidate = Join-Path $directory.FullName 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
      if (Test-Path -LiteralPath $candidate -PathType Leaf) { $items.Add($candidate) }
    }
  }

  foreach ($candidate in @(
    (Join-Path $env:LOCALAPPDATA 'Programs\supabase\supabase.exe'),
    (Join-Path $env:APPDATA 'npm\node_modules\supabase\bin\supabase.exe'),
    'C:\Program Files\Supabase\supabase.exe'
  )) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { $items.Add($candidate) }
  }
  return @($items | Select-Object -Unique)
}

function Invoke-SupabaseExecutable([string]$Path, [string[]]$Arguments) {
  $oldTelemetry = [Environment]::GetEnvironmentVariable('SUPABASE_TELEMETRY_DISABLED', 'Process')
  $oldPreference = $ErrorActionPreference
  try {
    [Environment]::SetEnvironmentVariable('SUPABASE_TELEMETRY_DISABLED', '1', 'Process')
    $ErrorActionPreference = 'Continue'
    $output = @(& $Path @Arguments 2>&1)
    $exitCode = $LASTEXITCODE
  } catch {
    return [pscustomobject]@{ ExitCode = -1; Output = @(); ExceptionType = $_.Exception.GetType().Name }
  } finally {
    $ErrorActionPreference = $oldPreference
    [Environment]::SetEnvironmentVariable('SUPABASE_TELEMETRY_DISABLED', $oldTelemetry, 'Process')
  }
  return [pscustomobject]@{ ExitCode = [int]$exitCode; Output = @($output); ExceptionType = $null }
}

function Test-SupabaseCommandFlag([string]$Path, [string]$Subcommand, [string]$Flag) {
  switch ($Flag) {
    '--project-ref' { $targetArg = $Flag + '=' + $script:labRef }
    '--remote' { $targetArg = $Flag + '=' + $script:labRef }
    '--workdir' { $targetArg = $Flag + '=' + $script:repoRoot }
    '--output-format' { $targetArg = $Flag + '=json' }
    '--env-file' { $targetArg = $Flag + '=r5-help-check.env' }
    '--yes' { $targetArg = $Flag }
    default { return $false }
  }
  $result = Invoke-SupabaseExecutable -Path $Path -Arguments ([string[]]@('secrets', $Subcommand, $targetArg, '--help'))
  if ($result.ExitCode -ne 0) { return $false }
  $text = (@($result.Output | ForEach-Object { [string]$_ }) -join "`n")
  return ($text -notmatch '(?i)unknown flag|flag provided but not defined|unknown shorthand')
}

function Resolve-SupabaseCli {
  $script:stage = 'CLI_RESOLUTION'
  $matching = [Collections.Generic.List[string]]::new()
  foreach ($candidate in (Get-SupabaseCliCandidates)) {
    $versionResult = Invoke-SupabaseExecutable -Path $candidate -Arguments ([string[]]@('--version'))
    if ($versionResult.ExitCode -eq 0 -and ((@($versionResult.Output | ForEach-Object { [string]$_ }) -join '').Trim() -eq '3.4.0')) {
      $matching.Add($candidate)
    }
  }
  if ($matching.Count -eq 0) { throw 'R5_LAB_SUPABASE_CLI_3_4_0_NOT_FOUND' }

  $selected = $null
  foreach ($candidate in $matching) {
    $subcommands = @('list', 'set', 'unset')
    $projectRefWorks = $true
    foreach ($subcommand in $subcommands) { if (-not (Test-SupabaseCommandFlag $candidate $subcommand '--project-ref')) { $projectRefWorks = $false } }
    foreach ($subcommand in $subcommands) { if (-not (Test-SupabaseCommandFlag $candidate $subcommand '--workdir')) { $projectRefWorks = $false } }
    if (-not (Test-SupabaseCommandFlag $candidate 'list' '--output-format')) { $projectRefWorks = $false }
    if (-not (Test-SupabaseCommandFlag $candidate 'set' '--env-file') -or -not (Test-SupabaseCommandFlag $candidate 'set' '--yes')) { $projectRefWorks = $false }
    if (-not (Test-SupabaseCommandFlag $candidate 'unset' '--yes')) { $projectRefWorks = $false }
    if ($projectRefWorks) { $selected = $candidate; $script:projectFlag = '--project-ref'; break }
    $remoteWorks = $true
    foreach ($subcommand in $subcommands) { if (-not (Test-SupabaseCommandFlag $candidate $subcommand '--remote')) { $remoteWorks = $false } }
    foreach ($subcommand in $subcommands) { if (-not (Test-SupabaseCommandFlag $candidate $subcommand '--workdir')) { $remoteWorks = $false } }
    if (-not (Test-SupabaseCommandFlag $candidate 'list' '--output-format') -or -not (Test-SupabaseCommandFlag $candidate 'set' '--env-file') -or
        -not (Test-SupabaseCommandFlag $candidate 'set' '--yes') -or -not (Test-SupabaseCommandFlag $candidate 'unset' '--yes')) { $remoteWorks = $false }
    if ($remoteWorks -and -not $selected) { $selected = $candidate; $script:projectFlag = '--remote' }
  }
  if (-not $selected) { throw 'R5_LAB_SUPABASE_CLI_PROJECT_FLAG_UNSUPPORTED' }
  $script:cli = $selected
  $script:cliPrefixArguments = @()
  return $script:cli
}

function Invoke-LabCli([Parameter(Mandatory=$true)][string[]]$Arguments) {
  $previousPreference = $ErrorActionPreference
  try {
    $fullArguments = @($script:cliPrefixArguments) + @($Arguments)
    if ($script:labCliAdapter) {
      $result = & $script:labCliAdapter $fullArguments
      $output = @($result.Output)
      $exitCode = [int]$result.ExitCode
    } else {
      $ErrorActionPreference = 'Continue'
      $output = @(& $script:cli @fullArguments 2>&1)
      $exitCode = $LASTEXITCODE
    }
  } catch {
    if ($_.Exception.Message -cmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { throw $_.Exception.Message }
    throw 'R5_LAB_CLI_PROCESS_START_FAILED'
  } finally { $ErrorActionPreference = $previousPreference }
  if ($exitCode -ne 0) { throw ('R5_LAB_CLI_EXIT_CODE:' + [int]$exitCode) }
  return $output
}

function Get-LabCliTarget {
  if ($script:labRef -cne 'uttzuegoegquowakyfoh' -or $script:projectFlag -cnotin @('--project-ref','--remote')) { throw 'R5_LAB_TARGET_INVALID' }
  return ($script:projectFlag + '=' + $script:labRef)
}

function Get-LabSecretNames {
  $lines = Invoke-LabCli -Arguments ([string[]]@(
    'secrets',
    'list',
    (Get-LabCliTarget)
  ))

  $found = [Collections.Generic.HashSet[string]]::new(
    [StringComparer]::Ordinal
  )
  $raw = (@($lines | ForEach-Object { [string]$_ }) -join "`n").Trim()
  if ([string]::IsNullOrWhiteSpace($raw)) { throw 'R5_LAB_SECRET_LIST_PARSE_FAILED' }
  $jsonParsed = $false
  try {
    if ($raw -notmatch '^\s*[\[{]') { throw 'R5_LAB_SECRET_LIST_PARSE_FAILED' }
    $parsed = ConvertFrom-Json -InputObject $raw -ErrorAction Stop
    if ($raw -match '^\s*\[\s*\]$') { $parsed = @() }
    $entries = @($parsed)
    foreach ($entry in $parsed) {
      $name = [string]$entry.name
      if ($name -notmatch '^[A-Za-z][A-Za-z0-9_]*$') { throw 'R5_LAB_SECRET_LIST_PARSE_FAILED' }
      [void]$found.Add($name)
    }
    $jsonParsed = $true
  } catch {
    $found.Clear()
    $lineItems = [regex]::Split($raw, "`r`n|`n|`r")
    foreach ($line in $lineItems) {
      if ([string]$line -match '^\s*([A-Za-z][A-Za-z0-9_]*)\s*\|') {
        $candidateName = $Matches[1]
        if ($candidateName -cne 'NAME' -and $candidateName -cne 'Target' -and $candidateName -notmatch '^[-_]+$') { [void]$found.Add($candidateName) }
      }
    }
    if ($found.Count -eq 0 -and $raw -notmatch '^\[\s*\]$') { throw 'R5_LAB_SECRET_LIST_PARSE_FAILED' }
  }

  Write-Host ('R5_LAB_REMOTE_SECRETS_FOUND=' + $found.Count)

  return ,$found
}

function New-RestrictedEnvFile([Collections.IDictionary]$Values) {
  $path = Join-Path $env:TEMP ('multiplan-r5-window-' + [guid]::NewGuid().ToString('N') + '.env')
  $script:temporaryFiles.Add($path)
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl = New-Object Security.AccessControl.FileSecurity
  $acl.SetAccessRuleProtection($true, $false)
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'Allow')))
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new('S-1-5-18'), 'FullControl', 'Allow')))
  # Create an empty file first, restrict it, then write values. A failure while
  # setting the ACL therefore cannot leave secret-bearing bytes inheritable.
  $stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
  $stream.Dispose()
  Set-Acl -LiteralPath $path -AclObject $acl -ErrorAction Stop
  $actualAcl = Get-Acl -LiteralPath $path -ErrorAction Stop
  if (-not $actualAcl.AreAccessRulesProtected -or
      $actualAcl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { throw 'R5_LAB_TEMP_FILE_ACL_REJECTED' }
  foreach ($rule in $actualAcl.Access) {
    $ruleSid = $rule.IdentityReference
    if ($ruleSid -isnot [Security.Principal.SecurityIdentifier]) { $ruleSid = $ruleSid.Translate([Security.Principal.SecurityIdentifier]) }
    if ($ruleSid.Value -notin @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18')) { throw 'R5_LAB_TEMP_FILE_ACL_REJECTED' }
  }
  $lines = foreach ($name in $Values.Keys) { "$name=$($Values[$name])" }
  [IO.File]::WriteAllLines($path, [string[]]$lines, [Text.UTF8Encoding]::new($false))
  return $path
}

function Set-LabSecrets([Collections.IDictionary]$Values) {
  $path = New-RestrictedEnvFile $Values
  $script:remoteMutationAttempted = $true
  $target = Get-LabCliTarget
  [void](Invoke-LabCli -Arguments ([string[]]@('secrets', 'set', $target, "--workdir=$script:repoRoot", "--env-file=$path", '--yes')))
}

function Unset-LabSecrets([string[]]$Names) {
  if (-not $Names -or $Names.Count -eq 0) { return }
  $target = Get-LabCliTarget
  [void](Invoke-LabCli -Arguments ([string[]](@('secrets', 'unset') + $Names + @($target, "--workdir=$script:repoRoot", '--yes'))))
}

function Assert-LabLocalProfile {
  $script:stage = 'LOCAL_PROFILE_PREFLIGHT'
  $required = @(
    'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64',
    'MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64', 'MULTIPLAN_STAGE7_R5_ASSERTION_KID',
    'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64', 'MULTIPLAN_STAGE7_R5_VERSIONS_JSON',
    'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL', 'MULTIPLAN_STAGE7_R5_CA_FILE',
    'MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT'
  )
  $missing = @($required | Where-Object { [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($_, 'Process')) })
  if ($missing.Count -gt 0) { throw ('R5_LAB_PROFILE_REQUIRED:' + ($missing -join ',')) }
  if ([Environment]::GetEnvironmentVariable('SUPABASE_URL', 'Process') -cne 'https://uttzuegoegquowakyfoh.supabase.co') { throw 'R5_LAB_PROFILE_TARGET_MISMATCH' }
  $publishable = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEY', 'Process')
  if ($publishable -cnotmatch '^sb_publishable_[A-Za-z0-9_-]+$') { throw 'R5_LAB_PROFILE_PUBLISHABLE_KEY_INVALID' }
  $dedicatedPublishable = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_PUBLISHABLE_KEY', 'Process')
  if (-not [string]::IsNullOrWhiteSpace($dedicatedPublishable) -and $dedicatedPublishable -cne $publishable) { throw 'R5_LAB_PROFILE_PUBLISHABLE_KEY_MISMATCH' }
  $publishableMapRaw = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEYS', 'Process')
  if (-not [string]::IsNullOrWhiteSpace($publishableMapRaw)) {
    try { $publishableMap = ConvertFrom-Json -InputObject $publishableMapRaw -ErrorAction Stop } catch { throw 'R5_LAB_PROFILE_PUBLISHABLE_MAP_INVALID' }
    if (-not [string]::IsNullOrWhiteSpace([string]$publishableMap.default) -and $publishableMap.default -cne $publishable) { throw 'R5_LAB_PROFILE_PUBLISHABLE_MAP_MISMATCH' }
  }

  $keyNames = @('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64','MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64')
  $keyValues = @($keyNames | ForEach-Object { [Environment]::GetEnvironmentVariable($_, 'Process') })
  if (@($keyValues | Where-Object { $_ -cnotmatch '^[A-Za-z0-9_-]{43}$' }).Count -gt 0 -or
      (@($keyValues | Select-Object -Unique).Count -ne 3)) { throw 'R5_LAB_PROFILE_KEY_FORMAT_INVALID' }
  if ([Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_ASSERTION_KID', 'Process') -cnotmatch '^r5-lab-[a-f0-9]{32}$') { throw 'R5_LAB_PROFILE_ASSERTION_KID_INVALID' }

  $versionsRaw = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_VERSIONS_JSON', 'Process')
  try { $versions = ConvertFrom-Json -InputObject $versionsRaw -ErrorAction Stop } catch { throw 'R5_LAB_PROFILE_VERSIONS_INVALID' }
  if (-not $versions -or $versions -is [Array] -or $versions.canonical_store -cne 'POSTGRES_CANONICAL_V1') { throw 'R5_LAB_PROFILE_VERSIONS_INVALID' }
  $script:versionsJson = ConvertTo-Json -InputObject $versions -Depth 50 -Compress

  $ca = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_CA_FILE', 'Process')
  if ($ca -cne 'C:\Users\Sanchez O\Downloads\prod-ca-2021.crt' -or -not (Test-Path -LiteralPath $ca -PathType Leaf)) { throw 'R5_LAB_PROFILE_CA_MISSING_OR_MISMATCH' }
  $cert = $null
  try {
    $cert = New-Object Security.Cryptography.X509Certificates.X509Certificate2($ca)
    $now = [DateTime]::UtcNow
    if ($cert.NotBefore.ToUniversalTime() -gt $now -or $cert.NotAfter.ToUniversalTime() -le $now) { throw 'R5_LAB_PROFILE_CA_EXPIRED' }
  } catch { throw 'R5_LAB_PROFILE_CA_INVALID' }
  finally { if ($null -ne $cert) { $cert.Dispose() } }

  $dbRaw = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_CHECKPOINT_DB_URL', 'Process')
  try { $db = [Uri]$dbRaw } catch { throw 'R5_LAB_PROFILE_CHECKPOINT_URL_INVALID' }
  $userInfo = [Uri]::UnescapeDataString($db.UserInfo)
  $query = @{}
  $queryText = $db.Query.TrimStart('?')
  if ($db.Scheme -notin @('postgres','postgresql') -or $db.Host -cne 'aws-1-us-east-1.pooler.supabase.com' -or $db.Port -ne 5432 -or
      $db.AbsolutePath -cne '/postgres' -or $userInfo -cnotmatch '^multiplan_stage7_checkpoint_login\.uttzuegoegquowakyfoh:.+$' -or
      $queryText -cne 'sslmode=verify-full' -or $db.Fragment) { throw 'R5_LAB_PROFILE_CHECKPOINT_TLS_TARGET_INVALID' }

  $endpoint = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT', 'Process')
  try { $endpointUri = [Uri]$endpoint } catch { throw 'R5_LAB_PROFILE_CERTIFIED_ENDPOINT_INVALID' }
  if ($endpointUri.Scheme -cne 'https' -or $endpointUri.Host -cne 'uttzuegoegquowakyfoh.supabase.co' -or
      $endpointUri.AbsolutePath -cne '/functions/v1/plan-project-blueprint-v1-shadow' -or $endpointUri.Query -or $endpointUri.Fragment -or $endpointUri.UserInfo) {
    throw 'R5_LAB_PROFILE_CERTIFIED_ENDPOINT_INVALID'
  }

  $script:codeVersion = Get-R5CodeVersion
  Write-Host 'R5_LAB_LOCAL_PROFILE=PASS (LAB URL, publishable key, DPAPI key formats, checkpoint login/TLS/CA, certified endpoint, versions)'
}

function Get-R5CodeVersion {
  $previousStage = $script:stage
  $script:stage = 'CODE_VERSION_DERIVATION'
  $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $node) { $node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 }
  if (-not $node -or -not (Test-Path -LiteralPath $node.Source -PathType Leaf)) { throw 'R5_LAB_NODE_NOT_FOUND' }
  $expression = "import {localReviewCodeVersion} from './shadow/pipeline-v1/local-review-checkpoint.mjs'; process.stdout.write(localReviewCodeVersion());"
  $oldPreference = $ErrorActionPreference
  Push-Location -LiteralPath $script:repoRoot
  try { $ErrorActionPreference = 'Continue'; $output = @(& $node.Source '--input-type=module' '-e' $expression 2>&1); $exitCode = $LASTEXITCODE }
  catch { throw 'R5_LAB_CODE_VERSION_DERIVATION_FAILED' }
  finally { $ErrorActionPreference = $oldPreference; Pop-Location }
  $value = (@($output | ForEach-Object { [string]$_ }) -join '').Trim()
  if ($exitCode -ne 0 -or $value -cnotmatch '^[a-f0-9]{64}$') { throw 'R5_LAB_CODE_VERSION_DERIVATION_FAILED' }
  $script:stage = $previousStage
  return $value
}

function Assert-LabRuntimePage {
  $script:stage = 'LOCAL_SERVER_PREFLIGHT'
  $listeners = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 62047 -ErrorAction SilentlyContinue)
  if ($listeners.Count -eq 0) { throw 'R5_LOCAL_LAB_SERVER_NOT_LISTENING' }
  if (@($listeners | Select-Object -ExpandProperty OwningProcess -Unique).Count -ne 1) { throw 'R5_LOCAL_LAB_SERVER_AMBIGUOUS' }
  $health = Invoke-WebRequest -UseBasicParsing -Method Get -Uri 'http://127.0.0.1:62047/health' -TimeoutSec 5 -MaximumRedirection 0 -ErrorAction Stop
  if ([int]$health.StatusCode -ne 200) { throw 'R5_LOCAL_LAB_HEALTH_FAILED' }
  try { $healthBody = ConvertFrom-Json -InputObject ([string]$health.Content) -ErrorAction Stop } catch { throw 'R5_LOCAL_LAB_HEALTH_INVALID' }
  foreach ($capability in @('canonicalGeneration','canonicalReview','canonicalDocx','canonicalHistory')) {
    if ($healthBody.$capability -ne $true) { throw 'R5_LOCAL_LAB_FULL_RUNTIME_NOT_READY' }
  }
  if ($script:labCandidateVersionAdmission -and ($healthBody.r5WindowScoped -ne $true -or $healthBody.r5CodeVersion -cne $script:codeVersion)) {
    throw 'R5_LAB_CANDIDATE_LISTENER_VERSION_MISMATCH'
  }
  $page = Invoke-WebRequest -UseBasicParsing -Method Get -Uri 'http://127.0.0.1:62047/' -TimeoutSec 5 -MaximumRedirection 0 -ErrorAction Stop
  $html = [string]$page.Content
  if ([int]$page.StatusCode -ne 200 -or -not $html.Contains($script:labRef) -or $html.Contains($script:productionRef) -or
      -not $html.Contains('data-plan-run-preflight="1"') -or -not $html.Contains('safeNewRetry')) {
    throw 'R5_LOCAL_LAB_PAGE_OR_CLIENT_VERSION_INVALID'
  }
  Write-Host 'R5_LAB_LOCAL_SERVER=PASS (62047 loopback; generation, review, history, DOCX and LAB-only UI routes)'
}

function Get-SafeR5ErrorCode([string]$Message) {
  if ($Message -cmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { return $Message }
  return 'R5_LAB_UNEXPECTED_FAILURE'
}

function Close-LabAdmission {
  $script:stage = 'REMOTE_CLEANUP'
  # Every gate is shut first. Keep initializer gate names that existed before
  # the run, but force them to 0; restore absent gate names to absent.
  $closed = [ordered]@{
    MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'
    MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'
    MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='0'
    MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED='0'
    MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED='0'
  }
  Set-LabSecrets -Values $closed
  $remove = @($script:temporarySecretNames)
  foreach ($gate in $script:gateNames) {
    if ($script:gateNamesPresentAtStart -contains $gate) { $remove = @($remove | Where-Object { $_ -cne $gate }) }
  }
  Unset-LabSecrets $remove

  $after = Get-LabSecretNames
  if ($after -isnot [Collections.Generic.HashSet[string]]) { throw 'R5_LAB_SECRET_COLLECTION_INVALID' }
  foreach ($name in $script:temporarySecretNames) { if ($after.Contains($name)) { throw 'R5_LAB_TEMPORARY_SECRET_CLEANUP_UNCONFIRMED' } }
  foreach ($gate in $script:gateNames) {
    if ($script:gateNamesPresentAtStart -contains $gate) {
      if (-not $after.Contains($gate)) { throw 'R5_LAB_GATE_BASELINE_RESTORE_UNCONFIRMED' }
    } elseif ($after.Contains($gate)) { throw 'R5_LAB_GATE_BASELINE_RESTORE_UNCONFIRMED' }
  }
  $script:cleanupOk = $true
}

function Test-R5ExistingGateBaseline([Collections.Generic.HashSet[string]]$RemoteNames) {
  # The integrated journal-based manager must verify all five closed gates
  # and the pinned version pair, including when names are missing. The
  # adapter saves and re-reads the DPAPI journal before its first POST.
  if ($script:labManagedAdmissionMode) {
    if (-not $script:labCliAdapterMode -or -not $script:labCanonicalVersionsPinned -or
        -not $script:labRemoteRestoreAction -or -not $script:labExistingGateBaselineAction) { return $false }
    try { return [bool](& $script:labExistingGateBaselineAction) }
    catch {
      Write-Host ('R5_LAB_MANAGED_BASELINE_ERROR=' + (Get-SafeR5ErrorCode $_.Exception.Message))
      return $false
    }
  }
  $existing=@($script:gateNames | Where-Object {
    $_ -in @('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED') -and
    $RemoteNames.Contains($_)
  })
  if ($existing.Count -eq 0) { return $true }
  # The CLI only lists names, so it can never establish safe values. Permit
  # collisions solely when the integrated Management API manager has captured
  # an encrypted baseline and independently re-read/verified exact values.
  if (-not $script:labCliAdapterMode -or -not $script:R5WindowMode -or -not $script:R5BackupCreated -or
      -not $script:labExistingGateBaselineAction -or -not (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) { return $false }
  try { return [bool](& $script:labExistingGateBaselineAction) }
  catch { return $false }
}

function Get-R5OperatorValue([string]$Prompt) { return (Read-Host $Prompt) }
function Write-R5Diagnostic([string]$Line) { Write-Host $Line }
function Wait-R5WindowStart([DateTime]$StartAt) { while ([DateTime]::UtcNow -lt $StartAt) { Start-Sleep -Milliseconds 250 } }
function Write-R5WindowState([string]$OwnerId, [string]$RunId, [string]$StartsAt, [string]$ExpiresAt,[switch]$ExistingRun) {
  $directory = Split-Path -Parent $script:windowStatePath
  if (-not (Test-Path -LiteralPath $directory -PathType Container)) { throw 'R5_LAB_WINDOW_STATE_DIRECTORY_MISSING' }
  if ((Test-Path -LiteralPath $script:windowStatePath) -or (Test-Path -LiteralPath $script:windowVerifiedPath)) { throw 'R5_LAB_STALE_WINDOW_STATE' }
  $state = [ordered]@{ owner_id=$OwnerId; initialization_id=$RunId; starts_at=$StartsAt; expires_at=$ExpiresAt }
  if ($script:labPauseAfterFirstStage) { $state['pause_after_first_stage'] = $true }
  if ($ExistingRun) { $state['existing_run'] = $true }
  $payload = $state | ConvertTo-Json -Compress
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl = New-Object Security.AccessControl.FileSecurity
  $acl.SetAccessRuleProtection($true, $false)
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'Allow')))
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new('S-1-5-18'), 'FullControl', 'Allow')))
  $stream = [IO.File]::Open($script:windowStatePath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
  $stream.Dispose()
  $script:windowStateCreated = $true
  Set-Acl -LiteralPath $script:windowStatePath -AclObject $acl -ErrorAction Stop
  [IO.File]::WriteAllText($script:windowStatePath, $payload, [Text.UTF8Encoding]::new($false))
  $actual = Get-Acl -LiteralPath $script:windowStatePath -ErrorAction Stop
  if (-not $actual.AreAccessRulesProtected -or $actual.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) { throw 'R5_LAB_WINDOW_STATE_ACL_REJECTED' }
}
function Test-R5WindowProbePassed([string]$RunId,[DateTime]$StartsAt,[DateTime]$ExpiresAt) {
  if (-not (Test-Path -LiteralPath $script:windowVerifiedPath -PathType Leaf)) { return $false }
  try {
    $proof = Get-Content -LiteralPath $script:windowVerifiedPath -Raw | ConvertFrom-Json -ErrorAction Stop
    $verifiedAt = [DateTimeOffset]::Parse([string]$proof.verified_at).UtcDateTime
    $proofStart = [DateTimeOffset]::Parse([string]$proof.starts_at).UtcDateTime
    $proofExpiry = [DateTimeOffset]::Parse([string]$proof.expires_at).UtcDateTime
    return ($proof.initialization_id -ceq $RunId -and $proofStart -eq $StartsAt -and $proofExpiry -eq $ExpiresAt -and
      $verifiedAt -ge $StartsAt -and $verifiedAt -lt $ExpiresAt -and $verifiedAt -le [DateTime]::UtcNow)
  } catch { return $false }
}
function Wait-R5WindowProbe([string]$RunId, [DateTime]$StartsAt, [DateTime]$ExpiresAt) {
  while ([DateTime]::UtcNow -lt $ExpiresAt) {
    if (Test-R5WindowProbePassed -RunId $RunId -StartsAt $StartsAt -ExpiresAt $ExpiresAt) { return $true }
    try { if ([Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq [ConsoleKey]::Enter) { return $false } } catch {}
    Start-Sleep -Milliseconds 300
  }
  return $false
}
function Wait-R5WindowEnd([DateTime]$ExpiresAt) {
  while ([DateTime]::UtcNow -lt $ExpiresAt) {
    try { if ([Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq [ConsoleKey]::Enter) { break } } catch {}
    Start-Sleep -Milliseconds 200
  }
}

function Resolve-R5WindowInitializationId([string]$RequestedId) {
  if ([string]::IsNullOrWhiteSpace($RequestedId)) {
    return [guid]::NewGuid().ToString('D').ToLowerInvariant()
  }
  $normalized = $RequestedId.Trim().ToLowerInvariant()
  if ($normalized -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') {
    throw 'R5_LAB_INITIALIZATION_ID_INVALID'
  }
  return $normalized
}

function Invoke-R5ControlledWindow {
  [CmdletBinding()]
  param([switch]$Open, [switch]$AckLossProbe, [string]$InitializationId)
  $script:temporaryFiles = [Collections.Generic.List[string]]::new()
  $script:remoteMutationAttempted = $false
  $script:windowStateCreated = $false
  $script:cleanupOk = $false
  $script:stage = 'REPOSITORY_PREFLIGHT'
  $ownerId = $null; $runId = $null; $remoteNames = $null; $missing = $null
  try {
    if ((Resolve-Path -LiteralPath $PSScriptRoot).Path -cne (Join-Path $script:repoRoot 'scripts\stage7-r5')) { throw 'R5_LAB_WRONG_REPOSITORY' }
    if ($script:labRef -ceq $script:productionRef) { throw 'R5_LAB_TARGET_INVALID' }

    if ($script:labCliAdapterMode) {
      # An explicitly installed transport adapter (for example the scoped
      # Management API caller) owns transport/authentication. Pin its target
      # argument exactly as the CLI path does and still exercise the same
      # adapter invocation contract used by the rest of this harness.
      $script:projectFlag = '--project-ref'
      $script:cli = 'R5_LAB_TRANSPORT_ADAPTER'
    } else { Resolve-SupabaseCli | Out-Null }
    if ($script:labCliAdapterMode) {
      # This is a local adapter capability check, not a Supabase CLI command.
      $script:stage = 'MANAGEMENT_API_TRANSPORT_PREFLIGHT'
      if (-not $script:labCliAdapter) { throw 'R5_LAB_MANAGEMENT_API_ADAPTER_MISSING' }
      $cliVersion = 'R5_MANAGEMENT_API_V1'
      $expectedTransportVersion = 'R5_MANAGEMENT_API_V1'
    } else {
      $script:stage = 'CLI_VERSION_PREFLIGHT'
      $cliVersion = (@(Invoke-LabCli -Arguments ([string[]]@('--version'))) -join '').Trim()
      $expectedTransportVersion = '3.4.0'
    }
    if ($cliVersion -ne $expectedTransportVersion) { throw 'R5_LAB_SUPABASE_CLI_VERSION_MISMATCH' }

    Assert-LabLocalProfile
    $script:stage = 'MANAGEMENT_API_SECRET_READ_PREFLIGHT'
    $remoteNames = Get-LabSecretNames
    if ($remoteNames -isnot [Collections.Generic.HashSet[string]]) { throw 'R5_LAB_SECRET_COLLECTION_INVALID' }

    $mustExist = @(
      'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64', 'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64',
      'MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64', 'MULTIPLAN_STAGE7_R5_ASSERTION_KID',
      'MULTIPLAN_STAGE7_CANONICAL_DB_URL', 'MULTIPLAN_STAGE7_R5_DB_POOLER_HOST',
      'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL', 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_SECRET_KEYS', 'Multiplan'
    )
    $missing = @($mustExist | Where-Object { -not $remoteNames.Contains($_) })
    if ($missing.Count -gt 0) { throw ('R5_LAB_REQUIRED_SECRET_NAMES_MISSING: ' + ($missing -join ',')) }

    # Managed admission verifies the complete remote closed state. The legacy
    # path still rejects collisions without an exact encrypted baseline.
    if ($script:labManagedAdmissionMode) {
      if (-not (Test-R5ExistingGateBaseline -RemoteNames $remoteNames)) { throw 'R5_LAB_MANAGED_BASELINE_UNVERIFIED' }
    } else {
      $collisions = @()
      foreach ($gate in @('MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')) {
        if ($remoteNames.Contains($gate)) {
          if (-not (Test-R5ExistingGateBaseline -RemoteNames $remoteNames)) { $collisions += $gate }
        }
      }
      if ($collisions.Count -gt 0) { throw ('R5_LAB_TEMPORARY_SECRET_NAME_COLLISION: ' + (@($collisions | Select-Object -Unique) -join ',')) }
    }
    $script:initialSecretNames = $remoteNames
    $script:gateNamesPresentAtStart = @($script:gateNames | Where-Object { $remoteNames.Contains($_) })

    Assert-LabRuntimePage
    Write-Host 'R5_LAB_READONLY_PREFLIGHT=PASS'
    Write-Host 'R5_LAB_TARGET=uttzuegoegquowakyfoh'
    Write-Host 'R5_TEST_WINDOW_MINUTES=8'
    Write-Host ('R5_ACK_LOSS_PROBE=' + $(if ($AckLossProbe) { 'ON_IF_OPENED' } else { 'OFF' }))
    if ($script:labRemoteStateReadAction) {
      $currentRemoteState = & $script:labRemoteStateReadAction
      if ($null -eq $currentRemoteState -or $currentRemoteState.Project -cne $script:labRef) { throw 'R5_LAB_REMOTE_STATE_READ_UNCONFIRMED' }
      Write-Host ('R5_REMOTE_CURRENT_STATE=PROJECT:' + $currentRemoteState.Project + ';BASELINE:' + $currentRemoteState.Baseline + ';INITIALIZER_WINDOW:' + $currentRemoteState.InitializerWindow + ';CHECKPOINT_WINDOW:' + $currentRemoteState.CheckpointWindow + ';GATES:' + $currentRemoteState.Gates + ';VALUES:' + $currentRemoteState.Values)
    } else {
      Write-Host 'R5_REMOTE_CURRENT_STATE=UNVERIFIED;VALUES=NOT_DISPLAYED'
    }
    Write-Host ('R5_CONFIGURATION_PROPOSED=INITIALIZER_AND_R5_WORKERS_ENABLED_FOR_MAX_8_MINUTES;ACK_LOSS=' + $(if ($AckLossProbe) { 'ON' } else { 'OFF' }) + ';STATUS=NOT_APPLIED')
    if (-not $Open) { Write-Host 'R5_REMOTE_WRITES=NONE;MODE=READ_ONLY_PREFLIGHT' }
    else { Write-Host 'R5_REMOTE_WRITES=NOT_STARTED;MODE=OPEN_REQUESTED;OPERATOR_CONFIRMATION_REQUIRED' }
    if (-not $Open) { Write-Host 'R5_WINDOW_SCRIPT=PREPARED_ONLY (la ventana requiere -OpenWindow y confirmacion interactiva)'; return }

    $script:stage = 'OPERATOR_INPUT'
    $ownerInput = if ($script:labAuthorizedTeacherId) { $script:labAuthorizedTeacherId } else { Get-R5OperatorValue 'UUID Auth del docente A previamente autorizado (no contrasena/token)' }
    $ownerId = $ownerInput.Trim().ToLowerInvariant()
    if ($ownerId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') { throw 'R5_LAB_OWNER_ID_INVALID' }
    # New attempts receive a controller-minted UUID. Recovery must explicitly
    # pin the existing UUID so the UI cannot create a second plan_run.
    $runId = Resolve-R5WindowInitializationId $InitializationId
    if ([string]::IsNullOrWhiteSpace($InitializationId)) {
      $confirmationPrompt = 'Se abrira una ventana de hasta 8 minutos en LAB. Escriba OPEN LAB R5 WINDOW'
    } else {
      $confirmationPrompt = 'Se autorizara la continuacion del run existente indicado. Escriba CONTINUE EXISTING LAB R5 RUN'
    }
    $expectedConfirmation = if ([string]::IsNullOrWhiteSpace($InitializationId)) { 'OPEN LAB R5 WINDOW' } else { 'CONTINUE EXISTING LAB R5 RUN' }
    if (-not $script:labAuthorizedTeacherId) {
      $confirmation = Get-R5OperatorValue $confirmationPrompt
      if ($confirmation -cne $expectedConfirmation) { throw 'R5_LAB_WINDOW_NOT_CONFIRMED' }
    } elseif (-not $script:labCliAdapterMode -or -not $script:labPauseAfterFirstStage -or $AckLossProbe) {
      throw 'R5_LAB_APPROVED_WINDOW_SCOPE_INVALID'
    }

    $startsDate = [DateTime]::UtcNow.AddMinutes(1)
    $startsDate = $startsDate.AddTicks(-($startsDate.Ticks % [TimeSpan]::TicksPerMillisecond))
    $expiresDate = $startsDate.AddMinutes($script:windowMinutes)
    if (($expiresDate - $startsDate).TotalSeconds -gt 600) { throw 'R5_LAB_WINDOW_TOO_LONG' }
    $startsAt = $startsDate.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'")
    $expiresAt = $expiresDate.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'")

    $script:stage = 'REMOTE_CLOSED_CONFIGURATION'
    $closedConfiguration = [ordered]@{
      MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='0'
      MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='0'
      MULTIPLAN_PLAN_RUN_TEST_USER_ID=$ownerId
      MULTIPLAN_PLAN_RUN_TEST_RUN_ID=$runId
      MULTIPLAN_PLAN_RUN_TEST_STARTS_AT=$startsAt
      MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT=$expiresAt
      MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='0'
      MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED='0'
      MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT=$startsAt
      MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT=$expiresAt
      MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED='0'
    }
    if (-not $script:labCanonicalVersionsPinned) {
      $closedConfiguration['MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON']=$script:versionsJson
      $closedConfiguration['MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION']=$script:codeVersion
    }
    Set-LabSecrets -Values $closedConfiguration
    Write-Host 'R5_CONFIGURATION_APPLIED=GATES_CLOSED;TEST_WINDOW_SCHEDULED;DPAPI_BASELINE_RESTORATION_ARMED'
    Write-R5WindowState -OwnerId $ownerId -RunId $runId -StartsAt $startsAt -ExpiresAt $expiresAt -ExistingRun:([bool]$InitializationId)
    Wait-R5WindowStart $startsDate

    $script:stage = 'REMOTE_WORKER_ACTIVATION'
    Set-LabSecrets -Values ([ordered]@{
      MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED='1'
      MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED='1'
      MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED=$(if ($AckLossProbe) { '1' } else { '0' })
      MULTIPLAN_R5_LAB_INITIALIZER_RELEASE='1'
    })
    $script:stage = 'REMOTE_INITIALIZER_ACTIVATION'
    Set-LabSecrets -Values ([ordered]@{ MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED='1' })
    Write-Host 'R5_CONFIGURATION_APPLIED=GATES_OPEN;EFFECTIVE_AUTHORIZATION=UNVERIFIED;WAITING_FOR_AUTHENTICATED_NONMUTATING_PROBE'
    Write-Host 'En la pestana autenticada de A, pulsa Comprobar ventana R5 para validar esta ventana sin iniciar generacion.'
    Write-Host 'El probe solo envía contratos deliberadamente inválidos; no crea plan_runs ni llama proveedores. Presiona Enter para cerrar sin generar.'
    $script:stage = 'WAITING_FOR_AUTHENTICATED_PROBE'
    if (-not (Wait-R5WindowProbe -RunId $runId -StartsAt $startsDate -ExpiresAt $expiresDate)) { throw 'R5_LAB_WINDOW_PROBE_NOT_CONFIRMED' }
    Write-Host 'R5_LAB_WINDOW_EFFECTIVE_AUTHORIZED=PASS (initializer, canonical worker, checkpoint harness; teacher JWT and authorized UUID verified)'
    Write-Host ('R5_LAB_WINDOW=OPEN (maximo 8 minutos; probe de perdida de ACK ' + $(if ($AckLossProbe) { 'habilitado' } else { 'apagado' }) + ')')
    Write-Host 'La solicitud de generación de la pestaña ya está autorizada para continuar. Presiona Enter al concluir; cierre automático al vencer.'
    $script:stage = 'WAITING_FOR_OPERATOR'
    Wait-R5WindowEnd -ExpiresAt $expiresDate
  } catch {
    $safe = Get-SafeR5ErrorCode $_.Exception.Message
    $type = $_.Exception.GetType().Name
    $line = 0
    if ($_.InvocationInfo -and $_.InvocationInfo.ScriptLineNumber) { $line = [int]$_.InvocationInfo.ScriptLineNumber }
    Write-R5Diagnostic ('R5_LAB_WINDOW_ERROR_STAGE=' + $script:stage)
    Write-R5Diagnostic ('R5_LAB_WINDOW_ERROR_CODE=' + $safe)
    Write-R5Diagnostic ('R5_LAB_WINDOW_EXCEPTION_TYPE=' + $type)
    Write-R5Diagnostic ('R5_LAB_WINDOW_ERROR_LINE=' + $line)
    $global:LASTEXITCODE = 1
    throw $safe
  } finally {
    if ($script:remoteMutationAttempted) {
      try {
        if ($script:labRemoteRestoreAction) { & $script:labRemoteRestoreAction }
        else { Close-LabAdmission }
      } catch {
        $script:cleanupOk = $false
        Write-R5Diagnostic ('R5_LAB_CLEANUP_ERROR_TYPE=' + $_.Exception.GetType().Name)
        if ($_.InvocationInfo -and $_.InvocationInfo.ScriptLineNumber) { Write-R5Diagnostic ('R5_LAB_CLEANUP_ERROR_LINE=' + [int]$_.InvocationInfo.ScriptLineNumber) }
      }
      if ($script:cleanupOk) { Write-Host 'R5_LAB_ADMISSION_CLOSED=PASS' }
      else { Write-Host 'R5_LAB_ADMISSION_CLOSED=UNCONFIRMED; detener la prueba y no usar R5 hasta confirmar el cierre remoto; la bandera CANONICAL puede seguir activa' }
    }
    foreach ($path in $script:temporaryFiles) { Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue }
    if ($script:windowStateCreated -and $script:cleanupOk) {
      foreach ($path in @($script:windowStatePath,$script:windowVerifiedPath)) { Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue }
      $script:windowStateCreated = $false
    }
    $ownerId = $null; $runId = $null; $remoteNames = $null; $missing = $null
    $script:versionsJson = $null; $script:codeVersion = $null
  }
}

if (-not $DotSourceOnly -and $env:MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY -ne '1') {
  Invoke-R5ControlledWindow -Open:$OpenWindow -AckLossProbe:$EnableAckLossProbe -InitializationId $InitializationId
}
