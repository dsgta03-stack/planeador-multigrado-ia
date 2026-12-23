[CmdletBinding(SupportsShouldProcess=$true,ConfirmImpact='High')]
param(
  [switch]$OpenWindow,
  [switch]$PauseAfterFirstStage,
  [string]$AuthorizedTeacherId,
  [switch]$EnableAckLossProbe,
  [string]$InitializationId,
  [switch]$RestorePending,
  [switch]$ReadOnlySecretsPreflight,
  [switch]$InspectExistingState,
  [switch]$InspectReconciliation,
  [switch]$PrepareReconciliation,
  [switch]$ApplyReconciliation,
  [switch]$AuthorizeRemoteReconciliation,
  [switch]$EstablishCanonicalBaseline,
  [string]$AdminTokenFile,
  [string]$WriteTokenFile,
  [switch]$CandidateVersionAdmission,
  [string]$ResumeCandidateRunId,
  [string]$CandidateEdgeEvidenceFile,
  [switch]$PromptForAdmissionTokens,
  [switch]$LibraryOnly
)

# Load Windows PowerShell's own modules before evidence verification or DPAPI.
# Do not search an inherited PSModulePath or reimport a loaded native module:
# a second type-data import can fail before credential routing is read.
if ($PSVersionTable.PSEdition -eq 'Desktop') {
  foreach ($nativeModule in @('Microsoft.PowerShell.Management','Microsoft.PowerShell.Utility','Microsoft.PowerShell.Security')) {
    $nativeRoot = [IO.Path]::Combine($PSHOME,'Modules',$nativeModule)
    $nativeManifest = [IO.Path]::Combine($nativeRoot,$nativeModule+'.psd1')
    if (-not [IO.File]::Exists($nativeManifest)) { throw ('R5_MGMT_NATIVE_MODULE_MISSING:'+$nativeModule) }
    $loadedNative = @(Get-Module -Name $nativeModule)
    foreach ($module in $loadedNative) {
      if (-not $module.Path -or -not $module.Path.StartsWith($nativeRoot+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
        throw ('R5_MGMT_NATIVE_MODULE_CONFLICT:'+$nativeModule)
      }
    }
    if ($loadedNative.Count -eq 0) {
      Import-Module -Name $nativeManifest -Scope Local -ErrorAction Stop
    }
  }
  $nativeModule=$null; $nativeRoot=$null; $nativeManifest=$null; $loadedNative=$null; $module=$null
}

# Capture the caller's request before dot-sourcing the window harness. The
# harness has its own param() block; dot-sourcing it can rebind variables such
# as $OpenWindow and $InitializationId in this scope. The immutable request
# object is the only source used for dispatch after that import.
function New-R5ManagementInvocationRequest {
  [CmdletBinding()]
  param(
    [bool]$OpenWindow = $false,
    [bool]$EnableAckLossProbe = $false,
    [string]$InitializationId = '',
    [bool]$RestorePending = $false
  )
  [pscustomobject]@{
    OpenWindow = [bool]$OpenWindow
    EnableAckLossProbe = [bool]$EnableAckLossProbe
    InitializationId = [string]$InitializationId
    RestorePending = [bool]$RestorePending
  }
}

function Get-R5ManagementDispatchMode {
  [CmdletBinding()]
  param([Parameter(Mandatory=$true)][psobject]$Request)
  if ($Request.OpenWindow) { return 'OPEN_WINDOW' }
  return 'READ_ONLY_PREFLIGHT'
}

function Invoke-R5WindowRequest {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][psobject]$Request,
    [Parameter(Mandatory=$true)][scriptblock]$Invoker
  )
  # Pass scalar values positionally so neither a dot-sourced param() nor
  # dynamic scope can change the caller's explicit request.
  & $Invoker ([bool]$Request.OpenWindow) ([bool]$Request.EnableAckLossProbe) ([string]$Request.InitializationId)
}

$script:R5InvocationRequest = New-R5ManagementInvocationRequest `
  -OpenWindow ([bool]$OpenWindow) `
  -EnableAckLossProbe ([bool]$EnableAckLossProbe) `
  -InitializationId ([string]$InitializationId) `
  -RestorePending ([bool]$RestorePending)
$script:R5PauseAfterFirstStage = [bool]$PauseAfterFirstStage
$script:R5AuthorizedTeacherId = $AuthorizedTeacherId
$script:R5ResumeCandidateRunId = $ResumeCandidateRunId

$ErrorActionPreference = 'Stop'
$script:R5ProjectRef = 'uttzuegoegquowakyfoh'
$script:R5ProductionRef = 'dvcrwzxznuqongutnifn'
$script:R5TokenPath = Join-Path $env:APPDATA 'MULTIPLAN\supabase-management.dpapi'
$script:R5ProfileHome = Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Profile'
$script:R5BackupPath = Join-Path $script:R5ProfileHome 'management-window-baseline.dpapi'
$script:R5CanonicalName = 'MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'
$script:R5VersionsName = 'MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON'
$script:R5ApprovedCanonicalVersion = '71aeb8503b07b58eae8d18f783e2c9cb95c3b56b521928f78bec035265b56b5f'
$script:R5JournalPath = Join-Path $script:R5ProfileHome 'management-admission-journal.dpapi'
$script:R5BaselineQuery = @'
SELECT NOT (pg_catalog.row_security_active('multiplan_recovery_isolated.canonical_contexts'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.attempts'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.checkpoints'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.operations'::regclass)) AS full_visibility,
       (SELECT count(*) FROM multiplan_recovery_isolated.canonical_contexts) AS contexts,
       (SELECT count(*) FROM multiplan_recovery_isolated.attempts) AS attempts,
       (SELECT count(*) FROM multiplan_recovery_isolated.checkpoints) AS checkpoints,
       (SELECT count(*) FROM multiplan_recovery_isolated.operations) AS operations
'@
$script:R5AllowNames = @(
  'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED',
  'MULTIPLAN_R5_LAB_INITIALIZER_RELEASE',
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
$script:R5ActivationGates = @(
  'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED',
  'MULTIPLAN_R5_LAB_INITIALIZER_RELEASE',
  'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED',
  'MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED',
  'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED'
)
$script:R5InvalidTemporaryNames = @(
  'MULTIPLAN_PLAN_RUN_TEST_USER_ID',
  'MULTIPLAN_PLAN_RUN_TEST_RUN_ID',
  'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT',
  'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT',
  'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT',
  'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'
)
$script:R5ManagementToken = $null
$script:R5DatabaseReadToken = $null
$script:R5CredentialRoutingPath = Join-Path $script:R5ProfileHome 'management-credential-routing.dpapi'
$script:R5CandidateVersionAdmission = [bool]$CandidateVersionAdmission
$script:R5CandidateEdgeEvidenceFile = $CandidateEdgeEvidenceFile
$script:R5PromptForAdmissionTokens = [bool]$PromptForAdmissionTokens
$script:R5WindowMode = $false
$script:R5ManagedAdmission = $false
$script:R5BackupCreated = $false
$script:R5MutationAccepted = $false
$script:R5WriteForbidden = $false
$script:R5RestoreSucceeded = $false

function Get-R5CurrentSid { [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }

function Assert-R5TokenFileOwner([string]$TokenPath=$script:R5TokenPath) {
  if (-not (Test-Path -LiteralPath $TokenPath -PathType Leaf)) { throw 'R5_MGMT_DPAPI_TOKEN_FILE_MISSING' }
  $item = Get-Item -LiteralPath $TokenPath -Force -ErrorAction Stop
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'R5_MGMT_DPAPI_TOKEN_FILE_NOT_LOCAL' }
  $acl = Microsoft.PowerShell.Security\Get-Acl -LiteralPath $TokenPath -ErrorAction Stop
  $sid = Get-R5CurrentSid
  $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  if ($owner -cne $sid) { throw 'R5_MGMT_DPAPI_WRONG_WINDOWS_IDENTITY' }
}

function Read-R5ManagementToken([string]$TokenPath) {
  Assert-R5TokenFileOwner -TokenPath $TokenPath
  $encrypted = $null
  $cipher = $null
  $secure = $null
  try {
    $encrypted = [IO.File]::ReadAllText($TokenPath)
    # Windows PowerShell 5.1 Set-Content -Encoding UTF8 writes a BOM and a
    # trailing newline. ConvertFrom-SecureString emits a hex DPAPI payload,
    # but ConvertTo-SecureString rejects that otherwise-valid payload if the
    # file terminator is passed through. Strip only surrounding text markers,
    # then validate the ciphertext shape before invoking DPAPI.
    $cipher = $encrypted.Trim([char[]]@([char]0xFEFF,[char]0x20,[char]0x09,[char]0x0D,[char]0x0A))
    if ([string]::IsNullOrWhiteSpace($cipher) -or ($cipher.Length % 2) -ne 0 -or $cipher -cnotmatch '^[0-9A-Fa-f]+$') {
      throw 'R5_MGMT_DPAPI_CIPHERTEXT_FORMAT_INVALID'
    }
    $secure = Microsoft.PowerShell.Security\ConvertTo-SecureString -String $cipher -ErrorAction Stop
    if ($secure.Length -lt 20) { throw 'R5_MGMT_DPAPI_TOKEN_INVALID' }
    $pointer = [IntPtr]::Zero
    try {
      $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
      $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    } finally { if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) } }
    if ([string]::IsNullOrWhiteSpace($value)) { throw 'R5_MGMT_DPAPI_TOKEN_INVALID' }
    return $value
  } catch {
    if ($_.Exception.Message -match '^R5_MGMT_') { throw }
    throw 'R5_MGMT_DPAPI_DECRYPT_FAILED'
  } finally {
    if ($secure) { $secure.Dispose() }
    $encrypted = $null; $cipher = $null; $value = $null
  }
}

function Get-R5ManagementToken([string]$TokenPath=$script:R5TokenPath) {
  $script:R5ManagementToken = Read-R5ManagementToken -TokenPath $TokenPath
}

function Resolve-R5ManagedTokenFile([string]$Name) {
  if ($Name -cnotmatch '^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.dpapi(?:\.backup-[0-9]{8}-[0-9]{6})?$') {
    throw 'R5_MGMT_TOKEN_FILENAME_INVALID'
  }
  return (Join-Path (Join-Path $env:APPDATA 'MULTIPLAN') $Name)
}

function Get-R5CredentialRouting {
  if (-not (Test-Path -LiteralPath $script:R5CredentialRoutingPath -PathType Leaf)) { return $null }
  $record = Microsoft.PowerShell.Utility\ConvertFrom-Json -InputObject (Read-R5PrivateEncryptedFile -Path $script:R5CredentialRoutingPath) -ErrorAction Stop
  if ($record.schema -cne 'MULTIPLAN_R5_MANAGEMENT_CREDENTIAL_ROUTING_V1' -or $record.project_ref -cne $script:R5ProjectRef -or
      [string]$record.admin_file -ieq [string]$record.write_file) { throw 'R5_MGMT_CREDENTIAL_ROUTING_INVALID' }
  $null = Resolve-R5ManagedTokenFile -Name $record.admin_file
  $null = Resolve-R5ManagedTokenFile -Name $record.write_file
  return $record
}

function Initialize-R5CanonicalCredentials([string]$AdminFile,[string]$WriteFile) {
  $routing = Get-R5CredentialRouting
  if (-not $AdminFile -and -not $WriteFile -and $routing) {
    $AdminFile = $routing.admin_file
    $WriteFile = $routing.write_file
  }
  if (-not $AdminFile -or -not $WriteFile -or $AdminFile -ieq $WriteFile) { throw 'R5_MGMT_DISTINCT_DPAPI_FILES_REQUIRED' }
  if ($routing -and ($routing.admin_file -ine $AdminFile -or $routing.write_file -ine $WriteFile)) {
    throw 'R5_MGMT_CREDENTIAL_ROUTING_CONFLICT'
  }
  Get-R5ManagementToken -TokenPath (Resolve-R5ManagedTokenFile -Name $WriteFile)
  $script:R5DatabaseReadToken = Read-R5ManagementToken -TokenPath (Resolve-R5ManagedTokenFile -Name $AdminFile)
  if ($script:R5ManagementToken -ceq $script:R5DatabaseReadToken) { throw 'R5_MGMT_DISTINCT_CREDENTIALS_REQUIRED' }
  return [ordered]@{schema='MULTIPLAN_R5_MANAGEMENT_CREDENTIAL_ROUTING_V1';project_ref=$script:R5ProjectRef;admin_file=$AdminFile;write_file=$WriteFile}
}

function Get-R5SecretsManagementToken {
  param([switch]$ReadOnlyInspection)

  $routing = Get-R5CredentialRouting
  if ($routing) {
    $credentialFile = if ($ReadOnlyInspection) { $routing.admin_file } else { $routing.write_file }
    Get-R5ManagementToken -TokenPath (Resolve-R5ManagedTokenFile -Name $credentialFile)
  }
  else { Get-R5ManagementToken }
}

function Read-R5EphemeralManagementCredential([string]$Prompt) {
  $secure=Read-Host $Prompt -AsSecureString
  $pointer=[IntPtr]::Zero
  try {
    if (!$secure -or $secure.Length -eq 0) { throw 'R5_MGMT_CREDENTIAL_NOT_SUPPLIED' }
    $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $token=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
    if (!$token -or $token -match '[\s\p{C}]') { throw 'R5_MGMT_CREDENTIAL_FORMAT_INVALID' }
    return $token
  } finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    if ($secure) { $secure.Dispose() }
  }
}

function Clear-R5ManagementToken {
  $script:R5ManagementToken = $null
  $script:R5DatabaseReadToken = $null
}

function Enter-R5ManagementLock {
  $mutex = [Threading.Mutex]::new($false,'Global\MULTIPLAN_R5_LAB_uttzuegoegquowakyfoh')
  try {
    try { $acquired = $mutex.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $acquired = $true }
    if (-not $acquired) { throw 'R5_MGMT_ANOTHER_OPERATION_ACTIVE' }
    return $mutex
  } catch { $mutex.Dispose(); throw }
}

function Get-R5ManagementApiFailureCode {
  param(
    [Parameter(Mandatory=$true)][ValidateSet('GET','POST','DELETE')][string]$Method,
    [int]$HttpStatus = 0,
    [string]$WebStatus = '',
    [string]$ExceptionType = 'UnknownException'
  )
  if ($HttpStatus -eq 401) { return 'R5_MGMT_TOKEN_INVALID_OR_EXPIRED' }
  if ($HttpStatus -eq 403) {
    if ($Method -eq 'GET') { return 'R5_MGMT_SECRETS_READ_PERMISSION_DENIED' }
    return 'R5_MGMT_SECRETS_WRITE_PERMISSION_DENIED'
  }
  if ($HttpStatus -eq 404) { return ('R5_MGMT_API_ENDPOINT_OR_PROJECT_NOT_FOUND:' + $Method + '_404') }
  if ($HttpStatus -in @(400,422)) { return ('R5_MGMT_API_REQUEST_REJECTED:' + $Method + '_' + $HttpStatus) }
  if ($HttpStatus -eq 429) { return 'R5_MGMT_RATE_LIMITED' }
  if ($HttpStatus -ge 500 -and $HttpStatus -le 599) { return ('R5_MGMT_API_SERVER_FAILURE:' + $Method + '_' + $HttpStatus) }
  if ($HttpStatus -ge 300 -and $HttpStatus -le 399) { return 'R5_MGMT_REDIRECT_REJECTED' }
  if ($HttpStatus -gt 0) { return ('R5_MGMT_HTTP_FAILURE:' + $Method + '_' + $HttpStatus) }

  switch ($WebStatus) {
    'NameResolutionFailure' { return 'R5_MGMT_DNS_FAILURE' }
    'ProxyNameResolutionFailure' { return 'R5_MGMT_DNS_FAILURE' }
    'TrustFailure' { return 'R5_MGMT_TLS_CERTIFICATE_FAILURE' }
    'SecureChannelFailure' { return 'R5_MGMT_TLS_CHANNEL_FAILURE' }
    'ConnectFailure' { return 'R5_MGMT_CONNECTION_FAILURE' }
    'Timeout' { return 'R5_MGMT_REQUEST_TIMEOUT' }
    'ProxyFailure' { return 'R5_MGMT_PROXY_FAILURE' }
    'RequestCanceled' { return 'R5_MGMT_REQUEST_CANCELED' }
    'ConnectionClosed' { return 'R5_MGMT_CONNECTION_CLOSED' }
    'ReceiveFailure' { return 'R5_MGMT_RESPONSE_TRANSPORT_FAILURE' }
    'SendFailure' { return 'R5_MGMT_REQUEST_TRANSPORT_FAILURE' }
  }
  if ($ExceptionType -cnotmatch '^[A-Za-z][A-Za-z0-9]{0,63}$') { $ExceptionType = 'UnknownException' }
  return ('R5_MGMT_REQUEST_FAILED:' + $Method + '_' + $ExceptionType)
}

function Get-R5SafeSupabaseMessage([string]$Detail) {
  if (!$Detail -or $Detail.Length -gt 8192) { return '[unavailable or redacted]' }
  try { $parsed=ConvertFrom-Json -InputObject $Detail -ErrorAction Stop } catch { return '[unavailable or redacted]' }
  $message=if ($parsed.message -is [string]) { $parsed.message.Trim() } elseif ($parsed.error -is [string]) { $parsed.error.Trim() } else { '' }
  $safePatterns=@(
    '^(Invalid|Expired|Missing) (access token|JWT)\.?$',
    '^(Unauthorized|Forbidden|Not Found|Bad Request|Too Many Requests|Internal Server Error)\.?$',
    '^You do not have (permission|access) to (perform this action|access this project)\.?$',
    '^(Project not found|Invalid request body|Invalid JSON|Permission denied|Access token is expired)\.?$'
  )
  foreach ($pattern in $safePatterns) { if ($message -match $pattern) { return $message } }
  return '[unrecognized Supabase message redacted]'
}

function Write-R5ManagementApiFailure {
  param([string]$Method,[int]$HttpStatus,[string]$WebStatus,[string]$ExceptionChain,[string]$OperationChain,
    [string]$Path='/v1/projects/uttzuegoegquowakyfoh/secrets',[string]$Operation='secrets-list',[int]$Line,[string]$SupabaseMessage='[unavailable]')
  if ([string]::IsNullOrWhiteSpace($WebStatus)) { $WebStatus = 'none' }
  if ([string]::IsNullOrWhiteSpace($ExceptionChain)) { $ExceptionChain = 'none' }
  if ([string]::IsNullOrWhiteSpace($OperationChain)) { $OperationChain = 'none' }
  Write-Host ('R5_MGMT_API_FAILURE=operation:'+$Operation+';method:'+$Method+';endpoint:https://api.supabase.com'+$Path+';http_status:'+$HttpStatus+';supabase_message:'+$SupabaseMessage+';line:'+$Line+';transport:'+$WebStatus+';exception_chain:'+$ExceptionChain+';operation_chain:'+$OperationChain)
}

function Get-R5ManagementApiExceptionFacts {
  param([Parameter(Mandatory=$true)][System.Exception]$Exception)
  $types = [Collections.Generic.List[string]]::new()
  $operations = [Collections.Generic.List[string]]::new()
  $httpStatus = 0
  $webStatus = ''
  $current = $Exception
  $depth = 0
  while ($null -ne $current -and $depth -lt 5) {
    $typeName = $current.GetType().Name
    if ($typeName -notmatch '^[A-Za-z][A-Za-z0-9]{0,63}$') { $typeName = 'UnknownException' }
    $types.Add($typeName)
    $target = $current.TargetSite
    if ($target) {
      $declaring = if ($target.DeclaringType) { $target.DeclaringType.Name } else { 'UnknownType' }
      $methodName = $target.Name
      if ($declaring -notmatch '^[A-Za-z][A-Za-z0-9_]{0,63}$') { $declaring = 'UnknownType' }
      if ($methodName -notmatch '^[A-Za-z][A-Za-z0-9_]{0,63}$') { $methodName = 'UnknownMethod' }
      $operations.Add(($declaring + '.' + $methodName))
    }
    if ($current -is [Net.WebException]) {
      $webStatus = [string]$current.Status

    }
    if ($httpStatus -eq 0 -and $current.PSObject.Properties['Response'] -and $current.Response) {
      try { $httpStatus = [int]$current.Response.StatusCode } catch { $httpStatus = 0 }
    }
    $current = $current.InnerException
    $depth++
  }
  return [pscustomobject]@{
    HttpStatus=$httpStatus
    WebStatus=$webStatus
    ExceptionChain=(@($types.ToArray()) -join '>')
    OperationChain=(@($operations.ToArray() | Select-Object -Unique) -join '>')
    LeafExceptionType=if ($types.Count -gt 0) { [string]$types[$types.Count-1] } else { 'UnknownException' }
  }
}

function Invoke-R5ManagementApi {
  param(
    [Parameter(Mandatory=$true)][ValidateSet('GET','POST','DELETE')][string]$Method,
    [Parameter(Mandatory=$true)][string]$Path,
    [AllowNull()][string]$Body,
    [string]$AdmissionRunId,
    [string]$ResumeCodeVersion
  )
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  $isReadOnlyQueryEndpoint = $Path -ceq '/v1/projects/uttzuegoegquowakyfoh/database/query/read-only'
  $isDependencyRead = $isReadOnlyQueryEndpoint -or $Path -ceq '/v1/projects/uttzuegoegquowakyfoh/database/query'
  if ($isDependencyRead) {
    $queryText = if ($AdmissionRunId -and $ResumeCodeVersion) { Get-R5ResumableCandidateRunQuery -RunId $AdmissionRunId -ExpectedCodeVersion $ResumeCodeVersion }
      elseif ($AdmissionRunId) { Get-R5NewAdmissionQuery -RunId $AdmissionRunId }
      else { $script:R5BaselineQuery }
    $expectedQuery = [ordered]@{query=$queryText}
    if (-not $isReadOnlyQueryEndpoint) { $expectedQuery['read_only'] = $true }
    $dependencyBody = ConvertTo-Json -InputObject $expectedQuery -Compress
    if ($Method -cne 'POST' -or $Body -cne $dependencyBody) { throw 'R5_MGMT_PATH_NOT_ALLOWED' }
  } elseif ($Path -cne '/v1/projects/uttzuegoegquowakyfoh/secrets') { throw 'R5_MGMT_PATH_NOT_ALLOWED' }
  $operation = if ($isDependencyRead) { 'database-read-only' } elseif ($Method -ceq 'GET') { 'secrets-list' } elseif ($Method -ceq 'POST') { 'secrets-upsert' } else { 'secrets-delete' }
  $requestToken = if ($isDependencyRead) { $script:R5DatabaseReadToken } else { $script:R5ManagementToken }
  if (-not $requestToken) { throw 'R5_MGMT_OPERATION_TOKEN_NOT_LOADED' }

  $oldProtocol = [Net.ServicePointManager]::SecurityProtocol
  $headers = $null
  $requestUri = 'https://api.supabase.com' + $Path
  $result = $null
  $jsonItems = $null
  try {
    [Net.ServicePointManager]::SecurityProtocol = $oldProtocol -bor [Net.SecurityProtocolType]::Tls12
    $headers = @{ Authorization=('Bearer ' + $requestToken); Accept='application/json' }
    if ($Method -eq 'GET') {
      # PowerShell 5.1 can coerce an explicitly bound $null to an empty string
      # for [string] parameters. Never infer request-body presence from $Body:
      # passing an empty -Body to GET causes HttpWebRequest.CheckProtocol.
      # Bind GET exactly like the operator-proven read call, without -Body.
      $result = Invoke-RestMethod -Uri $requestUri -Method $Method -Headers $headers -TimeoutSec 20 -MaximumRedirection 0 -UseBasicParsing -ErrorAction Stop
    } elseif ($null -ne $Body -and $Body.Length -gt 0) {
      # Mutations always require their explicit JSON body.
      $result = Invoke-RestMethod -Uri $requestUri -Method $Method -Headers $headers -Body $Body -ContentType 'application/json' -TimeoutSec 20 -MaximumRedirection 0 -UseBasicParsing -ErrorAction Stop
    } else {
      throw 'R5_MGMT_REQUEST_BODY_REQUIRED'
    }
    # The endpoint and project are pinned above; redirect following is disabled,
    # and only the response is retained in memory for JSON parsing.
    if ($Method -eq 'GET' -or $isDependencyRead) {
      # Normalize a single pipeline wrapper if present. In Windows PowerShell
      # 5.1, ConvertTo-Json -InputObject on a raw Object[] serializes the
      # collection adapter (`Count`, `Value`) instead of the JSON array. First
      # materialize the items through @(), then serialize that array.
      if ($result -is [Array] -and $result.Count -eq 1 -and $result[0] -is [Array]) {
        $result = $result[0]
      }
      if ($null -eq $result) { $content = '[]' }
      else {
        $jsonItems = @($result)
        $content = ConvertTo-Json -InputObject $jsonItems -Depth 20 -Compress
      }
      return [pscustomobject]@{ Status=200; Content=[string]$content }
    }
    return [pscustomobject]@{ Status=200; Content='' }
  } catch {
    if ($_.Exception.Message -match '^R5_MGMT_') { throw }
    $facts = Get-R5ManagementApiExceptionFacts -Exception $_.Exception
    $errorDetail = if ($_.ErrorDetails) { $_.ErrorDetails.Message } else { $null }
    $message = Get-R5SafeSupabaseMessage -Detail $errorDetail
    Write-R5ManagementApiFailure -Method $Method -Path $Path -Operation $operation -HttpStatus $facts.HttpStatus -WebStatus $facts.WebStatus -ExceptionChain $facts.ExceptionChain -OperationChain $facts.OperationChain -Line $_.InvocationInfo.ScriptLineNumber -SupabaseMessage $message
    if ($isDependencyRead) {
      if ($facts.HttpStatus -in @(401,403)) { throw 'R5_BASELINE_DATABASE_READ_PERMISSION_REQUIRED' }
      throw ('R5_BASELINE_DATABASE_READ_FAILED:HTTP_' + $facts.HttpStatus)
    }
    if ($facts.HttpStatus -eq 403 -and $Method -ne 'GET') { $script:R5WriteForbidden = $true }
    throw (Get-R5ManagementApiFailureCode -Method $Method -HttpStatus $facts.HttpStatus -WebStatus $facts.WebStatus -ExceptionType $facts.LeafExceptionType)
  } finally {
    if ($headers) { $headers.Clear() }
    $requestToken = $null
    $requestUri = $null
    $jsonItems = $null
    $result=$null
    [Net.ServicePointManager]::SecurityProtocol = $oldProtocol
  }
}

function Get-R5RemoteSecrets {
  $response = Invoke-R5ManagementApi -Method GET -Path ('/v1/projects/' + $script:R5ProjectRef + '/secrets') -Body $null
  if ($response.Status -ne 200) {
    Write-R5ManagementApiFailure -Method GET -HttpStatus ([int]$response.Status) -WebStatus '' -ExceptionChain 'UnexpectedHttpStatus' -OperationChain 'Invoke-R5ManagementApi'
    throw ('R5_MGMT_SECRETS_READ_FAILED:GET_' + [int]$response.Status)
  }
  try { $items = ConvertFrom-Json -InputObject $response.Content -ErrorAction Stop }
  catch {
    Write-R5ManagementApiFailure -Method GET -HttpStatus 200 -WebStatus '' -ExceptionChain 'InvalidJsonResponse' -OperationChain 'ConvertFrom-Json'
    throw 'R5_MGMT_SECRETS_RESPONSE_INVALID'
  }
  $map = @{}
  foreach ($item in @($items)) {
    $name = [string]$item.name
    if ($name -notmatch '^[A-Za-z][A-Za-z0-9_]*$') { throw ('R5_MGMT_SECRET_NAME_INVALID:' + $name) }
    if ($map.ContainsKey($name)) { throw 'R5_MGMT_SECRET_NAME_DUPLICATE' }
    if ($null -eq $item.value) { throw 'R5_MGMT_SECRET_VALUE_UNAVAILABLE' }
    $map[$name] = [string]$item.value
  }
  return $map
}

function Invoke-R5ManagementSecretsReadPreflight {
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  if (-not $script:R5ManagementToken) { throw 'R5_MGMT_TOKEN_NOT_LOADED' }
  $remote = Get-R5RemoteSecrets
  try {
    # Deliberately report only the count; secret names and values stay in memory.
    Write-Host ('R5_MANAGEMENT_API_READONLY_PREFLIGHT=PASS;PROJECT=' + $script:R5ProjectRef + ';SECRET_COUNT=' + $remote.Count + ';VALUES=NOT_DISPLAYED')
    return [int]$remote.Count
  } finally { $remote = $null }
}

function Get-R5StateLabel([hashtable]$Secrets,[string]$Name) {
  if (-not $Secrets.ContainsKey($Name)) { return 'ABSENT' }
  # The deployed R5 entrypoints activate only on the exact string "1".
  # Report a derived state, never the configured secret value.
  $value=[string]$Secrets[$Name]
  if ($value -ceq '1') { return 'PRESENT_OPEN' }
  # Management API secret listings may expose SHA-256 fingerprints. A
  # fingerprint of the activating literal is still evidence of an open gate.
  if ($value -match '^[0-9a-fA-F]{64}$') {
    $sha=[Security.Cryptography.SHA256]::Create()
    $activeBytes=$null
    try {
      $activeBytes=[Text.Encoding]::UTF8.GetBytes('1')
      $activeDigest=([BitConverter]::ToString($sha.ComputeHash($activeBytes))).Replace('-','').ToLowerInvariant()
      if ($value.ToLowerInvariant() -ceq $activeDigest) { return 'PRESENT_OPEN' }
    } finally { $sha.Dispose(); $activeBytes=$null; $activeDigest=$null }
  }
  return 'PRESENT_CLOSED'
}

function Assert-R5BaselineRecord([object]$Baseline) {
  if ($Baseline.schema -cne 'MULTIPLAN_R5_REMOTE_BASELINE_V1' -or
      $Baseline.project_ref -cne $script:R5ProjectRef -or
      @($Baseline.entries).Count -ne $script:R5AllowNames.Count) { throw 'R5_MGMT_BACKUP_INVALID' }
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  foreach($entry in @($Baseline.entries)) {
    $name=[string]$entry.name
    if ($name -notin $script:R5AllowNames -or -not $seen.Add($name) -or
        ($entry.present -isnot [bool]) -or
        ($entry.present -and $entry.value -isnot [string]) -or
        (-not $entry.present -and $null -ne $entry.value)) { throw 'R5_MGMT_BACKUP_INVALID' }
  }
  if ($seen.Count -ne $script:R5AllowNames.Count) { throw 'R5_MGMT_BACKUP_INVALID' }
}

function Get-R5ReadOnlyBaselineInspection([hashtable]$Remote) {
  if (-not (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) {
    return [pscustomobject]@{ State='NO_BASELINE'; Baseline=$null }
  }
  $plain=$null; $baseline=$null
  try {
    $plain=Read-R5PrivateEncryptedFile $script:R5BackupPath
    $baseline=ConvertFrom-Json -InputObject $plain -ErrorAction Stop
    try { Assert-R5BaselineRecord -Baseline $baseline }
    catch { return [pscustomobject]@{ State='INVALID'; Baseline=$null } }
    # The Management API secret-list endpoint returns SHA-256 fingerprints,
    # not recoverable values. V1 has no provenance field to distinguish a
    # SHA-shaped literal (including a code version) from an API fingerprint.
    foreach($entry in @($baseline.entries)) {
      if ($entry.present -eq $true -and [string]$entry.value -match '^[0-9a-fA-F]{64}$') {
        return [pscustomobject]@{ State='RESTORE_BLOCKED_HASH_ONLY'; Baseline=$null }
      }
    }
    $state=if (Test-R5BaselineMatchesRemote -Baseline $baseline -Remote $Remote) { 'MATCH' } else { 'RESTORE_PENDING' }
    return [pscustomobject]@{ State=$state; Baseline=$baseline }
  } catch {
    return [pscustomobject]@{ State='INVALID'; Baseline=$null }
  } finally { $plain=$null }
}

function Read-R5BaselineRecord {
  if (-not (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) { throw 'R5_MGMT_BACKUP_MISSING' }
  $plain=$null
  try {
    $plain=Read-R5PrivateEncryptedFile $script:R5BackupPath
    $baseline=ConvertFrom-Json -InputObject $plain -ErrorAction Stop
    Assert-R5BaselineRecord -Baseline $baseline
    return $baseline
  } catch {
    if ($_.Exception.Message -match '^R5_MGMT_') { throw }
    throw 'R5_MGMT_BACKUP_INVALID'
  } finally { $plain=$null }
}

function Test-R5WindowBaselineMatchesCurrentRemote {
  if (-not (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) { return $false }
  $remote=Get-R5RemoteSecrets
  try {
    $inspection=Get-R5ReadOnlyBaselineInspection -Remote $remote
    if ($inspection.State -cne 'MATCH' -or $null -eq $inspection.Baseline) { return $false }
    Test-R5SecretBaselineSafe -Secrets $remote
    return $true
  } catch { return $false }
  finally { $remote=$null; $inspection=$null }
}

function Get-R5TimeWindowPairState([hashtable]$Remote,[string]$StartName,[string]$EndName) {
  $hasStart=$Remote.ContainsKey($StartName); $hasEnd=$Remote.ContainsKey($EndName)
  if (-not $hasStart -and -not $hasEnd) { return 'ABSENT' }
  if (-not $hasStart -or -not $hasEnd) { return 'INCOMPLETE' }
  $start=[DateTimeOffset]::MinValue; $end=[DateTimeOffset]::MinValue
  if (-not [DateTimeOffset]::TryParse([string]$Remote[$StartName],[ref]$start) -or
      -not [DateTimeOffset]::TryParse([string]$Remote[$EndName],[ref]$end)) { return 'UNPARSEABLE' }
  if ($end -le $start) { return 'INVALID_ORDER' }
  if (($end-$start).TotalSeconds -gt 600) { return 'EXCEEDS_MAX_DURATION' }
  $now=[DateTimeOffset]::UtcNow
  if ($now -lt $start.ToUniversalTime()) { return 'SCHEDULED' }
  if ($now -lt $end.ToUniversalTime()) { return 'ACTIVE' }
  return 'EXPIRED'
}

function Get-R5TimeWindowState([hashtable]$Remote) {
  $initializer=Get-R5TimeWindowPairState -Remote $Remote -StartName 'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT' -EndName 'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT'
  $checkpoint=Get-R5TimeWindowPairState -Remote $Remote -StartName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT' -EndName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'
  if ($initializer -eq 'ACTIVE' -or $checkpoint -eq 'ACTIVE') { return 'ACTIVE' }
  if ($initializer -eq 'SCHEDULED' -or $checkpoint -eq 'SCHEDULED') { return 'SCHEDULED' }
  if ($initializer -eq 'EXPIRED' -or $checkpoint -eq 'EXPIRED') { return 'EXPIRED' }
  if ($initializer -eq 'ABSENT' -and $checkpoint -eq 'ABSENT') { return 'ABSENT' }
  return 'INVALID_OR_INCOMPLETE'
}

function Get-R5Sha256Hex([string]$Value) {
  $sha=[Security.Cryptography.SHA256]::Create()
  $bytes=$null
  try {
    $bytes=[Text.Encoding]::UTF8.GetBytes($Value)
    return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()
  } finally { $sha.Dispose(); $bytes=$null }
}

function Test-R5RemoteValueMatchesExpected([string]$RemoteValue,[string]$ExpectedValue) {
  if ($RemoteValue -ceq $ExpectedValue) { return $true }
  if ($RemoteValue -match '^[0-9a-fA-F]{64}$' -and
      $RemoteValue.ToLowerInvariant() -ceq (Get-R5Sha256Hex -Value $ExpectedValue)) { return $true }
  return $false
}

function Assert-R5RemoteRestorePreconditions([hashtable]$Remote,[object]$Baseline=$null) {
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) {
    throw 'R5_MGMT_TARGET_PIN_FAILED'
  }
  foreach ($gateName in $script:R5ActivationGates) {
    if ((Get-R5StateLabel -Secrets $Remote -Name $gateName) -eq 'PRESENT_OPEN') {
      throw 'R5_MGMT_RESTORE_BLOCKED_GATE_OPEN'
    }
  }
  $baselineMap=@{}
  foreach($entry in @($Baseline.entries)) { if ($entry.present -eq $true) { $baselineMap[[string]$entry.name]=[string]$entry.value } }
  foreach ($pair in @(
    @{Start='MULTIPLAN_PLAN_RUN_TEST_STARTS_AT';End='MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT'},
    @{Start='MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT';End='MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'}
  )) {
    $state=Get-R5TimeWindowPairState -Remote $Remote -StartName $pair.Start -EndName $pair.End
    if ($state -in @('ACTIVE','SCHEDULED')) { throw 'R5_MGMT_RESTORE_BLOCKED_WINDOW_ACTIVE_OR_SCHEDULED' }
    if ($state -in @('ABSENT','EXPIRED')) { continue }
    $baselineState=Get-R5TimeWindowPairState -Remote $baselineMap -StartName $pair.Start -EndName $pair.End
    $matchesBaseline=$baselineState -in @('ABSENT','EXPIRED')
    foreach($name in @($pair.Start,$pair.End)) {
      if ($baselineMap.ContainsKey($name)) {
        if (-not $Remote.ContainsKey($name) -or -not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$Remote[$name]) -ExpectedValue ([string]$baselineMap[$name]))) { $matchesBaseline=$false }
      } elseif ($Remote.ContainsKey($name)) { $matchesBaseline=$false }
    }
    if (-not $matchesBaseline) { throw 'R5_MGMT_RESTORE_BLOCKED_WINDOW_STATE_UNVERIFIABLE' }
  }
  $baselineMap=$null
}

function Invoke-R5ExistingStateReadOnly {
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  $remote=Get-R5RemoteSecrets
  try {
    $inspection=Get-R5ReadOnlyBaselineInspection -Remote $remote
    Write-Host ('R5_EXISTING_STATE_TARGET=' + $script:R5ProjectRef)
    Write-Host ('R5_BASELINE_STATE=' + $inspection.State)
    Write-Host ('R5_INITIALIZER_WINDOW_STATE=' + (Get-R5TimeWindowPairState -Remote $remote -StartName 'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT' -EndName 'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT'))
    Write-Host ('R5_CHECKPOINT_WINDOW_STATE=' + (Get-R5TimeWindowPairState -Remote $remote -StartName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT' -EndName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'))
    Write-Host ('R5_TEST_WINDOW_STATE=' + (Get-R5TimeWindowState -Remote $remote))
    foreach($name in $script:R5ActivationGates) { Write-Host ('R5_FLAG=' + $name + ';STATE=' + (Get-R5StateLabel -Secrets $remote -Name $name)) }
    if ($inspection.State -eq 'RESTORE_PENDING') {
      Write-Host 'R5_RESTORE_ACTION=REQUIRED_BEFORE_NEW_WINDOW;DPAPI_BASELINE_MATCHES_THIS_PROJECT=YES'
    } elseif ($inspection.State -eq 'RESTORE_BLOCKED_HASH_ONLY') {
      Write-Host 'R5_RESTORE_ACTION=BLOCKED_HASH_ONLY_BASELINE;ORIGINAL_VALUES_NOT_RECOVERABLE_FROM_DIGESTS;BACKUP_RETAINED'
    } elseif ($inspection.State -eq 'MATCH') {
      Write-Host 'R5_RESTORE_ACTION=NONE;REMOTE_MATCHES_ENCRYPTED_BASELINE=YES;BACKUP_RETAINED'
    } elseif ($inspection.State -eq 'NO_BASELINE') {
      Write-Host 'R5_ORIGIN_CLASSIFICATION=UNKNOWN_WITHOUT_BASELINE;NO_REMOTE_CHANGE_PERFORMED'
    } else {
      Write-Host 'R5_RESTORE_ACTION=BLOCKED_INVALID_BASELINE;NO_REMOTE_CHANGE_PERFORMED'
    }
    Write-Host 'R5_REMOTE_VALUES=NOT_DISPLAYED'
  } finally { $remote=$null; $inspection=$null }
}

function Invoke-R5BaselineReconciliationReadOnly {
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  $baseline=Read-R5BaselineRecord
  $remote=Get-R5RemoteSecrets
  try {
    Write-Host ('R5_RECONCILIATION_PROJECT=' + $script:R5ProjectRef)
    Write-Host 'R5_RECONCILIATION_BASELINE_SOURCE=DPAPI_V1_MANAGEMENT_API_LIST_FINGERPRINTS'
    Write-Host 'R5_RECONCILIATION_BASELINE_RESTORABLE_EXACTLY=NO'
    foreach($name in $script:R5ActivationGates) {
      Write-Host ('R5_GATE=' + $name + ';STATE=' + (Get-R5StateLabel -Secrets $remote -Name $name))
      $entry=@($baseline.entries | Where-Object { [string]$_.name -ceq $name }) | Select-Object -First 1
      $baseLiteral=if($entry -and $entry.present){Get-R5KnownGateLiteralClass -Value ([string]$entry.value)}elseif($entry){'ABSENT'}else{'UNKNOWN'}
      $remoteLiteral=if($remote.ContainsKey($name)){Get-R5KnownGateLiteralClass -Value ([string]$remote[$name])}else{'ABSENT'}
      Write-Host ('R5_GATE_FINGERPRINT=' + $name + ';BASELINE_CANDIDATE=' + $baseLiteral + ';CURRENT_CANDIDATE=' + $remoteLiteral)
    }
    foreach($pair in @(
      @{Label='INITIALIZER';Start='MULTIPLAN_PLAN_RUN_TEST_STARTS_AT';End='MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT'},
      @{Label='CHECKPOINT';Start='MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT';End='MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'}
    )) {
      Write-Host ('R5_WINDOW=' + $pair.Label + ';STATE=' + (Get-R5TimeWindowPairState -Remote $remote -StartName $pair.Start -EndName $pair.End))
    }
    foreach($entry in @($baseline.entries)) {
      $name=[string]$entry.name
      if (-not $entry.present -and -not $remote.ContainsKey($name)) { $status='ABSENT_BOTH' }
      elseif (-not $entry.present -and $remote.ContainsKey($name)) { $status='PRESENT_ONLY_CURRENT' }
      elseif ($entry.present -and -not $remote.ContainsKey($name)) { $status='MISSING_CURRENT' }
      elseif ([string]$entry.value -ceq [string]$remote[$name]) { $status='FINGERPRINT_MATCH' }
      elseif ([string]$entry.value -match '^[0-9a-fA-F]{64}$' -and
          ([string]$remote[$name]).ToLowerInvariant() -ceq (Get-R5Sha256Hex -Value ([string]$entry.value))) { $status='CURRENT_IS_REHASH_OF_BASELINE_FINGERPRINT' }
      else { $status='FINGERPRINT_DIFFERENT' }
      Write-Host ('R5_VARIABLE=' + $name + ';BASELINE_CURRENT=' + $status)
    }
    $candidateRoots=@(
      (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'docs'),
      (Join-Path $PSScriptRoot '..\..\docs'),
      (Join-Path $PSScriptRoot '..\..\artifacts\r5')
    ) | ForEach-Object { [IO.Path]::GetFullPath($_) } | Select-Object -Unique
    $candidateMatches=@(Find-R5BaselineCandidateSources -Baseline $baseline -Remote $remote -RootPaths $candidateRoots)
    if ($candidateMatches.Count -eq 0) { Write-Host 'R5_LOCAL_CANDIDATE_SEARCH=NO_EXACT_MATCH_FOUND;SOURCES=DOCS_AND_R5_ARTIFACTS' }
    else { foreach($match in $candidateMatches) { Write-Host ('R5_LOCAL_CANDIDATE_MATCH=VARIABLE:' + $match.Variable + ';SOURCE:' + $match.Source + ';MATCHES:' + $match.Matches) } }
    $profilePath=Join-Path $script:R5ProfileHome 'lab-profile.json'
    if (Test-Path -LiteralPath $profilePath -PathType Leaf) {
      try {
        $profile=Get-Content -LiteralPath $profilePath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
        if ($profile.project_ref -ceq $script:R5ProjectRef -and $profile.versions_json -is [string]) {
          $name='MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON'
          $entry=@($baseline.entries | Where-Object { [string]$_.name -ceq $name }) | Select-Object -First 1
          $baselineMatch=if($entry -and $entry.present){Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$entry.value) -ExpectedValue ([string]$profile.versions_json)}else{$false}
          $currentMatch=if($remote.ContainsKey($name)){Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$remote[$name]) -ExpectedValue ([string]$profile.versions_json)}else{$false}
          Write-Host ('R5_LOCAL_SOURCE=lab-profile.json;VARIABLE=' + $name + ';BASELINE_MATCH=' + $(if($baselineMatch){'YES'}else{'NO'}) + ';CURRENT_MATCH=' + $(if($currentMatch){'YES'}else{'NO'}))
        }
      } catch { Write-Host 'R5_LOCAL_SOURCE=lab-profile.json;STATUS=UNREADABLE_OR_INVALID;VALUES=NOT_DISPLAYED' }
      finally { $profile=$null }
    } else { Write-Host 'R5_LOCAL_SOURCE=lab-profile.json;STATUS=ABSENT' }
    try {
      $node=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
      if (-not $node) { $node=Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 }
      if ($node) {
        $expression="import {localReviewCodeVersion} from './shadow/pipeline-v1/local-review-checkpoint.mjs'; process.stdout.write(localReviewCodeVersion());"
        $savedPreference=$ErrorActionPreference
        try { $ErrorActionPreference='Continue'; $candidateOutput=@(& $node.Source '--input-type=module' '-e' $expression 2>&1); $candidateExit=$LASTEXITCODE }
        finally { $ErrorActionPreference=$savedPreference }
        $candidate=(@($candidateOutput | ForEach-Object {[string]$_}) -join '').Trim()
        if ($candidateExit -eq 0 -and $candidate -cmatch '^[a-f0-9]{64}$') {
          $name='MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'
          $entry=@($baseline.entries | Where-Object { [string]$_.name -ceq $name }) | Select-Object -First 1
          $baselineMatch=if($entry -and $entry.present){Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$entry.value) -ExpectedValue $candidate}else{$false}
          $currentMatch=if($remote.ContainsKey($name)){Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$remote[$name]) -ExpectedValue $candidate}else{$false}
          Write-Host ('R5_LOCAL_SOURCE=current-checkout;VARIABLE=' + $name + ';BASELINE_MATCH=' + $(if($baselineMatch){'YES'}else{'NO'}) + ';CURRENT_MATCH=' + $(if($currentMatch){'YES'}else{'NO'}))
        } else { Write-Host 'R5_LOCAL_SOURCE=current-checkout;VARIABLE=MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION;STATUS=UNAVAILABLE' }
        $candidate=$null; $candidateOutput=$null
      } else { Write-Host 'R5_LOCAL_SOURCE=current-checkout;VARIABLE=MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION;STATUS=NODE_UNAVAILABLE' }
    } catch { Write-Host 'R5_LOCAL_SOURCE=current-checkout;VARIABLE=MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION;STATUS=DERIVATION_FAILED' }
    Write-Host 'R5_RECONCILIATION_VALUES=NOT_DISPLAYED'
    Write-Host 'R5_REMOTE_WRITES=NONE'
  } finally { $baseline=$null; $remote=$null }
}

function Get-R5VerifiedVersionsRestoreCandidate {
  param([string]$ProfileHome=$script:R5ProfileHome)
  $profilePath=Join-Path $ProfileHome 'lab-profile.json'
  if (-not (Test-Path -LiteralPath $profilePath -PathType Leaf)) { throw 'R5_RECONCILIATION_LAB_PROFILE_MISSING' }
  try { $profile=Get-Content -LiteralPath $profilePath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop }
  catch { throw 'R5_RECONCILIATION_LAB_PROFILE_INVALID' }
  try {
    if ($profile.project_ref -cne $script:R5ProjectRef -or
        [string]$profile.supabase_url -cne ('https://' + $script:R5ProjectRef + '.supabase.co') -or
        $profile.versions_json -isnot [string] -or [string]::IsNullOrWhiteSpace([string]$profile.versions_json)) {
      throw 'R5_RECONCILIATION_LAB_PROFILE_TARGET_MISMATCH'
    }
    try { $null=ConvertFrom-Json -InputObject ([string]$profile.versions_json) -ErrorAction Stop }
    catch { throw 'R5_RECONCILIATION_VERSIONS_SOURCE_INVALID' }
    return [pscustomobject]@{ Value=[string]$profile.versions_json; Source='lab-profile.json'; ProjectRef=[string]$profile.project_ref }
  } finally { $profile=$null }
}

function Get-R5TemporaryStateSnapshot {
  param([Parameter(Mandatory=$true)][hashtable]$Remote)
  $snapshotNames=@(@($script:R5AllowNames) + @($Remote.Keys | ForEach-Object {[string]$_}) | Select-Object -Unique)
  $entries=@(foreach($name in $snapshotNames) {
    $present=$Remote.ContainsKey($name)
    $apiValue=if($present){[string]$Remote[$name]}else{$null}
    $state=if($name -in $script:R5ActivationGates){Get-R5StateLabel -Secrets $Remote -Name $name}else{if($present){'PRESENT'}else{'ABSENT'}}
    [pscustomobject]@{
      name=$name
      present=[bool]$present
      state=$state
      # Management API list values are fingerprints. Store only a hash of the
      # returned representation; this record is evidence, never a restore source.
      management_api_value_sha256=if($present){Get-R5Sha256Hex -Value $apiValue}else{$null}
    }
    $apiValue=$null
  })
  return [ordered]@{
    schema='MULTIPLAN_R5_RECONCILIATION_FINGERPRINT_SNAPSHOT_V1'
    project_ref=$script:R5ProjectRef
    captured_at=[DateTime]::UtcNow.ToString('o')
    purpose='PRE_DELETE_RECONCILIATION_EVIDENCE_NOT_RESTORABLE'
    source='SUPABASE_MANAGEMENT_API_SECRET_LIST_FINGERPRINTS'
    entries=$entries
  }
}

function Test-R5NoActiveLocalWindowProcess {
  # If Windows cannot enumerate process command lines, fail closed. Never emit
  # command lines: they can contain user supplied data.
  try { $processes=@(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop) }
  catch { throw 'R5_RECONCILIATION_PROCESS_STATE_UNVERIFIABLE' }
  $selfPid=[Diagnostics.Process]::GetCurrentProcess().Id
  $excluded=[Collections.Generic.HashSet[int]]::new()
  $cursor=[int]$selfPid
  for($depth=0;$depth -lt 16 -and $cursor -gt 0;$depth++) {
    if (-not $excluded.Add($cursor)) { break }
    $selfRecord=@($processes | Where-Object { [int]$_.ProcessId -eq $cursor }) | Select-Object -First 1
    if (-not $selfRecord -or [int]$selfRecord.ParentProcessId -eq $cursor) { break }
    $cursor=[int]$selfRecord.ParentProcessId
  }
  $pattern='(?i)(Invoke-Controlled-LabR5Window|Invoke-R5IntegratedWindow|Invoke-R5ManagementWindow|r5-management-window-safety|stage7-r5[\\/].*(test|window))'
  $active=@($processes | Where-Object { -not $excluded.Contains([int]$_.ProcessId) -and [string]$_.CommandLine -match $pattern })
  $processes=$null; $excluded=$null; $selfRecord=$null
  if ($active.Count -gt 0) { $active=$null; throw 'R5_RECONCILIATION_ACTIVE_LOCAL_TEST_OR_WINDOW' }
  $active=$null
  return $true
}

function Assert-R5ReconciliationSafePreconditions {
  param([Parameter(Mandatory=$true)][hashtable]$Remote,[string]$ProfileHome=$script:R5ProfileHome)
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  foreach($gate in $script:R5ActivationGates) {
    if (-not $Remote.ContainsKey($gate) -or -not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$Remote[$gate]) -ExpectedValue '0')) {
      throw ('R5_RECONCILIATION_GATE_NOT_VERIFIABLY_CLOSED:' + $gate)
    }
  }
  $profile=Get-R5VerifiedVersionsRestoreCandidate -ProfileHome $ProfileHome
  try {
    $baseline=Read-R5BaselineRecord
    try {
      $baselineMap=@{}
      foreach($entry in @($baseline.entries)) { $baselineMap[[string]$entry.name]=$entry }
      $versionsEntry=$baselineMap['MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON']
      if (-not $versionsEntry -or -not $versionsEntry.present -or -not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$versionsEntry.value) -ExpectedValue $profile.Value)) {
        throw 'R5_RECONCILIATION_VERSIONS_PROFILE_BASELINE_MISMATCH'
      }
      if (-not $Remote.ContainsKey('MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON') -or
          [string]$Remote['MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON'] -cne (Get-R5Sha256Hex -Value ([string]$versionsEntry.value))) {
        throw 'R5_RECONCILIATION_VERSIONS_REMOTE_DRIFT'
      }
      foreach($name in $script:R5InvalidTemporaryNames) {
        $entry=$baselineMap[$name]
        if (-not $entry -or -not $entry.present -or [string]$entry.value -notmatch '^[0-9a-fA-F]{64}$' -or
            -not $Remote.ContainsKey($name) -or
            [string]$Remote[$name] -cne (Get-R5Sha256Hex -Value ([string]$entry.value))) {
          throw ('R5_RECONCILIATION_TEMPORARY_STATE_DRIFT:'+$name)
        }
      }
      $baselineMap=$null
    } finally { $baseline=$null }
    if (-not $Remote.ContainsKey('MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON') -or
        (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$Remote['MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON']) -ExpectedValue $profile.Value)) {
      throw 'R5_RECONCILIATION_VERSIONS_NOT_DAMAGED_AS_EXPECTED'
    }
  } finally { $profile=$null }
  [void](Test-R5NoActiveLocalWindowProcess)
  return $true
}

function Save-R5ReconciliationFingerprintSnapshot {
  param([Parameter(Mandatory=$true)][hashtable]$Remote,[string]$ProfileHome=$script:R5ProfileHome)
  $snapshot=Get-R5TemporaryStateSnapshot -Remote $Remote
  $json=ConvertTo-Json -InputObject $snapshot -Depth 8 -Compress
  $stamp=[DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fffZ')
  $reconciliationSnapshotName='reconciliation-fingerprints-'+$stamp+'-'+[guid]::NewGuid().ToString('N')+'.dpapi'
  $reconciliationSnapshotFullPath=[IO.Path]::GetFullPath([IO.Path]::Combine($ProfileHome,$reconciliationSnapshotName))
  try {
    New-R5PrivateEncryptedFile -Path $reconciliationSnapshotFullPath -PlainText $json
    if (-not (Test-Path -LiteralPath $reconciliationSnapshotFullPath -PathType Leaf)) { throw 'R5_RECONCILIATION_SNAPSHOT_FILE_NOT_CREATED' }
    $verified=Read-R5PrivateEncryptedFile -Path $reconciliationSnapshotFullPath
    if (-not (Test-Path -LiteralPath $reconciliationSnapshotFullPath -PathType Leaf)) { throw 'R5_RECONCILIATION_SNAPSHOT_FILE_LOST' }
    try {
      $parsed=ConvertFrom-Json -InputObject $verified -ErrorAction Stop
      if ($parsed.schema -cne 'MULTIPLAN_R5_RECONCILIATION_FINGERPRINT_SNAPSHOT_V1' -or
          $parsed.purpose -cne 'PRE_DELETE_RECONCILIATION_EVIDENCE_NOT_RESTORABLE' -or
          $parsed.project_ref -cne $script:R5ProjectRef -or @($parsed.entries).Count -ne @($snapshot.entries).Count) {
        throw 'R5_RECONCILIATION_SNAPSHOT_VERIFY_FAILED'
      }
      $expectedNames=@($snapshot.entries | ForEach-Object {[string]$_.name} | Sort-Object)
      $actualNames=@($parsed.entries | ForEach-Object {[string]$_.name} | Sort-Object)
      if (($expectedNames -join '|') -cne ($actualNames -join '|')) { throw 'R5_RECONCILIATION_SNAPSHOT_VERIFY_FAILED' }
    } finally { $verified=$null; $parsed=$null }
    $snapshotFileInfo=@(Get-ChildItem -LiteralPath $ProfileHome -Filter $reconciliationSnapshotName -File -ErrorAction Stop)
    if ($snapshotFileInfo.Count -ne 1) { throw 'R5_RECONCILIATION_SNAPSHOT_VERIFY_FAILED' }
    return [string]$snapshotFileInfo[0].Name
  } finally { $json=$null; $snapshot=$null }
}

function Invoke-R5AdmissionDatabaseRead([string]$Query,[string]$AdmissionRunId,[string]$ResumeCodeVersion) {
  $body = ConvertTo-Json -InputObject ([ordered]@{query=$Query}) -Compress
  try { $response = Invoke-R5ManagementApi -Method POST -Path '/v1/projects/uttzuegoegquowakyfoh/database/query/read-only' -Body $body -AdmissionRunId $AdmissionRunId -ResumeCodeVersion $ResumeCodeVersion }
  catch {
    if ($_.Exception.Message -cne 'R5_BASELINE_DATABASE_READ_PERMISSION_REQUIRED') { throw }
    # The standard endpoint also enforces read_only and documents an alternate
    # Database permission. Keep the SQL fixed and the visibility check mandatory.
    $body = ConvertTo-Json -InputObject ([ordered]@{query=$Query;read_only=$true}) -Compress
    $response = Invoke-R5ManagementApi -Method POST -Path '/v1/projects/uttzuegoegquowakyfoh/database/query' -Body $body -AdmissionRunId $AdmissionRunId -ResumeCodeVersion $ResumeCodeVersion
  }
  $rows = @(ConvertFrom-Json -InputObject $response.Content -ErrorAction Stop)
  if ($rows.Count -eq 1 -and $rows[0] -is [array]) { $rows = @($rows[0]) }
  if ($rows.Count -ne 1 -or $rows[0].full_visibility -isnot [bool] -or -not $rows[0].full_visibility) {
    throw 'R5_BASELINE_DATABASE_VISIBILITY_UNVERIFIED'
  }
  return $rows[0]
}

function Assert-R5CanonicalDependenciesAbsent {
  $row = Invoke-R5AdmissionDatabaseRead -Query $script:R5BaselineQuery
  foreach ($name in @('contexts','attempts','checkpoints','operations')) {
    $count = $row.$name
    if (($count -isnot [int] -and $count -isnot [long]) -or $count -ne 0) { throw 'R5_BASELINE_DURABLE_DEPENDENCY_PRESENT_OR_UNVERIFIED' }
  }
}

function Get-R5NewAdmissionQuery([string]$RunId) {
  if ($RunId -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
) {
    throw 'R5_ADMISSION_NEW_UUID_REQUIRED'
  }
  return @"
SELECT NOT (pg_catalog.row_security_active('public.plan_runs'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.canonical_contexts'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.attempts'::regclass)) AS full_visibility,
       NOT EXISTS (SELECT 1 FROM public.plan_runs WHERE run_id='$RunId'::uuid)
         AND NOT EXISTS (SELECT 1 FROM multiplan_recovery_isolated.canonical_contexts WHERE run_id='$RunId'::uuid)
         AND NOT EXISTS (SELECT 1 FROM multiplan_recovery_isolated.attempts WHERE run_id='$RunId'::uuid) AS run_unused,
       NOT EXISTS (SELECT 1 FROM multiplan_recovery_isolated.attempts WHERE lease_until>clock_timestamp()) AS no_active_lease
"@
}

function Assert-R5NewAdmissionRun([string]$RunId) {
  foreach ($marker in @('active-window.json','active-window-verified.json')) {
    if (Test-Path -LiteralPath (Join-Path $script:R5ProfileHome $marker)) { throw 'R5_BASELINE_LOCAL_WINDOW_STATE_PRESENT' }
  }
  $query = Get-R5NewAdmissionQuery -RunId $RunId
  $row = Invoke-R5AdmissionDatabaseRead -Query $query -AdmissionRunId $RunId
  if ($row.run_unused -isnot [bool] -or !$row.run_unused -or $row.no_active_lease -isnot [bool] -or !$row.no_active_lease) {
    throw 'R5_ADMISSION_RUN_OR_LEASE_CONFLICT'
  }
}

function Get-R5ResumableCandidateRunQuery([string]$RunId,[string]$ExpectedCodeVersion) {
  if ($RunId -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') {
    throw 'R5_ADMISSION_RESUME_UUID_REQUIRED'
  }
  if ($ExpectedCodeVersion -cnotmatch '^[a-f0-9]{64}$') {
    throw 'R5_ADMISSION_CANDIDATE_CODE_INVALID'
  }
  return @"
SELECT NOT (pg_catalog.row_security_active('public.plan_runs'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.canonical_contexts'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.attempts'::regclass)
         OR pg_catalog.row_security_active('multiplan_recovery_isolated.checkpoints'::regclass)) AS full_visibility,
       EXISTS (SELECT 1 FROM public.plan_runs WHERE run_id='$RunId'::uuid AND status='GENERATING' AND (validator_json->'final_output_snapshot') IS NULL) AS run_generating,
       EXISTS (SELECT 1 FROM multiplan_recovery_isolated.canonical_contexts WHERE run_id='$RunId'::uuid AND code_version='$ExpectedCodeVersion') AS context_matches_candidate,
       EXISTS (SELECT 1 FROM multiplan_recovery_isolated.attempts WHERE run_id='$RunId'::uuid AND finished=false) AS attempt_unfinished,
       NOT EXISTS (SELECT 1 FROM multiplan_recovery_isolated.attempts WHERE lease_until>clock_timestamp()) AS no_active_lease,
       EXISTS (
         SELECT 1
         FROM (
           SELECT c.payload::jsonb AS snap
           FROM multiplan_recovery_isolated.checkpoints c
           JOIN multiplan_recovery_isolated.attempts a ON a.attempt_id=c.attempt_id
           WHERE a.run_id='$RunId'::uuid
           ORDER BY c.revision DESC
           LIMIT 1
         ) latest,
         jsonb_each(coalesce(latest.snap->'stages','{}'::jsonb)) st
         WHERE st.value->>'operation'='COMPLETED' AND st.value->>'validation'='INCOMPLETE'
       ) AS has_sealed_incomplete_stage
"@
}

function Assert-R5ResumableCandidateRun([string]$RunId,[string]$ExpectedCodeVersion) {
  foreach ($marker in @('active-window.json','active-window-verified.json')) {
    if (Test-Path -LiteralPath (Join-Path $script:R5ProfileHome $marker)) { throw 'R5_BASELINE_LOCAL_WINDOW_STATE_PRESENT' }
  }
  $query = Get-R5ResumableCandidateRunQuery -RunId $RunId -ExpectedCodeVersion $ExpectedCodeVersion
  $row = Invoke-R5AdmissionDatabaseRead -Query $query -AdmissionRunId $RunId -ResumeCodeVersion $ExpectedCodeVersion
  if ($row.has_sealed_incomplete_stage -isnot [bool] -or $row.has_sealed_incomplete_stage) {
    throw 'R5_ADMISSION_RESUME_SEALED_INCOMPLETE'
  }
  if ($row.context_matches_candidate -isnot [bool] -or !$row.context_matches_candidate) {
    throw 'R5_ADMISSION_RESUME_VERSION_MISMATCH'
  }
  if ($row.run_generating -isnot [bool] -or !$row.run_generating -or $row.attempt_unfinished -isnot [bool] -or !$row.attempt_unfinished) {
    throw 'R5_ADMISSION_RESUME_RUN_NOT_RESUMABLE'
  }
  if ($row.no_active_lease -isnot [bool] -or !$row.no_active_lease) {
    throw 'R5_ADMISSION_RUN_OR_LEASE_CONFLICT'
  }
}

function Assert-R5ClosedAdmission([hashtable]$Remote) {
  $closedDigest = Get-R5Sha256Hex '0'
  foreach ($name in $script:R5ActivationGates) {
    if (-not $Remote.ContainsKey($name) -or [string]$Remote[$name] -cne $closedDigest) { throw 'R5_BASELINE_GATE_NOT_VERIFIABLY_CLOSED' }
  }
  foreach ($name in $script:R5InvalidTemporaryNames) {
    if ($Remote.ContainsKey($name)) { throw 'R5_BASELINE_TEMPORARY_ADMISSION_PRESENT' }
  }
}

function Assert-R5RemoteVersionPair([hashtable]$Remote,[string]$Versions,[string]$CodeVersion) {
  if ([string]$Remote[$script:R5VersionsName] -cne (Get-R5Sha256Hex $Versions) -or
      [string]$Remote[$script:R5CanonicalName] -cne (Get-R5Sha256Hex $CodeVersion)) {
    throw 'R5_BASELINE_REMOTE_VERSION_PAIR_MISMATCH'
  }
}

function Assert-R5SameSecretInventory([hashtable]$Before,[hashtable]$After,[string]$Except='') {
  if ($Before.Count -ne $After.Count) { throw 'R5_BASELINE_REMOTE_INVENTORY_CHANGED' }
  foreach ($name in $Before.Keys) {
    if (-not $After.ContainsKey($name) -or ($name -cne $Except -and $Before[$name] -cne $After[$name])) {
      throw 'R5_BASELINE_REMOTE_INVENTORY_CHANGED'
    }
  }
}

function Get-R5LiveCanonicalVersion {
  $listeners = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 62047 -ErrorAction Stop)
  if ($listeners.Count -ne 1) { throw 'R5_BASELINE_LAB_LISTENER_UNVERIFIED' }
  $listenerPid = $listeners[0].OwningProcess
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$listenerPid" -ErrorAction Stop
  if ($process.Name -ine 'node.exe' -or -not $process.ExecutablePath -or
      $process.CommandLine -notmatch '(?i)server-consolidation-r1\.mjs') { throw 'R5_BASELINE_SERVER_PROCESS_UNVERIFIED' }
  $health = Invoke-RestMethod -UseBasicParsing -Uri 'http://127.0.0.1:62047/health' -TimeoutSec 5 -MaximumRedirection 0
  $page = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:62047/' -TimeoutSec 5 -MaximumRedirection 0
  if ($health.canonicalGeneration -ne $true -or -not $page.Content.Contains($script:R5ProjectRef) -or
      $page.Content.Contains($script:R5ProductionRef)) { throw 'R5_BASELINE_LAB_RUNTIME_NOT_READY' }
  $expr = "import {localReviewCodeVersion} from './shadow/pipeline-v1/local-review-checkpoint.mjs'; console.log(JSON.stringify({node:process.version,code:localReviewCodeVersion()}));"
  Push-Location -LiteralPath (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
  try {
    $output = & $process.ExecutablePath '--input-type=module' '-e' $expr 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'R5_BASELINE_SERVER_NODE_PROBE_FAILED' }
    $result = ($output -join "`n") | ConvertFrom-Json -ErrorAction Stop
  } finally { Pop-Location }
  $after = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 62047 -ErrorAction Stop)
  if ($after.Count -ne 1 -or $after[0].OwningProcess -ne $listenerPid -or $result.node -cne 'v24.19.0' -or
      $result.code -cne $script:R5ApprovedCanonicalVersion) { throw 'R5_BASELINE_SERVER_VERSION_MISMATCH' }
  return [string]$result.code
}

function Invoke-R5CanonicalBaselineEstablishment {
  param([Collections.IDictionary]$CredentialRouting)
  $codeVersion = Get-R5LiveCanonicalVersion
  $profile = Get-R5VerifiedVersionsRestoreCandidate
  if (Test-Path -LiteralPath $script:R5JournalPath) { throw 'R5_BASELINE_ADMISSION_RESTORE_PENDING' }
  foreach ($name in @('active-window.json','active-window-verified.json')) {
    if (Test-Path -LiteralPath (Join-Path $script:R5ProfileHome $name)) { throw 'R5_BASELINE_LOCAL_WINDOW_STATE_PRESENT' }
  }
  [void](Test-R5NoActiveLocalWindowProcess)
  $archive = Join-Path $script:R5ProfileHome 'management-window-baseline-historical.dpapi'
  $current = Get-R5RemoteSecrets
  Assert-R5ClosedAdmission -Remote $current
  if ([string]$current[$script:R5VersionsName] -cne (Get-R5Sha256Hex $profile.Value)) { throw 'R5_BASELINE_REMOTE_VERSIONS_DRIFT' }
  $newDigest = Get-R5Sha256Hex $codeVersion
  if (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf) {
    if (Test-Path -LiteralPath $archive) { throw 'R5_BASELINE_ARCHIVE_ALREADY_EXISTS' }
    $legacy = Read-R5BaselineRecord
    $old = $legacy.entries | Where-Object { $_.name -ceq $script:R5CanonicalName }
    if (-not $old.present -or [string]$old.value -cnotmatch '^[a-f0-9]{64}$') { throw 'R5_BASELINE_HISTORICAL_FINGERPRINT_UNVERIFIED' }
    if ([string]$current[$script:R5CanonicalName] -cnotin @($newDigest,(Get-R5Sha256Hex ([string]$old.value)))) {
      throw 'R5_BASELINE_OLD_REMOTE_STATE_DRIFT'
    }
  } elseif (-not (Test-Path -LiteralPath $archive -PathType Leaf) -or [string]$current[$script:R5CanonicalName] -cne $newDigest) {
    throw 'R5_BASELINE_HISTORICAL_RECORD_UNVERIFIED'
  }

  $snapshot = Save-R5ReconciliationFingerprintSnapshot -Remote $current
  Assert-R5CanonicalDependenciesAbsent
  $before = Get-R5RemoteSecrets
  Assert-R5SameSecretInventory -Before $current -After $before
  Assert-R5ClosedAdmission -Remote $before
  if ([string]$before[$script:R5CanonicalName] -cne $newDigest) {
    $body = ConvertTo-Json -InputObject @(@{name=$script:R5CanonicalName;value=$codeVersion}) -Compress
    $response = Invoke-R5ManagementApi -Method POST -Path '/v1/projects/uttzuegoegquowakyfoh/secrets' -Body $body
    if ($response.Status -notin @(200,201)) { throw 'R5_BASELINE_WRITE_UNCONFIRMED' }
  }
  $after = Get-R5RemoteSecrets
  Assert-R5SameSecretInventory -Before $before -After $after -Except $script:R5CanonicalName
  Assert-R5ClosedAdmission -Remote $after
  Assert-R5RemoteVersionPair -Remote $after -Versions $profile.Value -CodeVersion $codeVersion
  if ($CredentialRouting -and -not (Get-R5CredentialRouting)) {
    New-R5PrivateEncryptedFile -Path $script:R5CredentialRoutingPath -PlainText (ConvertTo-Json -InputObject $CredentialRouting -Compress)
    $bound = Get-R5CredentialRouting
    if (-not $bound -or $bound.admin_file -cne $CredentialRouting.admin_file -or $bound.write_file -cne $CredentialRouting.write_file) {
      throw 'R5_MGMT_CREDENTIAL_ROUTING_VERIFICATION_FAILED'
    }
  }
  if (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf) { [IO.File]::Move($script:R5BackupPath,$archive) }
  Write-Host ('R5_CANONICAL_BASELINE=PASS;REMOTE_DIGEST_VERIFIED;FIVE_GATES_CLOSED;HISTORY_RETAINED;EVIDENCE=' + $snapshot)
}

function Invoke-R5ReconciliationPreparation {
  param([string]$ProfileHome=$script:R5ProfileHome)
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  $remote=Get-R5RemoteSecrets
  try {
    [void](Assert-R5ReconciliationSafePreconditions -Remote $remote -ProfileHome $ProfileHome)
    $snapshotName=Save-R5ReconciliationFingerprintSnapshot -Remote $remote -ProfileHome $ProfileHome
    $initWindow=Get-R5TimeWindowPairState -Remote $remote -StartName 'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT' -EndName 'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT'
    $checkpointWindow=Get-R5TimeWindowPairState -Remote $remote -StartName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT' -EndName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'
    Write-Host ('R5_RECONCILIATION_PREPARED=PASS;PROJECT='+$script:R5ProjectRef)
    Write-Host 'R5_RECONCILIATION_PROFILE=LAB_MATCH;VERSIONS_SOURCE=EXACT_LOCAL_PROFILE_AND_BASELINE_MATCH'
    Write-Host 'R5_RECONCILIATION_GATES=ALL_CLOSED;ACK_LOSS=CLOSED'
    Write-Host ('R5_RECONCILIATION_WINDOWS=INITIALIZER_'+$initWindow+';CHECKPOINT_'+$checkpointWindow+';EFFECTIVE_ADMISSION=CLOSED_BY_GATES')
    Write-Host 'R5_RECONCILIATION_LOCAL_PROCESSES=NO_ACTIVE_R5_WINDOW_OR_TEST_DETECTED'
    Write-Host 'R5_RECONCILIATION_SNAPSHOT=DPAPI_ENCRYPTED;FINGERPRINTS_ONLY;NON_RESTORABLE'
    Write-Host ('R5_RECONCILIATION_SNAPSHOT_FILE='+$snapshotName)
    Write-Host 'R5_RECONCILIATION_PROPOSED=RESTORE_VERSIONS_JSON;DELETE_SIX_INVALID_TEMPORARY_NAMES;KEEP_GATES_CLOSED;KEEP_CODE_VERSION_UNCHANGED'
    Write-Host 'R5_RECONCILIATION_REMOTE_WRITES=NONE;EXPLICIT_APPROVAL_REQUIRED_FOR_APPLY'
  } finally { $remote=$null }
}

function Invoke-R5ReconciliationApply {
  param([Parameter(Mandatory=$true)][bool]$Approved,[string]$ProfileHome=$script:R5ProfileHome)
  if (-not $Approved) { throw 'R5_RECONCILIATION_EXPLICIT_APPROVAL_REQUIRED' }
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  $remote=Get-R5RemoteSecrets
  try {
    [void](Assert-R5ReconciliationSafePreconditions -Remote $remote -ProfileHome $ProfileHome)
    $profile=Get-R5VerifiedVersionsRestoreCandidate -ProfileHome $ProfileHome
    $before=Get-R5TemporaryStateSnapshot -Remote $remote
    try {
      $snapshotName=Save-R5ReconciliationFingerprintSnapshot -Remote $remote -ProfileHome $ProfileHome
      # The encrypted, non-restorable evidence file is durable and verified
      # before either the exact restore or the six-name deletion is attempted.
      $body=ConvertTo-Json -InputObject @(@{name='MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON';value=[string]$profile.Value}) -Depth 4 -Compress
      try {
        $r=Invoke-R5ManagementApi -Method POST -Path ('/v1/projects/'+$script:R5ProjectRef+'/secrets') -Body $body
        if ($r.Status -notin @(200,201)) { throw 'R5_RECONCILIATION_VERSIONS_RESTORE_FAILED' }
      } finally { $body=$null }
      $deleteBody=ConvertTo-Json -InputObject ([string[]]$script:R5InvalidTemporaryNames) -Compress
      try {
        $r=Invoke-R5ManagementApi -Method DELETE -Path ('/v1/projects/'+$script:R5ProjectRef+'/secrets') -Body $deleteBody
        if ($r.Status -ne 200) { throw 'R5_RECONCILIATION_TEMPORARY_DELETE_FAILED' }
      } finally { $deleteBody=$null }
      $after=Get-R5RemoteSecrets
      try {
        if (-not $after.ContainsKey('MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON') -or
            -not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$after['MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON']) -ExpectedValue $profile.Value)) { throw 'R5_RECONCILIATION_VERSIONS_VERIFY_FAILED' }
        foreach($name in $script:R5InvalidTemporaryNames) { if ($after.ContainsKey($name)) { throw ('R5_RECONCILIATION_TEMPORARY_STILL_PRESENT:'+$name) } }
        foreach($gate in $script:R5ActivationGates) {
          if (-not $after.ContainsKey($gate) -or -not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$after[$gate]) -ExpectedValue '0')) { throw ('R5_RECONCILIATION_GATE_VERIFY_FAILED:'+$gate) }
        }
        $afterSnapshot=Get-R5TemporaryStateSnapshot -Remote $after
        $beforeMap=@{}; foreach($entry in @($before.entries)){$beforeMap[[string]$entry.name]=$entry}
        $afterMap=@{}; foreach($entry in @($afterSnapshot.entries)){$afterMap[[string]$entry.name]=$entry}
        foreach($name in @($beforeMap.Keys + $afterMap.Keys | Select-Object -Unique)) {
          if ($name -ceq 'MULTIPLAN_STAGE7_CANONICAL_VERSIONS_JSON') {
            if (-not $after.ContainsKey($name) -or -not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$after[$name]) -ExpectedValue $profile.Value)) { throw 'R5_RECONCILIATION_VERSIONS_VERIFY_FAILED' }
            continue
          }
          if ($name -in $script:R5InvalidTemporaryNames) {
            if ($after.ContainsKey($name)) { throw ('R5_RECONCILIATION_TEMPORARY_STILL_PRESENT:'+$name) }
            continue
          }
          $old=$beforeMap[$name]; $new=$afterMap[$name]
          if ($null -eq $old -or $null -eq $new -or [bool]$old.present -ne [bool]$new.present -or
              [string]$old.management_api_value_sha256 -cne [string]$new.management_api_value_sha256) {
            throw ('R5_RECONCILIATION_UNAUTHORIZED_VARIABLE_CHANGED:'+$name)
          }
        }
        Write-Host 'R5_RECONCILIATION_APPLY=PASS;VERSIONS_JSON=RESTORED_EXACTLY;SIX_TEMPORARY_NAMES=ABSENT;FIVE_GATES=CLOSED;OTHER_VARIABLES=UNCHANGED'
        Write-Host 'R5_RECONCILIATION_SNAPSHOT=RETAINED;DPAPI_ENCRYPTED;FINGERPRINTS_ONLY;NON_RESTORABLE'
        Write-Host ('R5_RECONCILIATION_SNAPSHOT_FILE='+$snapshotName)
        Write-Host 'R5_RECONCILIATION_WINDOW=NOT_OPENED;GENERATION=NOT_RUN'
      } finally { $after=$null; $afterSnapshot=$null; $beforeMap=$null; $afterMap=$null }
    } finally { $profile=$null; $before=$null }
  } finally { $remote=$null }
}

function Find-R5BaselineCandidateSources {
  param([object]$Baseline,[hashtable]$Remote,[string[]]$RootPaths)
  $targets=@(
    [pscustomobject]@{Name='MULTIPLAN_PLAN_RUN_TEST_USER_ID';Pattern='(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b'},
    [pscustomobject]@{Name='MULTIPLAN_PLAN_RUN_TEST_RUN_ID';Pattern='(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b'},
    [pscustomobject]@{Name='MULTIPLAN_PLAN_RUN_TEST_STARTS_AT';Pattern='\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})\b'},
    [pscustomobject]@{Name='MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT';Pattern='\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})\b'},
    [pscustomobject]@{Name='MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT';Pattern='\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})\b'},
    [pscustomobject]@{Name='MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT';Pattern='\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})\b'},
    [pscustomobject]@{Name='MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION';Pattern='(?i)\b[a-f0-9]{64}\b'}
  )
  $candidateResults=[Collections.Generic.List[object]]::new()
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach($root in $RootPaths) {
    if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
    $files=Get-ChildItem -LiteralPath $root -File -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Length -le 4194304 -and $_.Extension -in @('.md','.json','.jsonl','.log','.txt','.ps1','.mjs','.ts','.sql') }
    foreach($file in $files) {
      try { $content=[IO.File]::ReadAllText($file.FullName) } catch { continue }
      foreach($target in $targets) {
        $baselineEntry=@($Baseline.entries | Where-Object { [string]$_.name -ceq $target.Name }) | Select-Object -First 1
        if (-not $baselineEntry -or -not $baselineEntry.present) { continue }
        foreach($candidateMatch in [regex]::Matches($content,$target.Pattern)) {
          $candidate=[string]$candidateMatch.Value
          if ($candidate -match 'T\d{2}:\d{2}:\d{2}') {
            $parsedTimestamp=[DateTimeOffset]::MinValue
            if (-not [DateTimeOffset]::TryParse($candidate,[ref]$parsedTimestamp)) { continue }
          }
          $baseMatch=Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$baselineEntry.value) -ExpectedValue $candidate
          $currentMatch=$Remote.ContainsKey($target.Name) -and (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$Remote[$target.Name]) -ExpectedValue $candidate)
          if (-not $baseMatch -and -not $currentMatch) { continue }
          $rootFull=[IO.Path]::GetFullPath($root).TrimEnd([char[]]@('\','/'))
          $fileFull=[IO.Path]::GetFullPath($file.FullName)
          $relative=$fileFull.Substring($rootFull.Length).TrimStart([char[]]@('\','/'))
          $relation=if($baseMatch -and $currentMatch){'BASELINE_AND_CURRENT'}elseif($baseMatch){'BASELINE'}else{'CURRENT'}
          $key=$target.Name+'|'+$relative+'|'+$relation
          if ($seen.Add($key)) { $candidateResults.Add([pscustomobject]@{Variable=$target.Name;Source=$relative;Matches=$relation}) }
        }
      }
      $content=$null
    }
  }
  return @($candidateResults.ToArray())
}

function Get-R5KnownGateLiteralClass([string]$Value) {
  if ($Value -ceq '0') { return 'ZERO' }
  if ($Value -ceq '1') { return 'ONE' }
  if ($Value -notmatch '^[0-9a-fA-F]{64}$') { return 'OTHER_OR_UNKNOWN' }
  $zeroDigest=Get-R5Sha256Hex -Value '0'
  $oneDigest=Get-R5Sha256Hex -Value '1'
  if ($Value.ToLowerInvariant() -ceq $zeroDigest) { return 'ZERO' }
  if ($Value.ToLowerInvariant() -ceq $oneDigest) { return 'ONE' }
  return 'OTHER_OR_UNKNOWN'
}

function Get-R5RemoteCurrentStateSummary {
  if ($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh' -or $script:R5ProjectRef -ceq $script:R5ProductionRef) { throw 'R5_MGMT_TARGET_PIN_FAILED' }
  $remote=Get-R5RemoteSecrets
  try {
    $gateStates=@(
      'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED',
      'MULTIPLAN_R5_LAB_INITIALIZER_RELEASE',
      'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED',
      'MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED',
      'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED'
    ) | ForEach-Object { $_ + ':' + (Get-R5StateLabel -Secrets $remote -Name $_) }
    return [pscustomobject]@{
      Project=$script:R5ProjectRef
      Baseline=(Get-R5ReadOnlyBaselineInspection -Remote $remote).State
      InitializerWindow=(Get-R5TimeWindowPairState -Remote $remote -StartName 'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT' -EndName 'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT')
      CheckpointWindow=(Get-R5TimeWindowPairState -Remote $remote -StartName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT' -EndName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT')
      Gates=(@($gateStates) -join ',')
      Values='NOT_DISPLAYED'
    }
  } finally { $remote=$null }
}

function Test-R5SecretBaselineSafe([hashtable]$Secrets) {
  foreach ($name in $script:R5ActivationGates) {
    # In deployed code, a gate is open only for the exact value "1". Capture
    # every other present spelling verbatim so restoration remains lossless.
    if ($Secrets.ContainsKey($name) -and [string]$Secrets[$name] -ceq '1') { throw 'R5_MGMT_BASELINE_GATE_ALREADY_OPEN' }
  }
  $initializerWindow=Get-R5TimeWindowPairState -Remote $Secrets -StartName 'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT' -EndName 'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT'
  $checkpointWindow=Get-R5TimeWindowPairState -Remote $Secrets -StartName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT' -EndName 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'
  if ($initializerWindow -in @('ACTIVE','SCHEDULED') -or $checkpointWindow -in @('ACTIVE','SCHEDULED')) {
    throw 'R5_MGMT_EXISTING_WINDOW_ACTIVE_OR_SCHEDULED'
  }
}

function New-R5PrivateEncryptedFile {
  param([Parameter(Mandatory=$true)][string]$Path,[Parameter(Mandatory=$true)][string]$PlainText)
  if (Test-Path -LiteralPath $Path) { throw 'R5_MGMT_BASELINE_BACKUP_ALREADY_EXISTS' }
  $directory = Split-Path -Parent $Path
  if (-not (Test-Path -LiteralPath $directory -PathType Container)) { throw 'R5_MGMT_PROFILE_DIRECTORY_MISSING' }
  $sid = Get-R5CurrentSid
  $acl = New-Object Security.AccessControl.FileSecurity
  $acl.SetOwner([Security.Principal.SecurityIdentifier]::new($sid))
  $acl.SetAccessRuleProtection($true,$false)
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new($sid),'FullControl','Allow')))
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]::new('S-1-5-18'),'FullControl','Allow')))
  $secure = Microsoft.PowerShell.Security\ConvertTo-SecureString -String $PlainText -AsPlainText -Force
  try {
    $cipher = Microsoft.PowerShell.Security\ConvertFrom-SecureString -SecureString $secure -ErrorAction Stop
    $stream = [IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $stream.Dispose()
    try {
      Microsoft.PowerShell.Security\Set-Acl -LiteralPath $Path -AclObject $acl -ErrorAction Stop
      $check = Microsoft.PowerShell.Security\Get-Acl -LiteralPath $Path -ErrorAction Stop
      if (-not $check.AreAccessRulesProtected -or $check.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $sid) { throw 'R5_MGMT_BACKUP_ACL_REJECTED' }
      foreach ($rule in $check.Access) {
        $ruleSid = $rule.IdentityReference
        if ($ruleSid -isnot [Security.Principal.SecurityIdentifier]) { $ruleSid = $ruleSid.Translate([Security.Principal.SecurityIdentifier]) }
        if ($ruleSid.Value -notin @($sid,'S-1-5-18')) { throw 'R5_MGMT_BACKUP_ACL_REJECTED' }
      }
      [IO.File]::WriteAllText($Path,$cipher,[Text.UTF8Encoding]::new($false))
    } catch { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; throw }
    finally { $cipher = $null }
  } finally { $secure.Dispose() }
}

function Read-R5PrivateEncryptedFile {
  param([Parameter(Mandatory=$true)][string]$Path)
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'R5_MGMT_BACKUP_MISSING' }
  $acl = Microsoft.PowerShell.Security\Get-Acl -LiteralPath $Path -ErrorAction Stop
  $sid = Get-R5CurrentSid
  if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $sid) { throw 'R5_MGMT_BACKUP_ACL_REJECTED' }
  foreach ($rule in $acl.Access) {
    $ruleSid = $rule.IdentityReference
    if ($ruleSid -isnot [Security.Principal.SecurityIdentifier]) { $ruleSid = $ruleSid.Translate([Security.Principal.SecurityIdentifier]) }
    if ($ruleSid.Value -notin @($sid,'S-1-5-18')) { throw 'R5_MGMT_BACKUP_ACL_REJECTED' }
  }
  $cipher = [IO.File]::ReadAllText($Path)
  $secure = Microsoft.PowerShell.Security\ConvertTo-SecureString -String $cipher -ErrorAction Stop
  $pointer = [IntPtr]::Zero
  try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $secure.Dispose(); $cipher = $null
  }
}

function Save-R5RemoteBaseline([hashtable]$Secrets) {
  Test-R5SecretBaselineSafe $Secrets
  Assert-R5RemoteValuesRestorable -Remote $Secrets
  $entries = @()
  foreach ($name in $script:R5AllowNames) {
    if ($Secrets.ContainsKey($name)) { $entries += [pscustomobject]@{name=$name;present=$true;value=[string]$Secrets[$name]} }
    else { $entries += [pscustomobject]@{name=$name;present=$false;value=$null} }
  }
  $record = [ordered]@{schema='MULTIPLAN_R5_REMOTE_BASELINE_V1';project_ref=$script:R5ProjectRef;captured_at=[DateTime]::UtcNow.ToString('o');entries=$entries}
  $json = ConvertTo-Json -InputObject $record -Depth 8 -Compress
  try { New-R5PrivateEncryptedFile -Path $script:R5BackupPath -PlainText $json; $script:R5BackupCreated=$true }
  finally { $json=$null; $entries=$null; $record=$null }
}

function ConvertFrom-R5EnvFile([string]$Path) {
  if ($Path -notmatch '^--env-file=(.+)$') { throw 'R5_MGMT_ENV_FILE_ARGUMENT_INVALID' }
  $filePath=$Matches[1]
  if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) { throw 'R5_MGMT_ENV_FILE_MISSING' }
  $values=[ordered]@{}
  foreach ($line in [IO.File]::ReadAllLines($filePath)) {
    $ix=$line.IndexOf('=')
    if ($ix -lt 1) { throw 'R5_MGMT_ENV_FILE_INVALID' }
    $name=$line.Substring(0,$ix); $value=$line.Substring($ix+1)
    if ($name -notin $script:R5AllowNames -or $values.Contains($name)) { throw 'R5_MGMT_NAME_NOT_ALLOWED' }
    $values[$name]=$value
  }
  if ($values.Count -eq 0) { throw 'R5_MGMT_EMPTY_SECRET_UPDATE' }
  return ,$values
}

function Assert-R5AdapterTarget([string[]]$Arguments) {
  if ($Arguments -notcontains '--project-ref=uttzuegoegquowakyfoh' -or $Arguments -contains '--project-ref=dvcrwzxznuqongutnifn' -or $Arguments -contains '--remote=dvcrwzxznuqongutnifn') { throw 'R5_MGMT_TARGET_PIN_FAILED' }
}

function Read-R5AdmissionJournal {
  $record = ConvertFrom-Json -InputObject (Read-R5PrivateEncryptedFile -Path $script:R5JournalPath) -ErrorAction Stop
  if ($record.schema -cne 'MULTIPLAN_R5_ADMISSION_JOURNAL_V1' -or $record.project_ref -cne $script:R5ProjectRef -or
      [string]$record.versions_digest -cnotmatch '^[a-f0-9]{64}$' -or [string]$record.code_digest -cnotmatch '^[a-f0-9]{64}$') {
    throw 'R5_ADMISSION_JOURNAL_INVALID'
  }
  foreach ($name in $script:R5InvalidTemporaryNames) {
    if ([string]$record.temporary.$name -cnotmatch '^[a-f0-9]{64}$') { throw 'R5_ADMISSION_JOURNAL_INVALID' }
  }
  if ($record.code_transition) {
    $transition=$record.code_transition
    if ([string]$transition.original -cnotmatch '^[a-f0-9]{64}$' -or
        [string]$transition.candidate -cnotmatch '^[a-f0-9]{64}$' -or
        $transition.original -ceq $transition.candidate -or
        (Get-R5Sha256Hex $transition.original) -cne $record.code_digest) {
      throw 'R5_ADMISSION_JOURNAL_INVALID'
    }
  }
  return $record
}

function Assert-R5ManagedAdmissionState([hashtable]$Remote,[object]$Record,[switch]$RequireAllTemporary) {
  $codeDigests=@($Record.code_digest)
  if ($Record.code_transition) { $codeDigests+=@(Get-R5Sha256Hex $Record.code_transition.candidate) }
  if ([string]$Remote[$script:R5VersionsName] -cne $Record.versions_digest -or [string]$Remote[$script:R5CanonicalName] -cnotin $codeDigests) {
    throw 'R5_ADMISSION_PINNED_VERSIONS_DRIFT'
  }
  $closed = Get-R5Sha256Hex '0'
  $open = Get-R5Sha256Hex '1'
  $hasOpenGate = $false
  foreach ($name in $script:R5ActivationGates) {
    if ([string]$Remote[$name] -cnotin @($closed,$open)) { throw 'R5_ADMISSION_GATE_STATE_UNVERIFIED' }
    if ([string]$Remote[$name] -ceq $open) { $hasOpenGate = $true }
  }
  foreach ($name in $script:R5InvalidTemporaryNames) {
    if ($Remote.ContainsKey($name)) {
      if ([string]$Remote[$name] -cne [string]$Record.temporary.$name) { throw 'R5_ADMISSION_FOREIGN_WINDOW' }
    } elseif ($RequireAllTemporary -or $hasOpenGate) { throw 'R5_ADMISSION_WINDOW_OWNERSHIP_UNVERIFIED' }
  }
}

function Assert-R5TemporaryScope([hashtable]$Remote) {
  # Persistent mode skips the UUID/time restriction on Edge. Never combine
  # it with a temporary window. Do not block a compensating close.
  $name='MULTIPLAN_R5_PERSISTENT_LAB_MODE'
  if ($Remote.ContainsKey($name) -and -not (Test-R5RemoteValueMatchesExpected $Remote[$name] '0')) {
    throw 'R5_ADMISSION_PERSISTENT_SCOPE_CONFLICT'
  }
}

function Save-R5AdmissionJournal([hashtable]$Remote,[Collections.IDictionary]$Values,[string]$CandidateCode) {
  Assert-R5TemporaryScope $Remote
  Assert-R5ClosedAdmission -Remote $Remote
  $temporary = [ordered]@{}
  foreach ($name in $script:R5InvalidTemporaryNames) {
    if (-not $Values.Contains($name) -or -not [string]$Values[$name]) { throw 'R5_ADMISSION_INITIAL_CONFIGURATION_INCOMPLETE' }
    $temporary[$name] = Get-R5Sha256Hex ([string]$Values[$name])
  }
  $record = [ordered]@{
    schema='MULTIPLAN_R5_ADMISSION_JOURNAL_V1'; project_ref=$script:R5ProjectRef
    versions_digest=$Remote[$script:R5VersionsName]; code_digest=$Remote[$script:R5CanonicalName]
    temporary=$temporary
  }
  if ($CandidateCode) {
    Assert-R5RemoteVersionPair -Remote $Remote -Versions $script:versionsJson -CodeVersion $script:R5ApprovedCanonicalVersion
    if ($CandidateCode -cnotmatch '^[a-f0-9]{64}$' -or $CandidateCode -ceq $script:R5ApprovedCanonicalVersion) {
      throw 'R5_ADMISSION_CANDIDATE_CODE_INVALID'
    }
    $record.code_transition=[ordered]@{original=$script:R5ApprovedCanonicalVersion;candidate=$CandidateCode}
  }
  New-R5PrivateEncryptedFile -Path $script:R5JournalPath -PlainText (ConvertTo-Json -InputObject $record -Depth 6 -Compress)
  $null = Read-R5AdmissionJournal
}

function Get-R5AdmissionSecretsForClose {
  for ($attempt=1; $attempt -le 3; $attempt++) {
    try { return (Get-R5RemoteSecrets) }
    catch {
      if ($attempt -eq 3 -or $_.Exception.Message -cnotmatch '^R5_MGMT_(DNS_FAILURE|CONNECTION_FAILURE|CONNECTION_CLOSED|REQUEST_TIMEOUT|RESPONSE_TRANSPORT_FAILURE|REQUEST_TRANSPORT_FAILURE)$') { throw }
      Write-Host ('R5_ADMISSION_CLOSE_READ_RETRY='+$attempt)
      Start-Sleep -Seconds $attempt
    }
  }
}

function Restore-R5ManagedAdmission {
  if (-not (Test-Path -LiteralPath $script:R5JournalPath -PathType Leaf)) {
    # The harness sets its attempted marker before calling the adapter. A
    # failed preflight without a journal did not send a remote mutation.
    $script:cleanupOk = $false
    return
  }
  $record = Read-R5AdmissionJournal
  $remote = Get-R5AdmissionSecretsForClose
  Assert-R5ManagedAdmissionState -Remote $remote -Record $record
  $path = '/v1/projects/' + $script:R5ProjectRef + '/secrets'
  $zero = Get-R5Sha256Hex '0'
  $gates = @(foreach ($name in $script:R5ActivationGates) {
    if ([string]$remote[$name] -cne $zero) { @{name=$name; value='0'} }
  })
  if ($gates.Count) {
    $response = Invoke-R5ManagementApi -Method POST -Path $path -Body (ConvertTo-Json -InputObject $gates -Compress)
    if ($response.Status -notin @(200,201)) { throw 'R5_ADMISSION_SAFE_CLOSE_FAILED' }
    $remote = Get-R5AdmissionSecretsForClose
    Assert-R5ManagedAdmissionState -Remote $remote -Record $record
  }
  foreach ($name in $script:R5ActivationGates) {
    if ([string]$remote[$name] -cne $zero) { throw 'R5_ADMISSION_SAFE_CLOSE_UNCONFIRMED' }
  }
  if ($record.code_transition -and [string]$remote[$script:R5CanonicalName] -cne $record.code_digest) {
    $payload=@(@{name=$script:R5CanonicalName;value=$record.code_transition.original})
    $response=Invoke-R5ManagementApi -Method POST -Path $path -Body (ConvertTo-Json -InputObject $payload -Compress)
    if ($response.Status -notin @(200,201)) { throw 'R5_ADMISSION_CODE_RESTORE_FAILED' }
    $remote=Get-R5AdmissionSecretsForClose
    Assert-R5ManagedAdmissionState -Remote $remote -Record $record
    foreach ($name in $script:R5ActivationGates) {
      if ([string]$remote[$name] -cne $zero) { throw 'R5_ADMISSION_SAFE_CLOSE_UNCONFIRMED' }
    }
    if ([string]$remote[$script:R5CanonicalName] -cne $record.code_digest) { throw 'R5_ADMISSION_CODE_RESTORE_UNCONFIRMED' }
  }
  $remove = @($script:R5InvalidTemporaryNames | Where-Object { $remote.ContainsKey($_) })
  if ($remove.Count) {
    $response = Invoke-R5ManagementApi -Method DELETE -Path $path -Body (ConvertTo-Json -InputObject $remove -Compress)
    if ($response.Status -ne 200) { throw 'R5_ADMISSION_CLEANUP_FAILED' }
    $remote = Get-R5AdmissionSecretsForClose
  }
  Assert-R5ManagedAdmissionState -Remote $remote -Record $record
  Assert-R5ClosedAdmission -Remote $remote
  if ([string]$remote[$script:R5CanonicalName] -cne $record.code_digest) { throw 'R5_ADMISSION_CODE_RESTORE_UNCONFIRMED' }
  foreach ($name in @('active-window.json','active-window-verified.json')) {
    $marker = Join-Path $script:R5ProfileHome $name
    if (Test-Path -LiteralPath $marker -PathType Leaf) {
      $local = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($marker)) -ErrorAction Stop
      if ((Get-R5Sha256Hex ([string]$local.initialization_id)) -cne $record.temporary.MULTIPLAN_PLAN_RUN_TEST_RUN_ID) {
        throw 'R5_ADMISSION_FOREIGN_LOCAL_WINDOW_MARKER'
      }
      Remove-Item -LiteralPath $marker -ErrorAction Stop
    }
  }
  $archive = Join-Path $script:R5ProfileHome ('management-admission-closed-' + [guid]::NewGuid().ToString('N') + '.dpapi')
  [IO.File]::Move($script:R5JournalPath,$archive)
  $script:R5RestoreSucceeded = $true
  $script:cleanupOk = $true
}

function Invoke-R5ManagementAdapter([string[]]$Arguments) {
  if ($Arguments.Count -lt 3 -or $Arguments[0] -cne 'secrets') { throw 'R5_MGMT_ADAPTER_COMMAND_NOT_ALLOWED' }
  Assert-R5AdapterTarget $Arguments
  $verb=$Arguments[1]
  $path='/v1/projects/' + $script:R5ProjectRef + '/secrets'
  if ($verb -ceq 'list') {
    $secrets=Get-R5RemoteSecrets
    try {
      if ($script:R5WindowMode -and -not $script:R5ManagedAdmission -and -not (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) { Save-R5RemoteBaseline $secrets }
      $names=@($secrets.Keys | Sort-Object | ForEach-Object { [pscustomobject]@{name=$_} })
      return [pscustomobject]@{ExitCode=0;Output=@((ConvertTo-Json -InputObject $names -Depth 4 -Compress))}
    } finally { $secrets=$null; $names=$null }
  }
  if ($verb -ceq 'set') {
    $envArg=@($Arguments | Where-Object { $_ -like '--env-file=*' }) | Select-Object -First 1
    if (-not $envArg) { throw 'R5_MGMT_ENV_FILE_ARGUMENT_INVALID' }
    $values=ConvertFrom-R5EnvFile ([string]$envArg)
    $transitionStaged=$false
    if ($script:R5ManagedAdmission) {
      if (-not $script:R5WindowMode -or $values.Contains($script:R5CanonicalName) -or $values.Contains($script:R5VersionsName)) {
        throw 'R5_ADMISSION_WRITE_OUTSIDE_TEMPORARY_SCOPE'
      }
      $remote = Get-R5RemoteSecrets
      if (Test-Path -LiteralPath $script:R5JournalPath -PathType Leaf) {
        Assert-R5RemoteVersionPair -Remote $remote -Versions $script:versionsJson -CodeVersion $script:codeVersion
        Assert-R5ManagedAdmissionState -Remote $remote -Record (Read-R5AdmissionJournal) -RequireAllTemporary
        if (@($values.Keys | Where-Object { $_ -notin $script:R5ActivationGates }).Count) { throw 'R5_ADMISSION_WINDOW_ALREADY_STAGED' }
        if (@($values.Keys | Where-Object { [string]$values[$_] -cne '0' }).Count) { Assert-R5TemporaryScope $remote }
        if ($script:R5CandidateVersionAdmission) { Assert-LabRuntimePage }
      } else {
        if (@($script:R5ActivationGates | Where-Object { [string]$values[$_] -cne '0' }).Count) { throw 'R5_ADMISSION_INITIAL_GATES_NOT_CLOSED' }
        if ($script:R5CandidateVersionAdmission) {
          if (-not [string]::IsNullOrWhiteSpace($script:R5ResumeCandidateRunId)) {
            $expectedResumeId=$script:R5ResumeCandidateRunId.Trim().ToLowerInvariant()
            if ([string]$values['MULTIPLAN_PLAN_RUN_TEST_RUN_ID'] -cne $expectedResumeId) { throw 'R5_ADMISSION_RESUME_RUN_ID_MISMATCH' }
            Assert-R5ResumableCandidateRun -RunId $expectedResumeId -ExpectedCodeVersion $script:codeVersion
          } else {
            Assert-R5NewAdmissionRun -RunId ([string]$values['MULTIPLAN_PLAN_RUN_TEST_RUN_ID'])
          }
          $remote=Get-R5RemoteSecrets
          Save-R5AdmissionJournal -Remote $remote -Values $values -CandidateCode $script:codeVersion
          $values[$script:R5CanonicalName]=$script:codeVersion
          $transitionStaged=$true
        } else {
          Assert-R5RemoteVersionPair -Remote $remote -Versions $script:versionsJson -CodeVersion $script:codeVersion
          Save-R5AdmissionJournal -Remote $remote -Values $values
        }
      }
    } elseif (-not (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) { throw 'R5_MGMT_BACKUP_NOT_DURABLE' }
    $payloadList=[Collections.Generic.List[object]]::new()
    foreach($secretName in $values.Keys) { $payloadList.Add([ordered]@{name=[string]$secretName;value=[string]$values[$secretName]}) }
    $payload=@($payloadList.ToArray())
    $body=ConvertTo-Json -InputObject $payload -Depth 5 -Compress
    try {
      $response=Invoke-R5ManagementApi -Method POST -Path $path -Body $body
      if ($response.Status -notin @(200,201)) { throw 'R5_MGMT_SECRETS_WRITE_FAILED' }
      $script:R5MutationAccepted=$true
      if ($transitionStaged) {
        $staged=Get-R5RemoteSecrets
        Assert-R5RemoteVersionPair -Remote $staged -Versions $script:versionsJson -CodeVersion $script:codeVersion
        Assert-R5ManagedAdmissionState -Remote $staged -Record (Read-R5AdmissionJournal) -RequireAllTemporary
        if (@($script:R5ActivationGates | Where-Object { [string]$staged[$_] -cne (Get-R5Sha256Hex '0') }).Count) {
          throw 'R5_ADMISSION_INITIAL_GATES_NOT_CLOSED'
        }
      }
      return [pscustomobject]@{ExitCode=0;Output=@()}
    } finally { $body=$null; $payload=$null; $values=$null }
  }
  if ($verb -ceq 'unset') {
    if ($script:R5ManagedAdmission) { throw 'R5_ADMISSION_UNSET_REQUIRES_VERIFIED_CLOSE' }
    $names=@($Arguments | Where-Object { $_ -match '^[A-Za-z][A-Za-z0-9_]*$' -and $_ -notin @('secrets','unset') })
    if ($names.Count -eq 0 -or @($names | Where-Object { $_ -notin $script:R5AllowNames }).Count -gt 0) { throw 'R5_MGMT_NAME_NOT_ALLOWED' }
    $body=ConvertTo-Json -InputObject ([string[]]$names) -Compress
    try {
      $response=Invoke-R5ManagementApi -Method DELETE -Path $path -Body $body
      if ($response.Status -ne 200) { throw 'R5_MGMT_SECRETS_DELETE_FAILED' }
      $script:R5MutationAccepted=$true
      return [pscustomobject]@{ExitCode=0;Output=@()}
    } finally { $body=$null; $names=$null }
  }
  throw 'R5_MGMT_ADAPTER_COMMAND_NOT_ALLOWED'
}

function Test-R5BaselineMatchesRemote([object]$Baseline,[hashtable]$Remote) {
  foreach ($entry in @($Baseline.entries)) {
    $name=[string]$entry.name
    if ($entry.present -eq $true) {
      if (-not $Remote.ContainsKey($name) -or -not (Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$Remote[$name]) -ExpectedValue ([string]$entry.value))) { return $false }
    } elseif ($Remote.ContainsKey($name)) { return $false }
  }
  return $true
}

function Assert-R5NoDigestOnlyWriteSource {
  param([object]$Baseline)
  foreach ($entry in @($Baseline.entries)) {
    if ($entry.present -eq $true -and [string]$entry.value -match '^[0-9a-fA-F]{64}$') {
      throw 'R5_MGMT_BASELINE_HASH_ONLY_NOT_RESTORABLE'
    }
  }
}

function Assert-R5RemoteValuesRestorable([hashtable]$Remote) {
  foreach ($name in $script:R5AllowNames) {
    if ($Remote.ContainsKey($name) -and [string]$Remote[$name] -match '^[0-9a-fA-F]{64}$') {
      throw 'R5_MGMT_REMOTE_VALUES_HASH_ONLY_CANNOT_CREATE_RESTORABLE_BASELINE'
    }
  }
}

function Restore-R5RemoteBaseline {
  if (-not (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf)) { throw 'R5_MGMT_BACKUP_MISSING' }
  $plain=Read-R5PrivateEncryptedFile $script:R5BackupPath
  try { $baseline=ConvertFrom-Json -InputObject $plain -ErrorAction Stop }
  catch { throw 'R5_MGMT_BACKUP_INVALID' }
  finally { $plain=$null }
  Assert-R5BaselineRecord -Baseline $baseline
  Assert-R5NoDigestOnlyWriteSource -Baseline $baseline
  $remote=Get-R5RemoteSecrets
  Assert-R5RemoteRestorePreconditions -Remote $remote -Baseline $baseline
  if (Test-R5BaselineMatchesRemote -Baseline $baseline -Remote $remote) {
    $script:R5BackupCreated=$false; $script:R5RestoreSucceeded=$true
    $script:cleanupOk=$true
    return
  }
  # First close every activation gate, then restore only names in the original
  # encrypted allowlist snapshot. This is safe even when the prior response was
  # ambiguous; the time-bound admission also expires independently.
  $closePayloadList=[Collections.Generic.List[object]]::new()
  foreach($gateName in $script:R5ActivationGates) { $closePayloadList.Add([ordered]@{name=[string]$gateName;value='0'}) }
  $closePayload=@($closePayloadList.ToArray())
  $body=ConvertTo-Json -InputObject $closePayload -Depth 4 -Compress
  try { $r=Invoke-R5ManagementApi -Method POST -Path ('/v1/projects/'+$script:R5ProjectRef+'/secrets') -Body $body; if($r.Status -notin @(200,201)){throw 'R5_MGMT_SAFE_CLOSE_FAILED'} }
  finally { $body=$null; $closePayload=$null }

  $present=@($baseline.entries | Where-Object { $_.present -eq $true })
  if ($present.Count -gt 0) {
    $restorePayloadList=[Collections.Generic.List[object]]::new()
    foreach($entry in $present) { $restorePayloadList.Add([ordered]@{name=[string]$entry.name;value=[string]$entry.value}) }
    $restorePayload=@($restorePayloadList.ToArray())
    $body=ConvertTo-Json -InputObject $restorePayload -Depth 5 -Compress
    try { $r=Invoke-R5ManagementApi -Method POST -Path ('/v1/projects/'+$script:R5ProjectRef+'/secrets') -Body $body; if($r.Status -notin @(200,201)){throw 'R5_MGMT_BASELINE_RESTORE_FAILED'} }
    finally { $body=$null; $restorePayload=$null; $present=$null }
  }
  $absent=@($baseline.entries | Where-Object { $_.present -ne $true } | ForEach-Object { [string]$_.name })
  if ($absent.Count -gt 0) {
    $body=ConvertTo-Json -InputObject ([string[]]$absent) -Compress
    try { $r=Invoke-R5ManagementApi -Method DELETE -Path ('/v1/projects/'+$script:R5ProjectRef+'/secrets') -Body $body; if($r.Status -ne 200){throw 'R5_MGMT_BASELINE_RESTORE_FAILED'} }
    finally { $body=$null; $absent=$null }
  }
  $verified=Get-R5RemoteSecrets
  if (-not (Test-R5BaselineMatchesRemote -Baseline $baseline -Remote $verified)) { throw 'R5_MGMT_BASELINE_RESTORE_UNCONFIRMED' }
  $script:R5BackupCreated=$false; $script:R5RestoreSucceeded=$true
  $script:cleanupOk=$true
  $baseline=$null; $remote=$null; $verified=$null
}

# Managed admission uses verified remote digests and a durable journal before
# the first mutation, not a restorable legacy baseline file.
function Test-R5ManagedGateBaseline {
  if (-not $script:R5ManagedAdmission) { throw 'R5_ADMISSION_MODE_REQUIRED' }
  if (Test-Path -LiteralPath $script:R5JournalPath) { throw 'R5_ADMISSION_RESTORE_PENDING' }
  if (Test-Path -LiteralPath $script:R5BackupPath) { throw 'R5_MGMT_PENDING_BASELINE_REQUIRES_RESTORE' }
  $before=Get-R5RemoteSecrets
  Assert-R5TemporaryScope $before
  Assert-R5ClosedAdmission -Remote $before
  $expectedCode = if ($script:R5CandidateVersionAdmission) { $script:R5ApprovedCanonicalVersion } else { $script:codeVersion }
  Assert-R5RemoteVersionPair -Remote $before -Versions $script:versionsJson -CodeVersion $expectedCode
  return $true
}

function Invoke-R5ManagementWindow {
  [CmdletBinding()]
  param([Parameter(Mandatory=$true)][psobject]$Request)
  $requestedOpenWindow=[bool]$Request.OpenWindow
  $requestedAckLossProbe=[bool]$Request.EnableAckLossProbe
  $requestedInitializationId=[string]$Request.InitializationId
  $requestedRestorePending=[bool]$Request.RestorePending
  $script:R5ManagementPhase='check-journal-and-mode'
  $dispatchMode=Get-R5ManagementDispatchMode -Request $Request
  if ($requestedOpenWindow -and $requestedRestorePending) { throw 'R5_MGMT_MODE_CONFLICT' }
  if ($requestedAckLossProbe -and -not $requestedOpenWindow) { throw 'R5_MGMT_ACK_LOSS_REQUIRES_OPEN_WINDOW' }
  $journalPending = Test-Path -LiteralPath $script:R5JournalPath -PathType Leaf
  if ($journalPending -and -not $requestedRestorePending) { throw 'R5_ADMISSION_RESTORE_PENDING' }
  if ((Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf) -and -not $requestedRestorePending) { throw 'R5_MGMT_PENDING_BASELINE_REQUIRES_RESTORE' }
  if ($requestedRestorePending) {
    if ($script:R5PromptForAdmissionTokens) {
      $script:R5ManagementToken=Read-R5EphemeralManagementCredential 'Token WRITE vigente de Management API para secretos de LAB'
    } else { Get-R5SecretsManagementToken }
    if ($journalPending) { Restore-R5ManagedAdmission }
    elseif (Test-Path -LiteralPath $script:R5BackupPath -PathType Leaf) { Restore-R5RemoteBaseline }
    else { throw 'R5_MGMT_NO_PENDING_BASELINE' }
    Write-Host 'R5_MANAGEMENT_PENDING_BASELINE=RESTORED_VERIFIED;DPAPI_BACKUP_RETAINED'
    return
  }
  if ($script:R5CandidateVersionAdmission) {
    $resumingCandidate = -not [string]::IsNullOrWhiteSpace($script:R5ResumeCandidateRunId)
    $normalizedResumeRunId = if ($resumingCandidate) { $script:R5ResumeCandidateRunId.Trim().ToLowerInvariant() } else { '' }
    if ($resumingCandidate -and $normalizedResumeRunId -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') {
      throw 'R5_ADMISSION_RESUME_UUID_REQUIRED'
    }
    if (!$requestedOpenWindow -or $requestedAckLossProbe -or !$script:R5CandidateEdgeEvidenceFile -or $script:R5AuthorizedTeacherId -or
        (!$resumingCandidate -and $requestedInitializationId) -or
        ($resumingCandidate -and $requestedInitializationId -and $requestedInitializationId.Trim().ToLowerInvariant() -cne $normalizedResumeRunId)) {
      throw 'R5_ADMISSION_CANDIDATE_REQUIRES_INTERACTIVE_NEW_WINDOW'
    }
    if ($resumingCandidate) {
      $Request = New-R5ManagementInvocationRequest -OpenWindow $requestedOpenWindow -EnableAckLossProbe $requestedAckLossProbe -InitializationId $normalizedResumeRunId -RestorePending $requestedRestorePending
      $requestedInitializationId = $normalizedResumeRunId
    }
    $script:R5ManagementPhase='verify-candidate-evidence'
    $verify=Join-Path $PSScriptRoot 'Test-R5VersionAdmission.ps1'
    $null=& $verify -EdgeOnly -RequireWindowScope -EdgeEvidenceFile $script:R5CandidateEdgeEvidenceFile
    if ($script:R5PromptForAdmissionTokens) {
      $script:R5ManagementPhase='read-admin-and-write-credentials'
      $script:R5DatabaseReadToken=Read-R5EphemeralManagementCredential 'Token ADMIN vigente para consultas de solo lectura de PostgreSQL LAB'
      $script:R5ManagementToken=Read-R5EphemeralManagementCredential 'Token WRITE vigente de Management API para secretos de LAB'
      if ($script:R5ManagementToken -ceq $script:R5DatabaseReadToken) { throw 'R5_MGMT_DISTINCT_CREDENTIALS_REQUIRED' }
      $script:R5ManagementPhase='independent-credential-read-preflight'
      & (Join-Path $PSScriptRoot 'Test-R5AdmissionCredentials.ps1') -WriteToken $script:R5ManagementToken -AdminToken $script:R5DatabaseReadToken
      $script:R5ManagementPhase='check-remote-baseline-and-uuid'
      $remote=Get-R5RemoteSecrets
      Assert-R5ClosedAdmission -Remote $remote
      $profile=Get-R5VerifiedVersionsRestoreCandidate
      Assert-R5RemoteVersionPair -Remote $remote -Versions $profile.Value -CodeVersion $script:R5ApprovedCanonicalVersion
      if ($resumingCandidate) {
        $liveCandidate = Get-R5LiveCanonicalVersion
        Assert-R5ResumableCandidateRun -RunId $normalizedResumeRunId -ExpectedCodeVersion $liveCandidate.Code
      } else {
        Assert-R5NewAdmissionRun -RunId ([guid]::NewGuid().ToString())
      }
      Write-Host 'R5_ADMISSION_READ_PREFLIGHT=PASS; gates closed; no temporaries; authenticated ADMIN and WRITE'
    } else { $null=Initialize-R5CanonicalCredentials }
  } else {
    if ($script:R5PromptForAdmissionTokens -or -not [string]::IsNullOrWhiteSpace($script:R5ResumeCandidateRunId)) { throw 'R5_MGMT_MODE_CONFLICT' }
    Get-R5SecretsManagementToken
  }
  $script:R5ManagedAdmission=$true
  $script:R5WindowMode=$requestedOpenWindow

  # Load the existing protected LAB profile into this process, then reuse the
  # existing local-window harness rather than implementing a parallel flow.
  $launcher=Join-Path $PSScriptRoot 'Start-Multiplan-LAB.ps1'
  $oldLibraryOnly=$env:MULTIPLAN_R5_LAUNCHER_LIBRARY_ONLY
  . $launcher -LibraryOnly
  $script:R5ManagementPhase='load-protected-lab-profile'
  Set-ProcessProfile
  $windowHarness=Join-Path $PSScriptRoot 'Invoke-Controlled-LabR5Window.ps1'
  $oldDotSource=$env:MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY
  [Environment]::SetEnvironmentVariable('MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY','1','Process')
  try { . $windowHarness -DotSourceOnly }
  finally { [Environment]::SetEnvironmentVariable('MULTIPLAN_R5_WINDOW_DOT_SOURCE_ONLY',$oldDotSource,'Process') }
  $script:labCliAdapterMode=$true
  $script:labCanonicalVersionsPinned=$true
  $script:labManagedAdmissionMode=$true
  if ($script:R5CandidateVersionAdmission) {
    $integratedRoot=Join-Path $env:USERPROFILE '.codex\worktrees\multiplan-integrated-r5\multiplan-consolidation-r1-test'
    if ((Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path -cne $integratedRoot) {
      throw 'R5_ADMISSION_INTEGRATED_CHECKOUT_REQUIRED'
    }
    $script:repoRoot=$integratedRoot
    $script:labCandidateVersionAdmission=$true
  }
  $script:labPauseAfterFirstStage=$script:R5PauseAfterFirstStage
  $script:labAuthorizedTeacherId=$script:R5AuthorizedTeacherId
  # Keep these scriptblocks in the current PowerShell scope. GetNewClosure()
  # moves them into a dynamic module scope where the locally dot-sourced
  # adapter functions are not visible; Invoke-LabCli then reports a misleading
  # CLI_PROCESS_START_FAILED even though the Management API path is selected.
  $script:labCliAdapter={ param([string[]]$arguments) Invoke-R5ManagementAdapter -Arguments $arguments }
  $script:labRemoteRestoreAction={ Restore-R5ManagedAdmission }
  $script:labExistingGateBaselineAction={ Test-R5ManagedGateBaseline }
  $script:labRemoteStateReadAction={ Get-R5RemoteCurrentStateSummary }

  try {
    $script:R5ManagementPhase='controlled-window'
    Write-Host ('R5_MANAGER_DISPATCH=' + $dispatchMode)
    Invoke-R5WindowRequest -Request $Request -Invoker {
      param($open,$ackLoss,$initializationId)
      Invoke-R5ControlledWindow -Open:$open -AckLossProbe:$ackLoss -InitializationId $initializationId
    }
    if ($requestedOpenWindow -and -not $script:R5RestoreSucceeded) { throw 'R5_MGMT_WINDOW_RETURNED_WITHOUT_VERIFIED_RESTORE' }
    if (-not $requestedOpenWindow) {
      $remote=Get-R5RemoteSecrets
      foreach($name in $script:R5ActivationGates) {
        $state=if(-not $remote.ContainsKey($name)){'ABSENT'}elseif([string]$remote[$name] -eq '0'){'CLOSED'}else{'OPEN'}
        Write-Host ($name+'='+$state)
      }
      $startValue=[string]$remote['MULTIPLAN_PLAN_RUN_TEST_STARTS_AT']
      $expiresValue=[string]$remote['MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT']
      $startDate=[DateTimeOffset]::MinValue; $expiresDate=[DateTimeOffset]::MinValue
      if ([string]::IsNullOrWhiteSpace($startValue) -and [string]::IsNullOrWhiteSpace($expiresValue)) { $windowState='ABSENT' }
      elseif ([DateTimeOffset]::TryParse($startValue,[ref]$startDate) -and [DateTimeOffset]::TryParse($expiresValue,[ref]$expiresDate)) {
        $now=[DateTimeOffset]::UtcNow
        $windowState=if($now -lt $startDate.ToUniversalTime()){'SCHEDULED'}elseif($now -lt $expiresDate.ToUniversalTime()){'ACTIVE'}else{'EXPIRED'}
      } else { $windowState='INVALID' }
      Write-Host ('R5_TEST_WINDOW_STATE='+$windowState)
      if ($remote -and $remote.Count -gt 0) { Write-Host 'R5_MANAGEMENT_SECRET_VALUES=NOT_DISPLAYED' }
      Write-Host 'R5_MANAGEMENT_READONLY_PREFLIGHT=PASS; WRITE_PERMISSION=UNVERIFIED_NO_WRITE_ATTEMPTED'
      $remote=$null
    }
  } finally {
    if ($script:R5BackupCreated -and -not $script:remoteMutationAttempted -and (Test-Path -LiteralPath $script:R5BackupPath)) {
      Remove-Item -LiteralPath $script:R5BackupPath -Force -ErrorAction SilentlyContinue
      $script:R5BackupCreated=$false
    }
    if (Get-Command Clear-ProcessProfile -ErrorAction SilentlyContinue) { Clear-ProcessProfile }
    Clear-R5ManagementToken
  }
}

if ($script:R5AuthorizedTeacherId -and (-not $OpenWindow -or -not $script:R5PauseAfterFirstStage -or $RestorePending -or
    $EnableAckLossProbe -or $EstablishCanonicalBaseline -or $InspectExistingState -or $InspectReconciliation -or
    $ReadOnlySecretsPreflight -or $PrepareReconciliation -or $ApplyReconciliation -or $AuthorizeRemoteReconciliation -or
    $script:R5AuthorizedTeacherId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') -and -not $LibraryOnly) {
  Write-Host 'R5_MANAGEMENT_WINDOW_RESULT=BLOCKED:R5_AUTHORIZED_TEACHER_REQUIRES_ACCEPTANCE_WINDOW'
  exit 2
} elseif ($script:R5PauseAfterFirstStage -and (-not $OpenWindow -or $EnableAckLossProbe) -and -not $LibraryOnly) {
  Write-Host 'R5_MANAGEMENT_WINDOW_RESULT=BLOCKED:R5_PAUSE_REQUIRES_WINDOW_WITHOUT_ACK_LOSS'
  exit 2
} elseif (-not $EstablishCanonicalBaseline -and ($AdminTokenFile -or $WriteTokenFile) -and -not $LibraryOnly) {
  Write-Host 'R5_CANONICAL_BASELINE=BLOCKED;CODE=R5_MGMT_MODE_CONFLICT'
  exit 2
} elseif ($EstablishCanonicalBaseline -and -not $LibraryOnly) {
  if ($OpenWindow -or $InitializationId -or $RestorePending -or $EnableAckLossProbe -or $InspectReconciliation -or
      $InspectExistingState -or $ReadOnlySecretsPreflight -or $PrepareReconciliation -or $ApplyReconciliation -or $AuthorizeRemoteReconciliation) {
    Write-Host 'R5_CANONICAL_BASELINE=BLOCKED;CODE=R5_MGMT_MODE_CONFLICT'
    exit 2
  }
  if (-not $PSCmdlet.ShouldProcess('Supabase-LAB '+$script:R5ProjectRef,'set only MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION as a new baseline')) { exit 0 }
  $baselineExitCode=0
  $managementLock=$null
  try {
    $managementLock=Enter-R5ManagementLock
    $credentialRouting = Initialize-R5CanonicalCredentials -AdminFile $AdminTokenFile -WriteFile $WriteTokenFile
    Invoke-R5CanonicalBaselineEstablishment -CredentialRouting $credentialRouting
  } catch {
    $code=$_.Exception.Message
    if ($code -cnotmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { $code='R5_BASELINE_OPERATION_FAILED' }
    Write-Host ('R5_CANONICAL_BASELINE=BLOCKED;CODE='+$code)
    $baselineExitCode=1
  } finally {
    Clear-R5ManagementToken
    if ($managementLock) { $managementLock.ReleaseMutex(); $managementLock.Dispose() }
  }
  exit $baselineExitCode
} elseif ($PrepareReconciliation -and -not $LibraryOnly) {
  if ($OpenWindow -or $RestorePending -or $EnableAckLossProbe -or $InspectReconciliation -or $ApplyReconciliation -or $AuthorizeRemoteReconciliation) {
    Write-Host 'R5_RECONCILIATION_PREPARED=FAIL;CODE=R5_MGMT_READONLY_MODE_CONFLICT'
    exit 2
  }
  $readExitCode=0
  try {
    Get-R5SecretsManagementToken
    Invoke-R5ReconciliationPreparation
  } catch {
    $code=$_.Exception.Message
    if ($code -notmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { $code='R5_RECONCILIATION_PREPARE_FAILED' }
    Write-Host ('R5_RECONCILIATION_PREPARED=FAIL;CODE='+$code)
    $readExitCode=1
  } finally { Clear-R5ManagementToken }
  exit $readExitCode
} elseif ($ApplyReconciliation -and -not $LibraryOnly) {
  if ($OpenWindow -or $RestorePending -or $EnableAckLossProbe -or $InspectReconciliation -or $PrepareReconciliation -or -not $AuthorizeRemoteReconciliation) {
    Write-Host 'R5_RECONCILIATION_APPLY=BLOCKED;CODE=R5_RECONCILIATION_EXPLICIT_APPROVAL_REQUIRED'
    exit 2
  }
  if (-not $PSCmdlet.ShouldProcess('Supabase-LAB '+$script:R5ProjectRef,'restore exact versions JSON and delete the six invalid temporary R5 names; keep all gates closed')) {
    Write-Host 'R5_RECONCILIATION_APPLY=NOT_EXECUTED;REMOTE_WRITES=NONE'
    exit 0
  }
  $applyExitCode=0
  try {
    Get-R5SecretsManagementToken
    Invoke-R5ReconciliationApply -Approved $true
  } catch {
    $code=$_.Exception.Message
    if ($code -notmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { $code='R5_RECONCILIATION_APPLY_FAILED' }
    Write-Host ('R5_RECONCILIATION_APPLY=FAIL;CODE='+$code)
    $applyExitCode=1
  } finally { Clear-R5ManagementToken }
  exit $applyExitCode
} elseif (($AuthorizeRemoteReconciliation -or $PrepareReconciliation -or $ApplyReconciliation) -and -not $LibraryOnly) {
  Write-Host 'R5_RECONCILIATION=FAIL;CODE=R5_MGMT_READONLY_MODE_CONFLICT'
  exit 2
} elseif ($InspectReconciliation -and -not $LibraryOnly) {
  if ($OpenWindow -or $RestorePending -or $EnableAckLossProbe) {
    Write-Host 'R5_RECONCILIATION=FAIL;CODE=R5_MGMT_READONLY_MODE_CONFLICT'
    exit 2
  }
  $readExitCode = 0
  try {
    Get-R5SecretsManagementToken
    Invoke-R5BaselineReconciliationReadOnly
  } catch {
    $code = $_.Exception.Message
    if ($code -notmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { $code = 'R5_MGMT_RECONCILIATION_READ_FAILED' }
    Write-Host ('R5_RECONCILIATION=FAIL;CODE=' + $code)
    $readExitCode = 1
  } finally { Clear-R5ManagementToken }
  exit $readExitCode
} elseif ($InspectExistingState -and -not $LibraryOnly) {
  $readExitCode = 0
  try {
    Get-R5SecretsManagementToken -ReadOnlyInspection
    Invoke-R5ExistingStateReadOnly
  } catch {
    $code = $_.Exception.Message
    if ($code -notmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { $code = 'R5_MGMT_STATE_INSPECTION_FAILED' }
    Write-Host ('R5_EXISTING_STATE_PREFLIGHT=FAIL;CODE=' + $code)
    $readExitCode = 1
  } finally { Clear-R5ManagementToken }
  exit $readExitCode
} elseif ($ReadOnlySecretsPreflight -and -not $LibraryOnly) {
  $readExitCode = 0
  try {
    Get-R5SecretsManagementToken
    [void](Invoke-R5ManagementSecretsReadPreflight)
  } catch {
    $code = $_.Exception.Message
    if ($code -notmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { $code = 'R5_MGMT_READ_PREFLIGHT_FAILED' }
    Write-Host ('R5_MANAGEMENT_API_READONLY_PREFLIGHT=FAIL;CODE=' + $code)
    $readExitCode = 1
  } finally { Clear-R5ManagementToken }
  exit $readExitCode
} elseif (-not $LibraryOnly) {
  if ($script:R5AuthorizedTeacherId -and -not $PSCmdlet.ShouldProcess('Supabase-LAB '+$script:R5ProjectRef,'open the explicitly authorized eight-minute acceptance window for the selected teacher and run')) { exit 0 }
  $managementLock=$null
  try {
    $script:R5ManagementPhase='acquire-local-management-lock'
    if ($script:R5InvocationRequest.OpenWindow -or $script:R5InvocationRequest.RestorePending) { $managementLock=Enter-R5ManagementLock }
    Invoke-R5ManagementWindow -Request $script:R5InvocationRequest
  }
  catch {
    $code=$_.Exception.Message
    $origin=$_.InvocationInfo
    $file=if ($origin.ScriptName) { [IO.Path]::GetFileName($origin.ScriptName) } else { 'none' }
    $id=($_.FullyQualifiedErrorId -split ',')[0]
    if ($id -cnotmatch '^[A-Za-z][A-Za-z0-9_.-]{0,63}$') { $id='redacted' }
    Write-Host ('R5_MGMT_LOCAL_FAILURE=operation:'+$script:R5ManagementPhase+';file:'+$file+';line:'+$origin.ScriptLineNumber+';exception:'+$_.Exception.GetType().Name+';error_id:'+$id)
    if ($code -notmatch '^R5_[A-Z0-9_]+(?::[A-Za-z0-9_, -]+)?$') { $code='R5_MGMT_OPERATION_FAILED' }
    Write-Host ('R5_MANAGEMENT_WINDOW_RESULT=BLOCKED:'+ $code)
    if (Test-Path -LiteralPath $script:R5JournalPath -PathType Leaf) { Write-Host 'R5_MANAGEMENT_RECOVERY=Run the same script with -RestorePending under the same Windows user; encrypted journal retained.' }
    exit 1
  } finally {
    if (Get-Command Clear-ProcessProfile -ErrorAction SilentlyContinue) { try { Clear-ProcessProfile } catch {} }
    Clear-R5ManagementToken
    if ($managementLock) { $managementLock.ReleaseMutex(); $managementLock.Dispose() }
  }
}
