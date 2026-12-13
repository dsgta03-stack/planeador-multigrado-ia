param([switch]$Start,[switch]$EnableR5ForAuthorizedLabTest)
$ErrorActionPreference = 'Stop'

# Process-only loader for the isolated Stage 7 LAB runtime. It reads only the
# explicitly authorized CurrentUser DPAPI files. It never writes secrets to
# disk, logs, or persistent environment scopes. By default it validates and
# reports only presence/status; -Start launches the existing isolated script
# with its R5 switches off (the enabling switch is never forwarded).
$expectedRoot = 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$expectedLabUrl = 'https://uttzuegoegquowakyfoh.supabase.co'
$expectedPooler = 'aws-1-us-east-1.pooler.supabase.com'
$expectedLogin = 'multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh'
$vaultDir = Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Coordinator-Complete-20261125'
$coordinatorPath = Join-Path $vaultDir 'coordinator-key.dpapi'
$assertionPath = Join-Path $vaultDir 'assertion-key.dpapi'
$shadowPath = Join-Path $vaultDir 'shadow-coordinator-key.dpapi'
$kidPath = Join-Path $vaultDir 'assertion-kid.txt'
$caPath = 'C:\Users\Sanchez O\Downloads\prod-ca-2021.crt'
$projectRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path
while ((Split-Path -Leaf $projectRoot) -ne 'multiplan-consolidation-r1-test') { $projectRoot = Split-Path -Parent $projectRoot }
if ($projectRoot -ne $expectedRoot) { throw 'R5_LAB_PROFILE_WRONG_REPOSITORY' }

$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$systemSid = 'S-1-5-18'
$saved = @{}
$loadedNames = @(
  'SUPABASE_URL',
  'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64',
  'MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64',
  'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64',
  'MULTIPLAN_STAGE7_R5_ASSERTION_KID',
  'MULTIPLAN_STAGE7_R5_CA_FILE'
)
foreach ($name in $loadedNames) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$coordinatorText = $null
$assertionText = $null
$shadowText = $null
$kid = $null
$coordinatorSecure = $null
$assertionSecure = $null
$coordinatorPtr = [IntPtr]::Zero
$assertionPtr = [IntPtr]::Zero
$shadowSecure = $null
$shadowPtr = [IntPtr]::Zero

function Assert-R5VaultAcl([string]$Path, [bool]$Directory) {
  if (-not (Test-Path -LiteralPath $Path)) { throw 'R5_LAB_DPAPI_FILE_MISSING' }
  $acl = Get-Acl -LiteralPath $Path -ErrorAction Stop
  $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  if ($owner -ne $sid) { throw 'R5_LAB_DPAPI_ACL_REJECTED' }
  if ($Directory -and -not $acl.AreAccessRulesProtected) { throw 'R5_LAB_DPAPI_ACL_REJECTED' }
  foreach ($rule in $acl.Access) {
    $ruleSid = $rule.IdentityReference
    if ($ruleSid -isnot [Security.Principal.SecurityIdentifier]) { $ruleSid = $ruleSid.Translate([Security.Principal.SecurityIdentifier]) }
    if ($ruleSid.Value -notin @($sid, $systemSid)) { throw 'R5_LAB_DPAPI_ACL_REJECTED' }
  }
}

function Read-R5DpapiText([string]$Path, [ref]$Secure, [ref]$Pointer) {
  $encrypted = [IO.File]::ReadAllText($Path)
  try { $Secure.Value = ConvertTo-SecureString -String $encrypted -ErrorAction Stop }
  finally { $encrypted = $null }
  $Pointer.Value = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure.Value)
  return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Pointer.Value)
}

function Test-R5Key([string]$Text) {
  if ($Text -cnotmatch '^[A-Za-z0-9_-]{43}$') { return $false }
  try {
    $standard = $Text.Replace('-', '+').Replace('_', '/') + '='
    $bytes = [Convert]::FromBase64String($standard)
    $canonical = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    $valid = ($bytes.Length -eq 32 -and $canonical -ceq $Text)
    $canonical = $null
    [Array]::Clear($bytes, 0, $bytes.Length)
    return $valid
  } catch { return $false }
}

function Test-R5Versions([string]$Text) {
  try {
    $value = ConvertFrom-Json -InputObject $Text -ErrorAction Stop
    if ($null -eq $value -or $value -is [System.Array] -or $value.canonical_store -cne 'POSTGRES_CANONICAL_V1') { return $false }
    foreach ($property in $value.PSObject.Properties) {
      if ($property.Name -cnotmatch '^[a-z][a-z0-9_]{0,50}$') { return $false }
    }
    return $true
  } catch { return $false }
}

function Test-R5CheckpointUrl([string]$Text) {
  if ([string]::IsNullOrWhiteSpace($Text)) { return $false }
  try {
    $uri = [Uri]$Text
    $userInfo = [Uri]::UnescapeDataString($uri.UserInfo)
    $user = ($userInfo -split ':', 2)[0]
    $query = $uri.Query.TrimStart('?')
    return ($uri.Scheme -in @('postgres', 'postgresql') -and
      $uri.Host -ceq $expectedPooler -and $uri.Port -eq 5432 -and
      $uri.AbsolutePath -ceq '/postgres' -and $user -ceq $expectedLogin -and
      $userInfo.Contains(':') -and $query -ceq 'sslmode=verify-full' -and
      [string]::IsNullOrEmpty($uri.Fragment))
  } catch { return $false }
}

function Test-R5Certificate([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
  $certificate = $null
  try {
    $certificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($Path)
    $now = [DateTime]::UtcNow
    return ($certificate.NotBefore.ToUniversalTime() -le $now -and $certificate.NotAfter.ToUniversalTime() -gt $now)
  }
  catch { return $false }
  finally { if ($null -ne $certificate) { $certificate.Dispose() } }
}

function Test-R5LabPublishableKey {
  $key = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEY', 'Process')
  if ($key -cnotmatch '^sb_publishable_[A-Za-z0-9_-]+$') { return $false }
  $dedicated = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_PUBLISHABLE_KEY', 'Process')
  if (-not [string]::IsNullOrWhiteSpace($dedicated) -and $dedicated -cne $key) { return $false }
  $mapText = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEYS', 'Process')
  if (-not [string]::IsNullOrWhiteSpace($mapText)) {
    try { $map = ConvertFrom-Json -InputObject $mapText -ErrorAction Stop }
    catch { return $false }
    if (-not [string]::IsNullOrWhiteSpace([string]$map.default) -and [string]$map.default -cne $key) { return $false }
  }
  # GET only, pinned to the literal LAB project. Never display the key/body.
  $response = $null
  try {
    $response = Invoke-WebRequest -Uri ($expectedLabUrl + '/auth/v1/settings') -Method Get `
      -Headers @{ apikey = $key } -TimeoutSec 15 -UseBasicParsing -ErrorAction Stop
    return ([int]$response.StatusCode -eq 200)
  } catch { return $false }
  finally { $response = $null; $key = $null; $dedicated = $null; $mapText = $null; $map = $null }
}

try {
  Assert-R5VaultAcl -Path $vaultDir -Directory $true
  Assert-R5VaultAcl -Path $coordinatorPath -Directory $false
  Assert-R5VaultAcl -Path $assertionPath -Directory $false
  Assert-R5VaultAcl -Path $shadowPath -Directory $false
  Assert-R5VaultAcl -Path $kidPath -Directory $false

  $coordinatorText = Read-R5DpapiText -Path $coordinatorPath -Secure ([ref]$coordinatorSecure) -Pointer ([ref]$coordinatorPtr)
  $assertionText = Read-R5DpapiText -Path $assertionPath -Secure ([ref]$assertionSecure) -Pointer ([ref]$assertionPtr)
  $shadowText = Read-R5DpapiText -Path $shadowPath -Secure ([ref]$shadowSecure) -Pointer ([ref]$shadowPtr)
  $kid = [IO.File]::ReadAllText($kidPath).Trim()
  if (-not (Test-R5Key $coordinatorText) -or -not (Test-R5Key $assertionText) -or
      -not (Test-R5Key $shadowText) -or $coordinatorText -ceq $assertionText -or
      $coordinatorText -ceq $shadowText -or $assertionText -ceq $shadowText -or
      $kid -cnotmatch '^r5-lab-[a-f0-9]{32}$') {
    throw 'R5_LAB_DPAPI_KEY_FORMAT_INVALID'
  }
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64', $coordinatorText, 'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64', $assertionText, 'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64', $shadowText, 'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_ASSERTION_KID', $kid, 'Process')
  [Environment]::SetEnvironmentVariable('MULTIPLAN_STAGE7_R5_CA_FILE', $caPath, 'Process')

  $configuredUrl = [Environment]::GetEnvironmentVariable('SUPABASE_URL', 'Process')
  if (-not [string]::IsNullOrWhiteSpace($configuredUrl) -and $configuredUrl -cne $expectedLabUrl) { throw 'R5_LAB_TARGET_MISMATCH' }
  [Environment]::SetEnvironmentVariable('SUPABASE_URL', $expectedLabUrl, 'Process')

  Write-Output 'R5_DPAPI_VAULT_ACL=PASS'
  Write-Output 'R5_DPAPI_KEYS_RECOVERED_IN_MEMORY=PASS'
  Write-Output 'R5_DPAPI_KEY_FORMATS=PASS'
  Write-Output 'R5_LAB_URL_PIN=PASS'

  $publishableOk = Test-R5LabPublishableKey
  Write-Output ('R5_LAB_PUBLISHABLE_KEY_ACCEPTED=' + $(if ($publishableOk) { 'PASS' } else { 'FAIL' }))

  $missing = [Collections.Generic.List[string]]::new()
  $requiredProcess = @(
    'SUPABASE_PUBLISHABLE_KEY',
    'MULTIPLAN_STAGE7_R5_VERSIONS_JSON',
    'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL',
    'MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT',
    'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64'
  )
  foreach ($name in $requiredProcess) {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name, 'Process'))) { $missing.Add($name) }
  }
  if (-not $publishableOk) { $missing.Add('SUPABASE_PUBLISHABLE_KEY_ACCEPTED_BY_LAB') }
  $versions = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_VERSIONS_JSON', 'Process')
  if (-not [string]::IsNullOrWhiteSpace($versions) -and -not (Test-R5Versions $versions)) { throw 'R5_LAB_VERSIONS_INCOMPATIBLE' }
  $checkpointUrl = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_CHECKPOINT_DB_URL', 'Process')
  if (-not [string]::IsNullOrWhiteSpace($checkpointUrl) -and -not (Test-R5CheckpointUrl $checkpointUrl)) { throw 'R5_LAB_CHECKPOINT_TARGET_OR_TLS_INVALID' }
  if (-not (Test-R5Certificate $caPath)) { throw 'R5_LAB_CA_INVALID' }
  $endpoint = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT', 'Process')
  $shadowCoordinatorKey = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64', 'Process')
  if (-not (Test-R5Key $shadowCoordinatorKey) -or $shadowCoordinatorKey -cne $shadowText -or
      $shadowCoordinatorKey -ceq $coordinatorText -or $shadowCoordinatorKey -ceq $assertionText) { throw 'R5_LAB_SHADOW_KEY_INVALID_OR_REUSED' }
  if (-not [string]::IsNullOrWhiteSpace($endpoint)) {
    try { $endpointUri = [Uri]$endpoint } catch { throw 'R5_LAB_CERTIFIED_ENDPOINT_INVALID' }
    if ($endpointUri.Scheme -cne 'https' -or $endpointUri.Host -cne 'uttzuegoegquowakyfoh.supabase.co' -or
        $endpointUri.AbsolutePath -cne '/functions/v1/plan-project-blueprint-v1-shadow' -or
        $endpointUri.Query -or $endpointUri.Fragment -or $endpointUri.UserInfo) { throw 'R5_LAB_CERTIFIED_ENDPOINT_INVALID' }
  }
  foreach ($flag in @('MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL','MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED','MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED')) {
    if ([Environment]::GetEnvironmentVariable($flag, 'Process') -ceq '1') { throw 'R5_LAB_LOCAL_FLAG_MUST_REMAIN_OFF' }
  }
  Write-Output ('R5_CHECKPOINT_TARGET_AND_TLS_PROFILE=' + $(if ([string]::IsNullOrWhiteSpace($checkpointUrl)) { 'NOT_CONFIGURED' } else { 'PASS' }))
  if ($missing.Count -gt 0) {
    Write-Output ('R5_LAB_PROFILE_MISSING=' + (($missing | Select-Object -Unique) -join ','))
    Write-Output 'R5_LAB_PROFILE=BLOCKED'
    if ($Start) { throw 'R5_LAB_PROFILE_INCOMPLETE' }
    throw 'R5_LAB_PROFILE_INCOMPLETE'
  }

  Write-Output 'R5_LAB_PROFILE=PASS'
  $harness = Join-Path $PSScriptRoot 'Invoke-Controlled-LabR5Window.ps1'
  & $harness -OpenWindow
  if ($Start) {
    $startScript = Join-Path $PSScriptRoot 'start-lab-isolated.ps1'
    & $startScript -EnableR5ForAuthorizedLabTest:$EnableR5ForAuthorizedLabTest
    if ($LASTEXITCODE -ne 0) { throw 'R5_LAB_SERVER_EXITED_NONZERO' }
  }
} catch {
  $safe = $_.Exception.Message
  if ($safe -notmatch '^R5_[A-Z0-9_]{1,96}$') { $safe = 'R5_LAB_PROFILE_VALIDATION_FAILED' }
  Write-Output ('R5_LAB_PROFILE_ERROR=' + $safe)
  # Propagate the sanitized failure to -File/call-operator callers. Setting
  # LASTEXITCODE alone does not make a PowerShell script return nonzero.
  throw $safe
} finally {
  if ($coordinatorPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($coordinatorPtr) }
  if ($assertionPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($assertionPtr) }
  if ($shadowPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($shadowPtr) }
  if ($null -ne $coordinatorSecure) { $coordinatorSecure.Dispose() }
  if ($null -ne $assertionSecure) { $assertionSecure.Dispose() }
  if ($null -ne $shadowSecure) { $shadowSecure.Dispose() }
  $coordinatorText = $null
  $assertionText = $null
  $shadowText = $null
  $kid = $null
  $shadowCoordinatorKey = $null
  $checkpointUrl = $null
  $endpoint = $null
  $endpointUri = $null
  $versions = $null
  foreach ($name in $loadedNames) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
}
