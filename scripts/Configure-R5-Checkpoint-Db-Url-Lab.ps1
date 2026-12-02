[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

# LAB-only provisioning helper. It changes exactly one Edge Function secret.
$ProjectRef = 'uttzuegoegquowakyfoh'
$SecretName = 'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL'
$RequiredPoolerSecret = 'MULTIPLAN_STAGE7_R5_DB_POOLER_HOST'
$PoolerHost = 'aws-1-us-east-1.pooler.supabase.com'
$Port = 5432
$Database = 'postgres'
$Login = 'multiplan_stage7_checkpoint_login.uttzuegoegquowakyfoh'
$ExpectedLabRef = 'uttzuegoegquowakyfoh'
$TempPath = $null
$SecurePassword = $null
$PasswordBstr = [IntPtr]::Zero
$PasswordText = $null
$EncodedPassword = $null
$DatabaseUrl = $null
$EnvLine = $null
$ExitCode = 0
$VerifiedPresent = $false
$OldTelemetryDisabled = [Environment]::GetEnvironmentVariable('SUPABASE_TELEMETRY_DISABLED', 'Process')

function Test-InventoryHasName {
  param(
    [Parameter(Mandatory = $true)][string]$Inventory,
    [Parameter(Mandatory = $true)][string]$Name
  )
  $escaped = [regex]::Escape($Name)
  return $Inventory -match "(?m)(?:^|\s|\|)$escaped(?:$|\s|\|)"
}

function Invoke-SupabaseCliSafely {
  param(
    [Parameter(Mandatory = $true)][string]$CliPath,
    [Parameter(Mandatory = $true)][string[]]$Arguments
  )

  # PowerShell 5.1 can turn native stderr text into a terminating ErrorRecord
  # when the caller uses ErrorActionPreference=Stop. The CLI's Target banner is
  # expected output, so capture it while temporarily keeping native stderr
  # non-terminating. The process exit code remains authoritative.
  $previousErrorActionPreference = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $nativeLines = @()
  $nativeExitCode = -1
  try {
    $nativeLines = @(& $CliPath @Arguments 2>&1)
    $nativeExitCode = $LASTEXITCODE
  }
  catch {
    throw 'SUPABASE_CLI_START_FAILED'
  }
  finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }

  $safeLines = @($nativeLines | ForEach-Object { [string]$_ })
  return [pscustomobject]@{
    ExitCode = [int]$nativeExitCode
    Lines = $safeLines
    Text = ($safeLines -join "`n")
  }
}

function Convert-LabSecretInventoryOutput {
  param(
    [Parameter(Mandatory = $true)]
    [AllowNull()]
    [AllowEmptyCollection()]
    [AllowEmptyString()]
    [string[]]$Lines,
    [Parameter(Mandatory = $true)][int]$ExitCode,
    [Parameter(Mandatory = $true)][string]$ExpectedProjectRef
  )

  if ($ExitCode -ne 0) {
    throw 'LAB_SECRET_INVENTORY_FAILED'
  }

  $text = ''
  if ($null -ne $Lines -and $Lines.Count -gt 0) {
    $text = ($Lines | Where-Object { $null -ne $_ } | ForEach-Object { [string]$_ }) -join "`n"
  }
  if ([string]::IsNullOrWhiteSpace($text)) {
    throw 'LAB_SECRET_INVENTORY_EMPTY'
  }

  # Remove terminal color codes, but deliberately do not interpret decorative
  # Unicode characters such as bullets or mojibake around the target banner.
  $text = [regex]::Replace($text, '\x1B\[[0-?]*[ -/]*[@-~]', '')
  $targetMatches = [regex]::Matches(
    $text,
    '(?im)^\s*Target\s*:\s*project\b[^\r\n]*'
  )
  if ($targetMatches.Count -ne 1) {
    throw 'LAB_PROJECT_TARGET_UNVERIFIED'
  }
  $escapedRef = [regex]::Escape($ExpectedProjectRef)
  $exactRefPattern = '(?<![A-Za-z0-9_-])' + $escapedRef + '(?![A-Za-z0-9_-])'

  foreach ($targetMatch in $targetMatches) {
    if ($targetMatch.Value -notmatch $exactRefPattern) {
      throw 'LAB_PROJECT_TARGET_MISMATCH'
    }
  }

  # The explicit --remote argument and exactly matching CLI target banner are
  # both required. A zero exit code with no inventory/banner is not success.
  return $text
}

function Invoke-LabSecretInventory {
  param([Parameter(Mandatory = $true)][string]$CliPath)
  $result = Invoke-SupabaseCliSafely -CliPath $CliPath -Arguments @(
    '--log-level', 'error', 'secrets', 'list', "--remote=$ProjectRef"
  )
  return Convert-LabSecretInventoryOutput -Lines $result.Lines `
    -ExitCode $result.ExitCode -ExpectedProjectRef $ExpectedLabRef
}

function New-ProtectedTemporaryEnvFile {
  param([Parameter(Mandatory = $true)][string]$Content)

  $name = 'multiplan-r5-checkpoint-' + [guid]::NewGuid().ToString('N') + '.env'
  $path = Join-Path ([IO.Path]::GetTempPath()) $name
  $userSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $systemSid = New-Object System.Security.Principal.SecurityIdentifier('S-1-5-18')
  $security = New-Object System.Security.AccessControl.FileSecurity
  $security.SetAccessRuleProtection($true, $false)
  $security.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
    $userSid,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    [System.Security.AccessControl.AccessControlType]::Allow
  ))
  $security.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
    $systemSid,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    [System.Security.AccessControl.AccessControlType]::Allow
  ))

  $stream = [System.IO.FileStream]::new(
    $path,
    [System.IO.FileMode]::CreateNew,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    [System.IO.FileShare]::None,
    4096,
    [System.IO.FileOptions]::WriteThrough,
    $security
  )
  try {
    $bytes = (New-Object System.Text.UTF8Encoding($false)).GetBytes($Content)
    try {
      $stream.Write($bytes, 0, $bytes.Length)
      $stream.Flush($true)
    }
    finally {
      [Array]::Clear($bytes, 0, $bytes.Length)
    }
  }
  catch {
    $stream.Dispose()
    if (Test-Path -LiteralPath $path) {
      Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
    }
    throw 'PROTECTED_TEMP_FILE_CREATE_FAILED'
  }
  finally {
    $stream.Dispose()
  }
  return $path
}

try {
  if ($ProjectRef -ne $ExpectedLabRef) {
    throw 'LAB_PROJECT_REF_MISMATCH'
  }

  $cliCommand = Get-Command 'supabase' -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if ($null -ne $cliCommand) {
    $CliPath = $cliCommand.Source
  }
  else {
    $fallbackCli = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx\b96a6bd565c470ce\node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
    if (-not (Test-Path -LiteralPath $fallbackCli -PathType Leaf)) {
      throw 'SUPABASE_CLI_NOT_FOUND'
    }
    $CliPath = $fallbackCli
  }

  $env:SUPABASE_TELEMETRY_DISABLED = '1'
  $versionResult = Invoke-SupabaseCliSafely -CliPath $CliPath -Arguments @('--version')
  if ($versionResult.ExitCode -ne 0 -or ($versionResult.Text -notmatch '(?m)^\s*3\.')) {
    throw 'SUPABASE_CLI_VERSION_OR_START_FAILED'
  }

  # Explicit --remote is used for both inventory checks and the one-secret write.
  $before = Invoke-LabSecretInventory -CliPath $CliPath
  if (-not (Test-InventoryHasName -Inventory $before -Name $RequiredPoolerSecret)) {
    throw 'LAB_CHECKPOINT_POOLER_HOST_SECRET_MISSING'
  }

  $alreadyPresent = Test-InventoryHasName -Inventory $before -Name $SecretName
  Write-Host "Destino: Supabase-LAB $ProjectRef"
  Write-Host "Unico secreto: $SecretName"
  Write-Host "Login restringido: $Login"
  Write-Host "Pooler Session IPv4: $PoolerHost`:$Port / base $Database / TLS verify-full"
  Write-Host 'No se modificaran banderas R5 ni ningun otro secreto.'
  if ($alreadyPresent) {
    Write-Host 'El secreto ya existe; la operacion autorizada lo reemplazara.'
    $confirmation = Read-Host 'Escribe REEMPLAZAR para continuar'
    if ($confirmation -cne 'REEMPLAZAR') { throw 'OPERATOR_CANCELLED' }
    $confirmation = $null
  }
  else {
    Write-Host 'El secreto esta ausente; se creara.'
    $confirmation = Read-Host 'Escribe CREAR para continuar'
    if ($confirmation -cne 'CREAR') { throw 'OPERATOR_CANCELLED' }
    $confirmation = $null
  }

  $SecurePassword = Read-Host 'Contrasena del login checkpoint (entrada protegida)' -AsSecureString
  if ($null -eq $SecurePassword -or $SecurePassword.Length -eq 0) {
    throw 'EMPTY_CHECKPOINT_PASSWORD'
  }

  $PasswordBstr = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($SecurePassword)
  $PasswordText = [Runtime.InteropServices.Marshal]::PtrToStringUni($PasswordBstr)
  $EncodedPassword = [Uri]::EscapeDataString($PasswordText)
  $encodedLogin = [Uri]::EscapeDataString($Login)
  $DatabaseUrl = 'postgresql://' + $encodedLogin + ':' + $EncodedPassword + '@' +
    $PoolerHost + ':' + $Port + '/' + $Database + '?sslmode=verify-full'

  $parsedUrl = [Uri]$DatabaseUrl
  $parsedUser = [Uri]::UnescapeDataString(($parsedUrl.UserInfo -split ':', 2)[0])
  if ($parsedUrl.Scheme -ne 'postgresql' -or
      $parsedUrl.Host -ne $PoolerHost -or
      $parsedUrl.Port -ne $Port -or
      $parsedUrl.AbsolutePath -ne '/postgres' -or
      $parsedUser -ne $Login -or
      $parsedUrl.Query -ne '?sslmode=verify-full') {
    throw 'CHECKPOINT_URL_VALIDATION_FAILED'
  }

  # Supabase CLI accepts secrets through --env-file. The file is ACL-restricted,
  # contains exactly one variable, and is deleted in finally on success or error.
  $EnvLine = $SecretName + '=' + $DatabaseUrl
  $TempPath = New-ProtectedTemporaryEnvFile -Content $EnvLine
  $setResult = Invoke-SupabaseCliSafely -CliPath $CliPath -Arguments @(
    '--log-level', 'error', 'secrets', 'set', "--remote=$ProjectRef", "--env-file=$TempPath", '--yes'
  )
  $setExitCode = $setResult.ExitCode
  $setResult = $null
  if ($setExitCode -ne 0) {
    throw 'SECRET_SET_FAILED_DO_NOT_RETRY_AUTOMATICALLY'
  }

  $after = Invoke-LabSecretInventory -CliPath $CliPath
  if (-not (Test-InventoryHasName -Inventory $after -Name $SecretName)) {
    throw 'SECRET_SET_RETURNED_SUCCESS_BUT_NAME_NOT_PRESENT'
  }
  $VerifiedPresent = $true
}
catch {
  $ExitCode = 1
  Write-Host ('R5_SECRET_SETUP_FAILED: ' + $_.Exception.Message)
}
finally {
  if ($TempPath -and (Test-Path -LiteralPath $TempPath)) {
    try {
      $cleanupStream = [System.IO.FileStream]::new(
        $TempPath,
        [System.IO.FileMode]::Open,
        [System.IO.FileAccess]::Write,
        [System.IO.FileShare]::None
      )
      try {
        $cleanupStream.SetLength(0)
        $cleanupStream.Flush($true)
      }
      finally {
        $cleanupStream.Dispose()
      }
      Remove-Item -LiteralPath $TempPath -Force -ErrorAction Stop
    }
    catch {
      $ExitCode = 1
      Write-Host ('PROTECTED_TEMP_FILE_CLEANUP_FAILED: ' + $TempPath)
    }
  }

  if ($PasswordBstr -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($PasswordBstr)
    $PasswordBstr = [IntPtr]::Zero
  }
  if ($SecurePassword) { $SecurePassword.Dispose() }
  $PasswordText = $null
  $EncodedPassword = $null
  $DatabaseUrl = $null
  $EnvLine = $null
  if ($null -eq $OldTelemetryDisabled) {
    Remove-Item Env:SUPABASE_TELEMETRY_DISABLED -ErrorAction SilentlyContinue
  }
  else {
    $env:SUPABASE_TELEMETRY_DISABLED = $OldTelemetryDisabled
  }
}

if ($ExitCode -eq 0 -and $VerifiedPresent) {
  Write-Output 'CHECKPOINT_DB_SECRET_PRESENT'
}
exit $ExitCode
