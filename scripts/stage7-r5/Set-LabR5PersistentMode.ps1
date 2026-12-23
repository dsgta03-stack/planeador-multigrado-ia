[CmdletBinding()]
param(
  [switch]$Enable,
  [switch]$Disable,
  [switch]$Status,
  [string]$AllowedUsers = ''
)

$ErrorActionPreference = 'Stop'
$env:PSModulePath = Join-Path $PSHOME 'Modules'
$projectRef = 'uttzuegoegquowakyfoh'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $repoRoot

$modeCount = @($Enable, $Disable, $Status).Where({ $_ }).Count
if ($modeCount -ne 1) { throw 'Specify exactly one of -Enable, -Disable, or -Status.' }

# Validate before loading credentials or contacting Management API.
if ($Enable) {
  $owners = @($AllowedUsers.Split(',') | ForEach-Object { $_.Trim().ToLowerInvariant() })
  foreach ($owner in $owners) {
    if ($owner -cnotmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') { throw 'R5_EXPLICIT_LAB_OWNERS_REQUIRED' }
  }
  $AllowedUsers = ($owners | Sort-Object -Unique) -join ','
}

. .\scripts\stage7-r5\Invoke-R5ManagementWindow.ps1 -LibraryOnly
$routing = Get-R5CredentialRouting
if ($null -eq $routing) { throw 'R5_MGMT_CREDENTIAL_ROUTING_REQUIRED' }

$oldProto = [Net.ServicePointManager]::SecurityProtocol
[Net.ServicePointManager]::SecurityProtocol = $oldProto -bor [Net.SecurityProtocolType]::Tls12
$tok = $null
try {
  $tokenFile = if ($Status) { $routing.admin_file } else { $routing.write_file }
  $tok = Read-R5ManagementToken -TokenPath (Resolve-R5ManagedTokenFile -Name $tokenFile)
  $script:R5ManagementToken = $tok
  $modeName = 'MULTIPLAN_R5_PERSISTENT_LAB_MODE'
  $listName = 'MULTIPLAN_R5_LAB_ALLOWED_USERS'
  function Set-R5VerifiedPersistentSettings([array]$Items) {
    $body = ConvertTo-Json -InputObject $Items -Compress
    $resp = Invoke-R5ManagementApi -Method POST -Path ('/v1/projects/' + $projectRef + '/secrets') -Body $body
    if ($resp.Status -notin @(200,201,204)) { throw 'R5_PERSISTENT_WRITE_UNCONFIRMED' }
    $after = Get-R5RemoteSecrets
    foreach ($item in $Items) {
      if ($after[$item.name] -cne (Get-R5Sha256Hex $item.value)) { throw 'R5_PERSISTENT_READBACK_FAILED' }
    }
    return $after
  }
  $closed = @(@{ name = $modeName; value = '0' })
  foreach ($name in $script:R5ActivationGates) { $closed += @{name=$name;value='0'} }
  if ($Disable) {
    $null = Set-R5VerifiedPersistentSettings -Items $closed
    Write-Host 'R5_PERSISTENT_LAB_MODE=DISABLED;ALL_WRITE_GATES=CLOSED'
    return
  }
  $before = Get-R5RemoteSecrets
  if ($Status) {
    Write-Host ('R5_LAB_PROJECT=' + $projectRef)
    Write-Host ('R5_PERSISTENT_MODE=' + (Get-R5StateLabel $before $modeName))
    Write-Host ('R5_EPHEMERAL_WINDOW_SECRETS=' + @($script:R5InvalidTemporaryNames | Where-Object { $before.ContainsKey($_) }).Count)
    Write-Host ('R5_DIAGNOSTIC_READ_PRESENT=' + $before.ContainsKey('MULTIPLAN_STAGE7_R5_DIAGNOSTIC_READ_ENABLED'))
    return
  }
  # No implicit version changes, window deletion or promotion of a digest.
  $localCodeVersion = (& node -e "import('./shadow/pipeline-v1/local-review-checkpoint.mjs').then(m => console.log(m.localReviewCodeVersion()))").Trim()
  if ($localCodeVersion -cnotmatch '^[0-9a-f]{64}$') { throw 'R5_LOCAL_CODE_VERSION_INVALID' }
  function Assert-R5PersistentPreconditions([hashtable]$Remote) {
    if ((Test-Path -LiteralPath $script:R5JournalPath) -or (Test-Path -LiteralPath $script:R5BackupPath)) { throw 'R5_ADMISSION_RESTORE_PENDING' }
    Assert-R5ClosedAdmission $Remote
    if ($Remote.ContainsKey($modeName) -and $Remote[$modeName] -cne (Get-R5Sha256Hex '0')) { throw 'R5_PERSISTENT_MODE_NOT_CLOSED' }
    if ($Remote[$script:R5CanonicalName] -cne (Get-R5Sha256Hex $localCodeVersion)) { throw 'R5_CODE_ADMISSION_REQUIRED' }
  }
  Assert-R5PersistentPreconditions $before
  $scoped = Set-R5VerifiedPersistentSettings -Items @(@{name=$listName;value=$AllowedUsers})
  Assert-R5PersistentPreconditions $scoped
  $open = @(@{name=$modeName;value='1'})
  foreach ($name in $script:R5ActivationGates) {
    $value = if ($name -eq 'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED') { '0' } else { '1' }
    $open += @{name=$name;value=$value}
  }
  try {
    $after = Set-R5VerifiedPersistentSettings -Items $open
    if ($after[$listName] -cne (Get-R5Sha256Hex $AllowedUsers) -or $after[$script:R5CanonicalName] -cne (Get-R5Sha256Hex $localCodeVersion)) { throw 'R5_PERSISTENT_SCOPE_CHANGED' }
  } catch {
    try { $null = Set-R5VerifiedPersistentSettings -Items $closed }
    catch { throw 'R5_PERSISTENT_CLOSE_UNCONFIRMED' }
    throw 'R5_PERSISTENT_ENABLE_FAILED_VERIFIED_CLOSED'
  }
  Write-Host 'R5_PERSISTENT_LAB_MODE=SETTINGS_VERIFIED;TEACHER_PROBE=REQUIRED'
} finally {
  $tok = $null
  $script:R5ManagementToken = $null
  [Net.ServicePointManager]::SecurityProtocol = $oldProto
}
