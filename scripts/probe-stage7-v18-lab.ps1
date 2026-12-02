[CmdletBinding()]
param(
  [switch]$NoAuthOnly
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$ProjectRef = 'uttzuegoegquowakyfoh'
$FunctionName = 'multiplan-stage7-worker-lab'
$ExpectedFixture = 'MULTIPLAN_STAGE7_AUTH_AB'
$BaseUrl = "https://$ProjectRef.supabase.co"
$PublishableKey = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEY', 'Process')

if (-not $PublishableKey) {
  [pscustomobject]@{ result = 'BLOCKED'; reason = 'PUBLISHABLE_KEY_NOT_AVAILABLE_IN_PROCESS' } | ConvertTo-Json -Compress
  exit 2
}

function Invoke-JsonRequest([string]$Url, [string]$Method, [hashtable]$Headers, [string]$Body) {
  $params = @{ Uri = $Url; Method = $Method; Headers = $Headers; ContentType = 'application/json'; UseBasicParsing = $true; TimeoutSec = 20; MaximumRedirection = 0; ErrorAction = 'Stop' }
  if ($null -ne $Body) { $params.Body = $Body }
  try {
    $response = Invoke-WebRequest @params
    return @{ status = [int]$response.StatusCode; text = [string]$response.Content }
  } catch {
    $response = $_.Exception.Response
    if ($null -eq $response) { throw }
    $status = [int]$response.StatusCode
    $text = ''
    try {
      $stream = $response.GetResponseStream()
      if ($stream) { $reader = [IO.StreamReader]::new($stream); $text = $reader.ReadToEnd(); $reader.Dispose() }
    } catch { $text = '' }
    return @{ status = $status; text = $text }
  }
}

function Get-SafeGatewayCode([string]$Text) {
  try {
    $body = $Text | ConvertFrom-Json -ErrorAction Stop
    foreach ($name in @('code', 'error')) {
      $value = [string]$body.$name
      if ($value -match '^(401|403|UNAUTHORIZED|INVALID_JWT|JWT_EXPIRED|missing_authorization|invalid_token)$') { return $value }
    }
  } catch { }
  return 'REDACTED_OR_UNAVAILABLE'
}

try {
  $headers = @{ apikey = $PublishableKey; 'content-type' = 'application/json' }
  $positivePass = $true
  if (-not $NoAuthOnly) {
    $credential = Get-Credential -Message 'Credenciales de la cuenta autorizada de Supabase-LAB (no se guardan)'
    if ($null -eq $credential) { throw [System.OperationCanceledException]::new() }
    $email = $credential.UserName
    $securePassword = $credential.Password
    $bstr = [IntPtr]::Zero
    $password = $null
    try {
      $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
      $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
      $loginBody = @{ email = $email; password = $password } | ConvertTo-Json -Compress
      $login = Invoke-JsonRequest "$BaseUrl/auth/v1/token?grant_type=password" 'POST' $headers $loginBody
      $loginResult = $login.text | ConvertFrom-Json -ErrorAction Stop
      if ($login.status -ne 200 -or [string]$loginResult.user.aud -ne 'authenticated' -or
          [string]$loginResult.user.id -notmatch '^[0-9a-fA-F-]{36}$' -or
          [string]$loginResult.access_token -notmatch '^[A-Za-z0-9_.-]{40,4096}$') {
        [pscustomobject]@{ result = 'BLOCKED'; auth_http_status = $login.status; reason = 'LAB_AUTHENTICATION_NOT_CONFIRMED' } | ConvertTo-Json -Compress
        exit 3
      }
      $headers.authorization = "Bearer $($loginResult.access_token)"
      $loginResult = $null
      $loginBody = $null
      $password = $null
      [pscustomobject]@{ stage = 'AUTH'; result = 'PASS'; authenticated_audience = $true } | ConvertTo-Json -Compress
    } finally {
      $password = $null
      $loginBody = $null
      if ($bstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
      if ($securePassword) { $securePassword.Dispose() }
    }

    $probe = Invoke-JsonRequest "$BaseUrl/functions/v1/$FunctionName" 'POST' $headers '{"action":"probe"}'
    $probeBody = $null
    $shapeOk = $false
    $probeOk = $false
    try {
      $probeBody = $probe.text | ConvertFrom-Json -ErrorAction Stop
      $keys = @($probeBody.PSObject.Properties.Name | Sort-Object)
      $shapeOk = (($keys -join ',') -eq 'db_probe_ok,fixture,ok')
      $probeOk = $probe.status -eq 200 -and $probeBody.ok -eq $true -and
        $probeBody.db_probe_ok -eq $true -and $probeBody.fixture -eq $ExpectedFixture -and $shapeOk
    } catch { }
    $headers.Remove('authorization')
    [pscustomobject]@{ stage = 'AUTHENTICATED_PROBE'; http_status = $probe.status; result = $(if ($probeOk) { 'PASS' } else { 'FAIL' }); db_probe_ok = [bool]($probeOk -and $probeBody.db_probe_ok); safe_response_shape = $shapeOk; persistent_write_expected = $false } | ConvertTo-Json -Compress
    $positivePass = $probeOk
    $probeBody = $null
  }

  # Deliberately omit Authorization; verify_jwt remains enabled at the gateway.
  $negative = Invoke-JsonRequest "$BaseUrl/functions/v1/$FunctionName" 'POST' @{ apikey = $PublishableKey; 'content-type' = 'application/json' } '{"action":"probe"}'
  $rejected = $negative.status -in @(401, 403)
  [pscustomobject]@{ stage = 'NO_JWT'; http_status = $negative.status; result = $(if ($rejected) { 'PASS' } else { 'FAIL' }); safe_error_code = Get-SafeGatewayCode $negative.text } | ConvertTo-Json -Compress
  if (-not $rejected) { exit 4 }
  if (-not $positivePass) { exit 6 }
} catch {
  # Deliberately suppress exception text, request/response bodies, and headers.
  [pscustomobject]@{ result = 'BLOCKED'; reason = 'TRANSPORT_OR_LOCAL_ERROR'; exception_name = $_.Exception.GetType().Name; inner_exception_name = $(if ($_.Exception.InnerException) { $_.Exception.InnerException.GetType().Name } else { $null }) } | ConvertTo-Json -Compress
  exit 5
} finally {
  $headers = $null
  $credential = $null
  $email = $null
  $PublishableKey = $null
}
