[CmdletBinding()]
param(
  [switch]$Configure,
  [switch]$Window,
  [switch]$Stop,
  [switch]$RestartForR5,
  [switch]$EnableAckLossProbe,
  [switch]$NoBrowser,
  [switch]$RunServerChild,
  [switch]$LibraryOnly
)

$ErrorActionPreference = 'Stop'
$script:RepoRoot = 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$script:ProjectRef = 'uttzuegoegquowakyfoh'
$script:ProjectUrl = 'https://uttzuegoegquowakyfoh.supabase.co'
$script:ProductionRef = 'dvcrwzxznuqongutnifn'
$script:CheckpointHost = 'aws-1-us-east-1.pooler.supabase.com'
$script:CheckpointLogin = 'multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh'
$script:CaPath = 'C:\Users\Sanchez O\Downloads\prod-ca-2021.crt'
$script:ShadowEndpoint = 'https://uttzuegoegquowakyfoh.supabase.co/functions/v1/plan-project-blueprint-v1-shadow'
$script:Vault = Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Coordinator-Complete-20261125'
$script:CheckpointPasswordFile = Join-Path $script:Vault 'checkpoint-password.dpapi'
$script:ProfileHome = Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Profile'
$script:ProfileFile = Join-Path $script:ProfileHome 'lab-profile.json'
$script:LoadScript = Join-Path $PSScriptRoot 'load-lab-profile.ps1'
$script:StartScript = Join-Path $PSScriptRoot 'start-lab-isolated.ps1'
$script:WindowScript = Join-Path $PSScriptRoot 'Invoke-R5ManagementWindow.ps1'
$script:OriginalEnvironment = @{}
$script:SecretEnvironmentNames = @(
  'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64',
  'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_CHECKPOINT_DB_URL'
)
$script:ProtectedFilePaths = @()

function Assert-Repo {
  $root = (Resolve-Path -LiteralPath $PSScriptRoot).Path
  while ((Split-Path -Leaf $root) -ne 'multiplan-consolidation-r1-test') {
    $parent = Split-Path -Parent $root
    if ([string]::IsNullOrWhiteSpace($parent) -or $parent -ceq $root) { throw 'R5_LAB_WRONG_REPOSITORY' }
    $root = $parent
  }
  $integratedRoot = Join-Path $env:USERPROFILE '.codex\worktrees\multiplan-integrated-r5\multiplan-consolidation-r1-test'
  if ($root -ceq $integratedRoot) { $script:RepoRoot=$integratedRoot }
  elseif ($root -cne $script:RepoRoot) { throw 'R5_LAB_WRONG_REPOSITORY' }
}

function Get-CurrentSid { return [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }

function New-PrivateDirectory([string]$Path) {
  if (Test-Path -LiteralPath $Path -PathType Container) { Assert-PrivatePath $Path -Directory; return }
  [void](New-Item -ItemType Directory -Path $Path -Force)
  $sid = Get-CurrentSid
  $acl = New-Object Security.AccessControl.DirectorySecurity
  $acl.SetOwner([Security.Principal.SecurityIdentifier]::new($sid))
  $acl.SetAccessRuleProtection($true,$false)
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new($sid),'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new('S-1-5-18'),'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
  Set-Acl -LiteralPath $Path -AclObject $acl -ErrorAction Stop
  Assert-PrivatePath $Path -Directory
}

function Assert-PrivatePath([string]$Path,[switch]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'R5_LAB_PROFILE_FILE_MISSING' }
  $acl = Get-Acl -LiteralPath $Path -ErrorAction Stop
  $sid = Get-CurrentSid
  if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $sid) { throw 'R5_LAB_PROFILE_ACL_REJECTED' }
  if ($Directory -and -not $acl.AreAccessRulesProtected) { throw 'R5_LAB_PROFILE_ACL_REJECTED' }
  foreach ($rule in $acl.Access) {
    $ruleSid = $rule.IdentityReference
    if ($ruleSid -isnot [Security.Principal.SecurityIdentifier]) { $ruleSid = $ruleSid.Translate([Security.Principal.SecurityIdentifier]) }
    if ($ruleSid.Value -notin @($sid,'S-1-5-18')) { throw 'R5_LAB_PROFILE_ACL_REJECTED' }
  }
}

function Write-PrivateFile([string]$Path,[string]$Text,[switch]$ReplaceExisting) {
  if ((Test-Path -LiteralPath $Path) -and -not $ReplaceExisting) { throw 'R5_LAB_PROFILE_REFUSE_OVERWRITE' }
  $temp = Join-Path (Split-Path -Parent $Path) ('.r5-' + [guid]::NewGuid().ToString('N') + '.tmp')
  $stream = [IO.File]::Open($temp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $stream.Dispose()
  $sid = Get-CurrentSid
  $acl = New-Object Security.AccessControl.FileSecurity
  $acl.SetOwner([Security.Principal.SecurityIdentifier]::new($sid))
  $acl.SetAccessRuleProtection($true,$false)
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new($sid),'FullControl','Allow')))
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new('S-1-5-18'),'FullControl','Allow')))
  try {
    Set-Acl -LiteralPath $temp -AclObject $acl -ErrorAction Stop
    Assert-PrivatePath $temp
    [IO.File]::WriteAllText($temp,$Text,[Text.UTF8Encoding]::new($false))
    Assert-PrivatePath $temp
    if ($ReplaceExisting) {
      if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'R5_LAB_PROFILE_REPAIR_TARGET_MISSING' }
      [IO.File]::Replace($temp,$Path,$null)
    } else {
      if (Test-Path -LiteralPath $Path) { throw 'R5_LAB_PROFILE_REFUSE_OVERWRITE' }
      [IO.File]::Move($temp,$Path)
    }
    Assert-PrivatePath $Path
  } finally { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
}

function Get-R5DpapiSecureString {
  Assert-PrivatePath $script:Vault -Directory
  $path = Join-Path $script:Vault 'checkpoint-password.dpapi'
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
  Assert-PrivatePath $path
  return (Read-DpapiSecureString $path)
}

function Read-DpapiSecureString([string]$Path) {
  Assert-PrivatePath $Path
  $cipher = [IO.File]::ReadAllText($Path)
  try { return (ConvertTo-SecureString -String $cipher -ErrorAction Stop) }
  catch { throw 'R5_LAB_CHECKPOINT_DPAPI_DECRYPT_FAILED' }
  finally { $cipher = $null }
}

function Write-DpapiSecureString([Security.SecureString]$Value,[string]$Path) {
  if (Test-Path -LiteralPath $Path) { throw 'R5_LAB_PROFILE_REFUSE_OVERWRITE' }
  $cipher = ConvertFrom-SecureString -SecureString $Value -ErrorAction Stop
  try { Write-PrivateFile $Path $cipher }
  finally { $cipher = $null }
}

function Get-SecureText([Security.SecureString]$Secure) {
  $pointer = [IntPtr]::Zero
  try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally { if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) } }
}

function Test-PublishableKey([string]$Key) {
  $script:PublicKeyCheckFailure = 'R5_LAB_PUBLISHABLE_KEY_FORMAT_INVALID'
  if ($Key -cnotmatch '^sb_publishable_[A-Za-z0-9_-]+$') { return $false }
  $response = $null
  try {
    $response = Invoke-WebRequest -Uri ($script:ProjectUrl + '/auth/v1/settings') -Method Get -Headers @{apikey=$Key} -TimeoutSec 15 -UseBasicParsing -ErrorAction Stop
    if ([int]$response.StatusCode -eq 200) { $script:PublicKeyCheckFailure = $null; return $true }
    $script:PublicKeyCheckFailure = 'R5_LAB_PUBLISHABLE_KEY_REJECTED_BY_LAB'
    return $false
  } catch {
    $status = 0
    try { $status = [int]$_.Exception.Response.StatusCode } catch {}
    if ($status -in @(401,403)) { $script:PublicKeyCheckFailure = 'R5_LAB_PUBLISHABLE_KEY_REJECTED_BY_LAB' }
    elseif ($_.Exception.Message -match '(?i)certificate|ssl|tls') { $script:PublicKeyCheckFailure = 'R5_LAB_AUTH_ENDPOINT_TLS_FAILED' }
    elseif ($_.Exception.Message -match '(?i)name resolution|no such host|could not resolve') { $script:PublicKeyCheckFailure = 'R5_LAB_AUTH_ENDPOINT_DNS_FAILED' }
    else { $script:PublicKeyCheckFailure = 'R5_LAB_AUTH_ENDPOINT_UNAVAILABLE' }
    return $false
  } finally { $response = $null }
}

function ConvertTo-R5Versions([string]$Text) {
  try { $value = ConvertFrom-Json -InputObject $Text -ErrorAction Stop }
  catch { throw 'R5_LAB_VERSIONS_JSON_INVALID' }
  if ($null -eq $value -or $value -is [Array] -or $value.canonical_store -cne 'POSTGRES_CANONICAL_V1') { throw 'R5_LAB_VERSIONS_CONTRACT_INVALID' }
  foreach ($property in $value.PSObject.Properties) {
    if ($property.Name -cnotmatch '^[a-z][a-z0-9_]{0,50}$') { throw 'R5_LAB_VERSIONS_CONTRACT_INVALID' }
  }
  return (ConvertTo-Json -InputObject $value -Depth 32 -Compress)
}

function Get-R5ContractVersions {
  $contracts = @(
    (Join-Path $script:RepoRoot 'lib\consolidation-r1\r5-initialization-runtime.mjs'),
    (Join-Path $script:RepoRoot 'supabase\functions\multiplan-stage7-worker-canonical-r5-lab\vendor\worker-core.mjs'),
    (Join-Path $script:RepoRoot 'supabase\functions\multiplan-stage7-checkpoint-harness-r5-lab\checkpoint-core.mjs')
  )
  foreach ($contract in $contracts) {
    if (-not (Test-Path -LiteralPath $contract -PathType Leaf)) { throw 'R5_LAB_VERSION_CONTRACT_SOURCE_MISSING' }
    $text = [IO.File]::ReadAllText($contract)
    if ($text -notmatch '(?is)canonical_store.{0,100}POSTGRES_CANONICAL_V1') { throw 'R5_LAB_VERSION_CONTRACT_UNVERIFIED' }
  }
  # These runtime contracts require canonical_store as the only environment
  # version discriminator; checkpoint/code versions are bound per attempt.
  return (ConvertTo-R5Versions '{"canonical_store":"POSTGRES_CANONICAL_V1"}')
}

function Resolve-Psql {
  $fromPath = Get-Command psql.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($fromPath -and (Test-Path -LiteralPath $fromPath.Source -PathType Leaf)) {
    $version = @(& $fromPath.Source --version 2>$null) -join ''
    if ($version -match '\b17\.12\b') { return $fromPath.Source }
  }
  $portable = Join-Path $env:USERPROFILE 'multiplan-consolidation-r1-test\artifacts\postgres-local-test-20261117\portable\pgsql\bin\psql.exe'
  if (Test-Path -LiteralPath $portable -PathType Leaf) {
    $version = @(& $portable --version 2>$null) -join ''
    if ($version -match '\b17\.12\b') { return $portable }
  }
  throw 'R5_LAB_PSQL_17_NOT_FOUND'
}

function Test-CheckpointConnection([Security.SecureString]$Password) {
  if (-not (Test-Path -LiteralPath $script:CaPath -PathType Leaf)) { throw 'R5_LAB_CA_FILE_MISSING' }
  $psql = Resolve-Psql
  $plain = Get-SecureText $Password
  $previous = @{}
  foreach ($name in @('PGPASSWORD','PGSSLMODE','PGSSLROOTCERT','PGCONNECT_TIMEOUT')) { $previous[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
  try {
    [Environment]::SetEnvironmentVariable('PGPASSWORD',$plain,'Process')
    [Environment]::SetEnvironmentVariable('PGSSLMODE','verify-full','Process')
    [Environment]::SetEnvironmentVariable('PGSSLROOTCERT',$script:CaPath,'Process')
    [Environment]::SetEnvironmentVariable('PGCONNECT_TIMEOUT','10','Process')
    $oldPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'Continue'
      # Keep the pooler login's project suffix intact. The server-side
      # current_user intentionally returns the underlying restricted role.
      $psqlArguments = [string[]]@('-X','-w','-qAt','-h',$script:CheckpointHost,'-p','5432','-U',$script:CheckpointLogin,'-d','postgres','-v','ON_ERROR_STOP=1','-c','select current_user')
      $output = @(& $psql @psqlArguments 2>&1)
      $exitCode = $LASTEXITCODE
    } catch { throw 'R5_LAB_CHECKPOINT_CONNECTION_FAILED' }
    finally { $ErrorActionPreference = $oldPreference }
    if ($exitCode -ne 0) {
      $diagnostic = (@($output | ForEach-Object {[string]$_}) -join "`n")
      if ($diagnostic -match '(?i)password authentication failed') { throw 'R5_LAB_CHECKPOINT_AUTH_REJECTED' }
      if ($diagnostic -match '(?i)certificate|ssl|tls|root certificate') { throw 'R5_LAB_CHECKPOINT_TLS_FAILED' }
      if ($diagnostic -match '(?i)could not translate host|name or service not known|no such host') { throw 'R5_LAB_CHECKPOINT_DNS_FAILED' }
      if ($diagnostic -match '(?i)timeout|connection refused|could not connect') { throw 'R5_LAB_CHECKPOINT_NETWORK_FAILED' }
      throw 'R5_LAB_CHECKPOINT_CONNECTION_FAILED'
    }
    $actual = (@($output | ForEach-Object {[string]$_}) -join '').Trim()
    if ($actual -cne "multiplan_stage7_checkpoint_login") { throw 'R5_LAB_CHECKPOINT_ROLE_MISMATCH' }
    Write-Host 'R5_CHECKPOINT_AUTH_TLS=PASS (restricted login, IPv4 pooler host, verify-full, CA, read-only SELECT current_user)'
  } finally {
    foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name,$previous[$name],'Process') }
    $plain = $null; $output = $null; $diagnostic = $null; $actual = $null
  }
}

function Save-ProfileFromPrompt {
  if (-not (Test-Path -LiteralPath $script:Vault -PathType Container)) { throw 'R5_LAB_DPAPI_VAULT_NOT_FOUND' }
  $key = $null
  $repairPublicKey = $false
  if (Test-Path -LiteralPath $script:ProfileFile -PathType Leaf) {
    Assert-PrivatePath $script:ProfileHome -Directory
    Assert-PrivatePath $script:ProfileFile
    try { $existing = Get-Content -LiteralPath $script:ProfileFile -Raw | ConvertFrom-Json -ErrorAction Stop }
    catch { throw 'R5_LAB_PROFILE_JSON_INVALID' }
    $key = [string]$existing.publishable_key
    $versionsJson = ConvertTo-R5Versions ([string]$existing.versions_json)
    if ($existing.project_ref -cne $script:ProjectRef -or $existing.supabase_url -cne $script:ProjectUrl -or $existing.certified_endpoint -cne $script:ShadowEndpoint) { throw 'R5_LAB_PROFILE_TARGET_MISMATCH' }
    if (-not (Test-PublishableKey $key)) {
      if ($script:PublicKeyCheckFailure -ne 'R5_LAB_PUBLISHABLE_KEY_REJECTED_BY_LAB' -and $script:PublicKeyCheckFailure -ne 'R5_LAB_PUBLISHABLE_KEY_FORMAT_INVALID') { throw $script:PublicKeyCheckFailure }
      $key = (Read-Host 'La clave publicable guardada fue rechazada; introduce la clave publicable validada de MULTIPLAN-LAB').Trim()
      if (-not (Test-PublishableKey $key)) { throw $script:PublicKeyCheckFailure }
      $repairPublicKey = $true
    }
  } else {
    $key = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEY','Process')
    if (-not (Test-PublishableKey $key)) {
      if ($script:PublicKeyCheckFailure -notin @('R5_LAB_PUBLISHABLE_KEY_REJECTED_BY_LAB','R5_LAB_PUBLISHABLE_KEY_FORMAT_INVALID')) { throw $script:PublicKeyCheckFailure }
      $key = (Read-Host 'Introduce una vez la clave publicable valida de MULTIPLAN-LAB').Trim()
      if (-not (Test-PublishableKey $key)) { throw $script:PublicKeyCheckFailure }
    }
    $versionsJson = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_VERSIONS_JSON','Process')
    if ([string]::IsNullOrWhiteSpace($versionsJson)) { $versionsJson = Get-R5ContractVersions }
    else { $versionsJson = ConvertTo-R5Versions $versionsJson }
  }

  $password = Get-R5DpapiSecureString
  $newPassword = $false
  try {
    if ($null -eq $password) { $password = Read-Host 'Contrasena original del login checkpoint (entrada protegida, una vez)' -AsSecureString; $newPassword = $true }
    if ($password.Length -lt 1) { throw 'R5_LAB_CHECKPOINT_PASSWORD_EMPTY' }
    Test-CheckpointConnection $password

    if ($newPassword) {
      Assert-PrivatePath $script:Vault -Directory
      Write-DpapiSecureString $password $script:CheckpointPasswordFile
      Write-Host 'R5_CHECKPOINT_PASSWORD_DPAPI=CREATED (CurrentUser; ACL restricted)'
    }
    if (-not (Test-Path -LiteralPath $script:ProfileFile -PathType Leaf)) {
      New-PrivateDirectory $script:ProfileHome
      $profile = [ordered]@{
        schema = 'MULTIPLAN_LAB_PROFILE_V1'
        project_ref = $script:ProjectRef
        supabase_url = $script:ProjectUrl
        publishable_key = $key
        versions_json = $versionsJson
        certified_endpoint = $script:ShadowEndpoint
        checkpoint_host = $script:CheckpointHost
        checkpoint_login = $script:CheckpointLogin
        checkpoint_port = 5432
        checkpoint_database = 'postgres'
        checkpoint_tls = 'verify-full'
        ca_path = $script:CaPath
      }
      $encoded = ConvertTo-Json -InputObject $profile -Depth 10 -Compress
      Write-PrivateFile $script:ProfileFile $encoded
      Write-Host 'R5_LAB_PROFILE_PERSISTED=PASS (public configuration only; private checkpoint password is DPAPI encrypted)'
      $profile = $null; $encoded = $null
    } elseif ($repairPublicKey) {
      $existing.publishable_key = $key
      $encoded = ConvertTo-Json -InputObject $existing -Depth 10 -Compress
      Write-PrivateFile $script:ProfileFile $encoded -ReplaceExisting
      Write-Host 'R5_LAB_PUBLIC_KEY_PROFILE_REPAIRED=PASS (LAB Auth returned HTTP 200; no private key changed)'
    } else { Write-Host 'R5_LAB_PROFILE_PERSISTED=REUSED (no overwrite)' }
  } finally {
    if ($null -ne $password) { $password.Dispose() }
    $password = $null; $key = $null; $versionsJson = $null; $existing = $null; $profile = $null; $encoded = $null
  }
}

function Set-ProcessProfile {
  Assert-PrivatePath $script:ProfileHome -Directory
  Assert-PrivatePath $script:ProfileFile
  try { $profile = Get-Content -LiteralPath $script:ProfileFile -Raw | ConvertFrom-Json -ErrorAction Stop }
  catch { throw 'R5_LAB_PROFILE_JSON_INVALID' }
  if ($profile.schema -cne 'MULTIPLAN_LAB_PROFILE_V1' -or $profile.project_ref -cne $script:ProjectRef -or
      $profile.supabase_url -cne $script:ProjectUrl -or $profile.certified_endpoint -cne $script:ShadowEndpoint -or
      $profile.checkpoint_host -cne $script:CheckpointHost -or $profile.checkpoint_login -cne $script:CheckpointLogin -or
      [int]$profile.checkpoint_port -ne 5432 -or $profile.checkpoint_tls -cne 'verify-full' -or $profile.ca_path -cne $script:CaPath) {
    throw 'R5_LAB_PROFILE_TARGET_MISMATCH'
  }
  $versionsJson = ConvertTo-R5Versions ([string]$profile.versions_json)
  if (-not (Test-PublishableKey ([string]$profile.publishable_key))) { throw $script:PublicKeyCheckFailure }
  $password = Get-R5DpapiSecureString
  if ($null -eq $password) { throw 'R5_LAB_CHECKPOINT_PASSWORD_NOT_CONFIGURED' }
  Test-CheckpointConnection $password
  $plain = Get-SecureText $password
  $encodedPassword = [Uri]::EscapeDataString($plain)
  $checkpointUrl = 'postgresql://' + $script:CheckpointLogin + ':' + $encodedPassword + '@' + $script:CheckpointHost + ':5432/postgres?sslmode=verify-full'
  $envValues = [ordered]@{
    SUPABASE_URL = $script:ProjectUrl
    SUPABASE_PUBLISHABLE_KEY = [string]$profile.publishable_key
    MULTIPLAN_STAGE7_R5_PUBLISHABLE_KEY = [string]$profile.publishable_key
    SUPABASE_PUBLISHABLE_KEYS = ConvertTo-Json -InputObject ([ordered]@{default=[string]$profile.publishable_key}) -Compress
    MULTIPLAN_STAGE7_R5_VERSIONS_JSON = $versionsJson
    MULTIPLAN_STAGE7_CHECKPOINT_DB_URL = $checkpointUrl
    MULTIPLAN_STAGE7_R5_CA_FILE = $script:CaPath
    MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT = $script:ShadowEndpoint
  }
  foreach ($name in $envValues.Keys) {
    $script:OriginalEnvironment[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
    [Environment]::SetEnvironmentVariable($name,[string]$envValues[$name],'Process')
  }
  foreach ($name in @('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64','MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64','MULTIPLAN_STAGE7_R5_ASSERTION_KID','MULTIPLAN_STAGE7_R5_CA_FILE')) {
    if (-not $script:OriginalEnvironment.ContainsKey($name)) { $script:OriginalEnvironment[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
  }
  $password.Dispose(); $password = $null; $plain = $null; $encodedPassword = $null; $checkpointUrl = $null; $profile = $null; $versionsJson = $null; $envValues = $null

  . $script:LoadScript -KeepProcessEnvironment
}

function Clear-ProcessProfile {
  foreach ($name in $script:OriginalEnvironment.Keys) { [Environment]::SetEnvironmentVariable($name,$script:OriginalEnvironment[$name],'Process') }
  $script:OriginalEnvironment.Clear()
}

function Test-LabServer([switch]$RequireR5) {
  $listeners = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 62047 -ErrorAction SilentlyContinue)
  if ($listeners.Count -eq 0) { return $false }
  if (@($listeners | Select-Object -ExpandProperty OwningProcess -Unique).Count -ne 1) { throw 'R5_LAB_SERVER_LISTENER_AMBIGUOUS' }
  $serverProcessId = [int]$listeners[0].OwningProcess
  $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$serverProcessId" -ErrorAction Stop
  $commandLine = [string]$processInfo.CommandLine
  if ($commandLine -notmatch '(?i)server-consolidation-r1\.mjs' -or
      $commandLine -match '(?i)sb_secret_|service_role|postgresql://[^\s]+:' -or
      $commandLine -match [regex]::Escape($script:ProductionRef)) { throw 'R5_LAB_SERVER_PROCESS_NOT_VERIFIABLE' }
  $health = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:62047/health' -TimeoutSec 5 -ErrorAction Stop
  $healthJson = ConvertFrom-Json -InputObject ([string]$health.Content) -ErrorAction Stop
  foreach ($cap in @('canonicalGeneration','canonicalReview','canonicalDocx','canonicalHistory')) { if ($healthJson.$cap -ne $true) { throw 'R5_LAB_SERVER_CAPABILITIES_INCOMPLETE' } }
  $page = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:62047/' -TimeoutSec 5 -ErrorAction Stop
  $html = [string]$page.Content
  if (-not $html.Contains($script:ProjectRef) -or $html.Contains($script:ProductionRef) -or -not $html.Contains('safeNewRetry')) { throw 'R5_LAB_SERVER_VERSION_OR_TARGET_MISMATCH' }
  if ($RequireR5) {
    if (-not $html.Contains('data-plan-run-preflight="1"')) { throw 'R5_LAB_SERVER_R5_LOCAL_FLAGS_NOT_CONFIRMED' }
    $integratedRoot = Join-Path $env:USERPROFILE '.codex\worktrees\multiplan-integrated-r5\multiplan-consolidation-r1-test'
    if ($script:RepoRoot -ceq $integratedRoot -and (($healthJson.r5WindowScoped -ne $true -and $healthJson.r5PersistentLabMode -ne $true) -or [string]$healthJson.r5CodeVersion -cnotmatch '^[0-9a-f]{64}$')) {
      throw 'R5_LAB_SERVER_R5_LOCAL_FLAGS_NOT_CONFIRMED'
    }
    if (-not $html.Contains('/api/r5/window-probe') -or -not $html.Contains('ensureR5WindowAuthorization')) { throw 'R5_LAB_SERVER_WINDOW_PROBE_NOT_READY' }
    $body = ConvertTo-Json -InputObject ([ordered]@{run_id=[guid]::NewGuid().ToString();request_id=[guid]::NewGuid().ToString()}) -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    $request = [Net.HttpWebRequest]::Create('http://127.0.0.1:62047/api/r5/attempt-initialization')
    $request.Method = 'POST'; $request.ContentType = 'application/json'; $request.ContentLength = $bytes.Length; $request.Timeout = 5000
    $requestStream = $request.GetRequestStream(); $requestStream.Write($bytes,0,$bytes.Length); $requestStream.Dispose()
    $response = $null
    try { $response = $request.GetResponse() } catch [Net.WebException] { $response = $_.Exception.Response }
    if ($null -eq $response) { throw 'R5_LAB_SERVER_R5_STATE_UNVERIFIABLE' }
    try {
      $status = [int]$response.StatusCode
      $reader = New-Object IO.StreamReader($response.GetResponseStream())
      $payload = $reader.ReadToEnd(); $reader.Dispose()
      try { $routeCode = [string](ConvertFrom-Json -InputObject $payload -ErrorAction Stop).code } catch { $routeCode = '' }
    } finally { $response.Dispose(); $body = $null; $bytes = $null; $payload = $null }
    if ($status -ne 401 -or $routeCode -cne 'R5_INITIALIZATION_AUTH_REQUIRED') { throw 'R5_LAB_SERVER_R5_LOCAL_FLAGS_NOT_CONFIRMED' }
    Write-Host 'R5_LAB_SERVER_R5_INIT_GATE=ENABLED (unauthenticated request stopped before initializer; no run/checkpoint write)'
    $probe = [Net.HttpWebRequest]::Create('http://127.0.0.1:62047/api/r5/window-probe')
    $probe.Method = 'POST'; $probe.ContentType = 'application/json'; $probeBody = [Text.Encoding]::UTF8.GetBytes('{}'); $probe.ContentLength = $probeBody.Length; $probe.Timeout = 5000
    $probeStream = $probe.GetRequestStream(); $probeStream.Write($probeBody,0,$probeBody.Length); $probeStream.Dispose()
    $probeResponse = $null
    try { $probeResponse = $probe.GetResponse() } catch [Net.WebException] { $probeResponse = $_.Exception.Response }
    if ($null -eq $probeResponse) { throw 'R5_LAB_SERVER_WINDOW_PROBE_UNVERIFIABLE' }
    try {
      $probeStatus = [int]$probeResponse.StatusCode
      $probeReader = New-Object IO.StreamReader($probeResponse.GetResponseStream())
      $probePayload = $probeReader.ReadToEnd(); $probeReader.Dispose()
      try { $probeCode = [string](ConvertFrom-Json -InputObject $probePayload -ErrorAction Stop).code } catch { $probeCode = '' }
    } finally { $probeResponse.Dispose(); $probeBody = $null; $probePayload = $null }
    if ($probeStatus -ne 401 -or $probeCode -cne 'R5_WINDOW_TEACHER_AUTH_REQUIRED') { throw 'R5_LAB_SERVER_WINDOW_PROBE_NOT_READY' }
    Write-Host 'R5_LAB_SERVER_WINDOW_PROBE=READY (unauthenticated local request stopped before any remote fetch)'
  }
  Write-Host 'R5_LAB_SERVER=REUSED (62047; expected repository entrypoint; LAB UI; all route capabilities ready)'
  return $true
}

function Start-LabServerProcess {
  $arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '" -RunServerChild'
  $child = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $arguments -WindowStyle Hidden -PassThru
  $deadline = [DateTime]::UtcNow.AddSeconds(45)
  while ([DateTime]::UtcNow -lt $deadline) {
    if ($child.HasExited) { throw 'R5_LAB_SERVER_START_CHILD_EXITED' }
    try { if (Test-LabServer -RequireR5) { Write-Host 'R5_LAB_SERVER_START=PASS (independent PowerShell process; protected profile loaded; local R5 gates checked)'; return } } catch { if ($_.Exception.Message -match '^R5_LAB_SERVER_') { throw } }
    Start-Sleep -Milliseconds 500
  }
  throw 'R5_LAB_SERVER_START_TIMEOUT'
}

function Stop-LabServer {
  $listeners = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 62047 -ErrorAction SilentlyContinue)
  if ($listeners.Count -eq 0) { Write-Host 'R5_LAB_SERVER=ALREADY_STOPPED'; return }
  if (@($listeners | Select-Object -ExpandProperty OwningProcess -Unique).Count -ne 1) { throw 'R5_LAB_SERVER_LISTENER_AMBIGUOUS' }
  $processId = [int]$listeners[0].OwningProcess
  $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction Stop
  $line = [string]$processInfo.CommandLine
  if ($line -notmatch '(?i)server-consolidation-r1\.mjs' -or $line -match [regex]::Escape('3000') -or
      $line -match '(?i)sb_secret_|service_role|postgresql://[^\s]+:' -or $line -match [regex]::Escape($script:ProductionRef)) { throw 'R5_LAB_STOP_TARGET_NOT_VERIFIABLE' }
  # Stop may target the verified pre-probe server revision so the launcher can
  # replace it. Still require the exact loopback entrypoint, healthy LAB UI,
  # unambiguous PID and the production/secret rejection checks above.
  if (-not (Test-LabServer)) { throw 'R5_LAB_STOP_TARGET_NOT_VERIFIABLE' }
  $ownedListeners = @(Get-NetTCPConnection -State Listen -OwningProcess $processId -ErrorAction Stop)
  if (-not $ownedListeners.Count -or @($ownedListeners | Where-Object { $_.LocalPort -ne 62047 -or $_.LocalAddress -cne '127.0.0.1' }).Count) {
    throw 'R5_LAB_STOP_TARGET_OWNS_OTHER_LISTENER'
  }
  Stop-Process -Id $processId -ErrorAction Stop
  $deadline = [DateTime]::UtcNow.AddSeconds(15)
  do { Start-Sleep -Milliseconds 250; $stillListening = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 62047 -ErrorAction SilentlyContinue).Count -gt 0 } while ($stillListening -and [DateTime]::UtcNow -lt $deadline)
  if ($stillListening) { throw 'R5_LAB_STOP_NOT_CONFIRMED' }
  Write-Host 'R5_LAB_SERVER_STOP=PASS (only the verified 62047 server process was stopped)'
}

if ($LibraryOnly) { return }
Assert-Repo
if (@($Configure,$Window,$Stop,$RestartForR5).Where({$_}).Count -gt 1 -or ($RunServerChild -and ($Configure -or $Window -or $Stop -or $RestartForR5)) -or ($EnableAckLossProbe -and -not $Window)) { throw 'R5_LAB_MODE_CONFLICT' }

if ($Stop) { Stop-LabServer; exit 0 }

if ($Configure) {
  try { Save-ProfileFromPrompt; Set-ProcessProfile }
  finally { Clear-ProcessProfile }
  Write-Host 'R5_LAB_CONFIGURATION=PASS; run Start-Multiplan-LAB.ps1 to start in a later session.'
  exit 0
}

try {
  if (-not (Test-Path -LiteralPath $script:ProfileFile -PathType Leaf) -or -not (Test-Path -LiteralPath $script:CheckpointPasswordFile -PathType Leaf)) {
    throw 'R5_LAB_PROFILE_NOT_CONFIGURED: ejecutar Start-Multiplan-LAB.ps1 -Configure una vez'
  }
  Set-ProcessProfile
  Write-Host 'R5_LAB_PROFILE=PASS (persistent profile loaded; credentials were not prompted again)'

  if ($RunServerChild) {
    & $script:StartScript -EnableR5ForAuthorizedLabTest
    exit 0
  }

  if ($Window) {
    if (-not (Test-LabServer -RequireR5)) { throw 'R5_LAB_SERVER_NOT_RUNNING' }
    $windowArgs = @{ OpenWindow = $true }
    if ($EnableAckLossProbe) {
      $windowArgs['EnableAckLossProbe'] = $true
    }
    & $script:WindowScript @windowArgs
    exit 0
  }

  if ($RestartForR5) {
    try { $ready = Test-LabServer -RequireR5 }
    catch {
      if ($_.Exception.Message -cne 'R5_LAB_SERVER_R5_LOCAL_FLAGS_NOT_CONFIRMED') { throw }
      Stop-LabServer
      $ready = $false
    }
    if (-not $ready) { Start-LabServerProcess }
    if (-not $NoBrowser) { Start-Process 'http://127.0.0.1:62047' }
    Write-Host 'MULTIPLAN_LAB_READY=http://127.0.0.1:62047'
    exit 0
  }

  if (-not (Test-LabServer -RequireR5)) { Start-LabServerProcess }
  if (-not $NoBrowser) { Start-Process 'http://127.0.0.1:62047' }
  Write-Host 'MULTIPLAN_LAB_READY=http://127.0.0.1:62047'
} finally { Clear-ProcessProfile }
