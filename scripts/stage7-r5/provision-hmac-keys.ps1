# Replacement for final7b LAB-only provisioner.
# Default is NO_ACTION. A separate authorization is required before -ApplyLab.
[CmdletBinding(SupportsShouldProcess=$true)]
param([switch]$ApplyLab)
$ErrorActionPreference = 'Stop'
$project = 'uttzuegoegquowakyfoh'
if (-not $ApplyLab) {
  Write-Output 'NO_ACTION: LAB provisioning requires separate authorization and -ApplyLab.'
  exit 0
}
if (-not $PSCmdlet.ShouldProcess($project, 'Provision Stage7 R5 HMAC keys in LAB')) { exit 0 }
if ($env:STAGE7_R5_LAB_PROJECT_REF -cne $project -or
    [string]::IsNullOrWhiteSpace($env:STAGE7_R5_PROVISION_DB_URL) -or
    [string]::IsNullOrWhiteSpace($env:STAGE7_R5_EXPECTED_POOLER_HOST)) {
  throw 'R5_LAB_TARGET_OR_DB_SESSION_MISSING'
}
if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) { throw 'R5_WINDOWS_LOCALAPPDATA_REQUIRED' }
$cliPath = $env:STAGE7_R5_SUPABASE_CLI
if ([string]::IsNullOrWhiteSpace($cliPath)) {
  $cliCommand = Get-Command supabase -ErrorAction SilentlyContinue
  if ($cliCommand) { $cliPath = $cliCommand.Source }
}
if ([string]::IsNullOrWhiteSpace($cliPath)) {
  $npxRoot = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx'
  $candidates = @()
  if (Test-Path -LiteralPath $npxRoot) {
    foreach ($root in Get-ChildItem -LiteralPath $npxRoot -Directory -ErrorAction SilentlyContinue) {
      $candidate = Join-Path $root.FullName 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
      if (Test-Path -LiteralPath $candidate) {
        $version = @(& $candidate --version 2>$null)
        if ($LASTEXITCODE -eq 0 -and ($version -join ' ') -match '(?:^|\s)3\.4\.0(?:\s|$)') {
          $candidates += $candidate
        }
      }
    }
  }
  if ($candidates.Count -gt 0) {
    $hashes = @($candidates | ForEach-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() } | Select-Object -Unique)
    if ($hashes.Count -ne 1) { throw 'SUPABASE_CLI_CANDIDATES_AMBIGUOUS' }
    $cliPath = $candidates[0]
  }
}
$denoPath = $env:STAGE7_R5_DENO_EXE
if ([string]::IsNullOrWhiteSpace($denoPath)) {
  $denoCommand = Get-Command deno -ErrorAction SilentlyContinue
  if ($denoCommand) { $denoPath = $denoCommand.Source }
}
if ([string]::IsNullOrWhiteSpace($denoPath)) {
  $denoRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  $denoMatches = @(Get-ChildItem -LiteralPath $denoRoot -Directory -Filter 'DenoLand.Deno_*' -ErrorAction SilentlyContinue |
    ForEach-Object { Join-Path $_.FullName 'deno.exe' } | Where-Object { Test-Path -LiteralPath $_ })
  if ($denoMatches.Count -eq 1) { $denoPath = $denoMatches[0] }
}
if ([string]::IsNullOrWhiteSpace($cliPath) -or -not (Test-Path -LiteralPath $cliPath -PathType Leaf)) { throw 'SUPABASE_CLI_NOT_FOUND' }
if ([string]::IsNullOrWhiteSpace($denoPath) -or -not (Test-Path -LiteralPath $denoPath -PathType Leaf)) { throw 'DENO_NOT_FOUND' }
$cliVersionOutput = @(& $cliPath --version 2>$null)
if ($LASTEXITCODE -ne 0 -or ($cliVersionOutput -join ' ') -notmatch '(?:^|\s)3\.4\.0(?:\s|$)') {
  throw 'SUPABASE_CLI_VERSION_NOT_VERIFIED'
}
$secretSetHelp = @(& $cliPath secrets set --help 2>$null)
if ($LASTEXITCODE -ne 0 -or ($secretSetHelp -join "`n") -notmatch '(?m)(?:^|\s)--yes(?:\s|$)') {
  throw 'SUPABASE_SECRET_CONFIRMATION_FLAG_NOT_VERIFIED'
}
# Validate TLS trust and resolve all current IPv4 pooler addresses BEFORE remote writes.
$caPath = $env:STAGE7_R5_CA_FILE
if ([string]::IsNullOrWhiteSpace($caPath) -or -not (Test-Path -LiteralPath $caPath -PathType Leaf)) {
  throw 'R5_LAB_TLS_CA_REQUIRED'
}
$hostArg = $env:STAGE7_R5_EXPECTED_POOLER_HOST
if ($hostArg -cne 'aws-1-us-east-1.pooler.supabase.com') { throw 'R5_LAB_POOLER_HOST_REJECTED' }
$ipv4 = @(Resolve-DnsName -Name $hostArg -Type A -ErrorAction Stop | Where-Object { $_.IPAddress } | Select-Object -ExpandProperty IPAddress -Unique)
if ($ipv4.Count -eq 0) { throw 'R5_LAB_POOLER_IPV4_RESOLUTION_FAILED' }
$netScope = (@("${hostArg}:5432") + @($ipv4 | ForEach-Object { "${_}:5432" })) -join ','
$provisioner = 'scripts/stage7-r5/provision-key.ts'
$lockFile = 'supabase/functions/multiplan-stage7-worker-canonical-r5-lab/deno.lock'
function Invoke-R5DatabaseKeyCheck([string]$mode, [string]$secretPath) {
  $readScope = if ($secretPath) { "$caPath,$secretPath" } else { $caPath }
  $denoArgs = @('run','--no-prompt','--no-check','--node-modules-dir=auto',
    '--allow-env=STAGE7_R5_PROVISION_DB_URL,STAGE7_R5_EXPECTED_POOLER_HOST,STAGE7_R5_CA_FILE,PG*',
    "--allow-read=$readScope", "--allow-net=$netScope", $provisioner, $mode)
  if ($secretPath) { $denoArgs += $secretPath }
  $checkOutput = @(& $denoPath @denoArgs 2>&1)
  $checkExit = $LASTEXITCODE
  if ($checkExit -ne 0) { throw 'R5_DATABASE_KEY_PREFLIGHT_FAILED' }
  return $checkOutput
}

$db = [uri]$env:STAGE7_R5_PROVISION_DB_URL
if ($db.Host -cne $env:STAGE7_R5_EXPECTED_POOLER_HOST -or
    -not $db.Host.EndsWith('.pooler.supabase.com') -or
    [uri]::UnescapeDataString($db.UserInfo.Split(':')[0]) -cne "postgres.$project" -or
    $db.AbsolutePath -cne '/postgres' -or $db.Scheme -cne 'postgres') {
  throw 'R5_LAB_DB_TARGET_REJECTED'
}
$names = @('MULTIPLAN_STAGE7_R5_ASSERTION_KID',
           'MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64',
           'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64')
$preferenciaAnterior = $ErrorActionPreference
try {
  $ErrorActionPreference = 'Continue'
  $listed = @(& $cliPath secrets list "--remote=$project" 2>&1)
  $secretListExit = $LASTEXITCODE
} finally {
  $ErrorActionPreference = $preferenciaAnterior
}
if ($secretListExit -ne 0) { throw 'SUPABASE_SECRET_PREFLIGHT_FAILED' }
foreach ($name in $names) {
  if (($listed -join "`n") -match [regex]::Escape($name)) {
    throw 'R5_SECRET_NAME_ALREADY_EXISTS_REVIEW_REQUIRED'
  }
}

# The older coordinator-only vault is forensic recovery material and is never
# treated as a complete key set. Create/reuse a separate, versioned complete set.
# Windows DPAPI CurrentUser, outside the checkout; ACL limited to user + SYSTEM.
$vaultDir = Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Coordinator-Complete-20261125'
$vaultPath = Join-Path $vaultDir 'coordinator-key.dpapi'
$assertionVaultPath = Join-Path $vaultDir 'assertion-key.dpapi'
$kidPath = Join-Path $vaultDir 'assertion-kid.txt'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$tempRoot = Join-Path $env:TEMP ('stage7-r5-key-' + [guid]::NewGuid().ToString('N'))
$secretFile = Join-Path $tempRoot 'edge-secrets.env'
$remoteMayHaveChanged = $false
$vaultCreated = $false
function To-B64Url([byte[]]$value) {
  [Convert]::ToBase64String($value).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
$rng = [Security.Cryptography.RandomNumberGenerator]::Create() # Compatible with Windows PowerShell 5.1
function New-R5KeyText {
  $buffer = [byte[]]::new(32)
  try { $rng.GetBytes($buffer); return To-B64Url $buffer }
  finally { for ($i = 0; $i -lt $buffer.Length; $i++) { $buffer[$i] = 0 } }
}
function Protect-R5Text([string]$value) {
  $secure = ConvertTo-SecureString -String $value -AsPlainText -Force
  try { return ConvertFrom-SecureString -SecureString $secure }
  finally { $secure.Dispose() }
}
function Unprotect-R5Text([string]$path) {
  $secure = ConvertTo-SecureString -String ([IO.File]::ReadAllText($path))
  $pointer = [IntPtr]::Zero
  try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $secure.Dispose()
  }
}
$coordinatorText = $null; $assertionText = $null; $kid = $null
$secureKey = $null
try {
  $acl = New-Object System.Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  $acl.SetOwner($sid)
  $systemSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  foreach ($identity in @($sid, $systemSid)) {
    $rule = [Security.AccessControl.FileSystemAccessRule]::new(
      $identity,
      [Security.AccessControl.FileSystemRights]::FullControl,
      [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit',
      [Security.AccessControl.PropagationFlags]::None,
      [Security.AccessControl.AccessControlType]::Allow)
    $acl.AddAccessRule($rule)
  }
  if (Test-Path -LiteralPath $vaultDir) {
    $existingAcl = Get-Acl -LiteralPath $vaultDir
    if (-not $existingAcl.AreAccessRulesProtected -or
        $existingAcl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) {
      throw 'R5_COORDINATOR_VAULT_ACL_REJECTED'
    }
    foreach ($entry in $existingAcl.Access) {
      $entrySid = $entry.IdentityReference
      if ($entrySid -isnot [Security.Principal.SecurityIdentifier]) {
        $entrySid = $entrySid.Translate([Security.Principal.SecurityIdentifier])
      }
      if ($entrySid.Value -notin @($sid.Value, 'S-1-5-18') -or $entry.IsInherited) {
        throw 'R5_COORDINATOR_VAULT_ACL_REJECTED'
      }
    }
    if (-not (Test-Path -LiteralPath $vaultPath) -or
        ((Test-Path -LiteralPath $assertionVaultPath) -xor (Test-Path -LiteralPath $kidPath))) {
      throw 'R5_COORDINATOR_VAULT_INCOMPLETE'
    }
    $coordinatorText = Unprotect-R5Text $vaultPath
    if ($coordinatorText -notmatch '^[A-Za-z0-9_-]{43}$') { throw 'R5_COORDINATOR_VAULT_INVALID' }
    if (Test-Path -LiteralPath $assertionVaultPath) {
      $assertionText = Unprotect-R5Text $assertionVaultPath
      $kid = [IO.File]::ReadAllText($kidPath).Trim()
      if ($assertionText -notmatch '^[A-Za-z0-9_-]{43}$' -or $kid -notmatch '^r5-lab-[a-f0-9]{32}$') {
        throw 'R5_COORDINATOR_VAULT_INVALID'
      }
    } else {
      # The secret-name preflight above proved there is no partial remote write.
      $null = Invoke-R5DatabaseKeyCheck '--check-empty' $null
      $assertionText = New-R5KeyText
      $kid = 'r5-lab-' + [guid]::NewGuid().ToString('N')
      [IO.File]::WriteAllText($assertionVaultPath, (Protect-R5Text $assertionText), (New-Object System.Text.UTF8Encoding($false)))
      [IO.File]::WriteAllText($kidPath, $kid, (New-Object System.Text.UTF8Encoding($false)))
    }
  } else {
    New-Item -ItemType Directory -Path $vaultDir -ErrorAction Stop | Out-Null
    $vaultCreated = $true
    Set-Acl -LiteralPath $vaultDir -AclObject $acl
    $coordinatorText = New-R5KeyText
    $null = Invoke-R5DatabaseKeyCheck '--check-empty' $null
    $assertionText = New-R5KeyText
    $kid = 'r5-lab-' + [guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText($vaultPath, (Protect-R5Text $coordinatorText), (New-Object System.Text.UTF8Encoding($false)))
    [IO.File]::WriteAllText($assertionVaultPath, (Protect-R5Text $assertionText), (New-Object System.Text.UTF8Encoding($false)))
    [IO.File]::WriteAllText($kidPath, $kid, (New-Object System.Text.UTF8Encoding($false)))
  }
  $assertionBytes = [Convert]::FromBase64String(($assertionText.Replace('-', '+').Replace('_', '/') + '='))
  if ($assertionBytes.Length -ne 32 -or $assertionText -ceq $coordinatorText) { throw 'R5_COORDINATOR_VAULT_INVALID' }
  $content = "MULTIPLAN_STAGE7_R5_ASSERTION_KID=$kid`nMULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64=$assertionText`nMULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64=$coordinatorText`n"

  New-Item -ItemType Directory -Path $tempRoot | Out-Null
  Set-Acl -LiteralPath $tempRoot -AclObject $acl
  [IO.File]::WriteAllText($secretFile, $content, (New-Object System.Text.UTF8Encoding($false)))
  $null = Invoke-R5DatabaseKeyCheck '--check-key' $secretFile

  # From this point on, a partial remote write is possible. Keep the DPAPI
  # record for reconciliation even when the CLI or SQL provisioning fails.
  $remoteMayHaveChanged = $true
  $preferenciaAnterior = $ErrorActionPreference
try {
  $ErrorActionPreference = 'Continue'
  # The exact local 3.4.0 help was checked above; --yes is supplied only after
  # ShouldProcess approval, and secret values remain in the protected env file.
  $secretOutput = @(& $cliPath secrets set "--remote=$project" --env-file $secretFile --yes 2>&1)
  $secretSetExit = $LASTEXITCODE
} finally {
  $ErrorActionPreference = $preferenciaAnterior
}
  if ($secretSetExit -ne 0) { throw 'R5_EDGE_SECRET_SET_FAILED_RECONCILE' }
  $provArgs = @('run','--no-prompt','--no-check','--node-modules-dir=auto',
    '--allow-env=STAGE7_R5_PROVISION_DB_URL,STAGE7_R5_EXPECTED_POOLER_HOST,STAGE7_R5_CA_FILE,PG*',
    "--allow-read=$secretFile,$caPath", "--allow-net=$netScope",
    $provisioner, '--provision', $secretFile)
  $provOutput = @(& $denoPath @provArgs 2>&1)
  if ($LASTEXITCODE -ne 0) {
    # Do not assume remote state is clean; don't automatically rotate/delete.
    throw 'R5_DATABASE_KEY_PROVISION_FAILED_RECONCILE'
  }
  Write-Output 'R5_HMAC_PROVISIONING=COMPLETED; key material was not emitted.'
  Write-Output ('R5_LOCAL_COORDINATOR_DPAPI_STORE=' + $vaultPath)
  Write-Output 'NEXT: start an authorized coordinator under the same Windows account using DPAPI decryption in-process only.'
} catch {
  if ($remoteMayHaveChanged) {
    Write-Warning 'R5_REMOTE_STATE_MAY_BE_PARTIAL: leave encrypted coordinator key in place; reconcile LAB before retry.'
  } elseif ($vaultCreated -and (Test-Path -LiteralPath $vaultDir)) {
    Remove-Item -LiteralPath $vaultDir -Recurse -Force
  }
  throw
} finally {
  $content = $null; $coordinatorText = $null; $assertionText = $null
  $assertionBytes = $null; $secretOutput = $null; $provOutput = $null
  if ($rng) { $rng.Dispose() }
  if ($secureKey) { $secureKey.Dispose() }
  if (Test-Path -LiteralPath $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force }
}
