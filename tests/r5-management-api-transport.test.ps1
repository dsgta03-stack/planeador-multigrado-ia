$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $root 'scripts\stage7-r5\Invoke-R5ManagementWindow.ps1') -LibraryOnly

$script:transportCalls = [Collections.Generic.List[object]]::new()
$script:hostOutput = [Collections.Generic.List[string]]::new()
$script:transportResult = $null
$script:transportException = $null
function Write-Host {
  param([object]$Object,[switch]$NoNewline,[ConsoleColor]$ForegroundColor,[ConsoleColor]$BackgroundColor)
  $script:hostOutput.Add((@($Object | ForEach-Object { [string]$_ }) -join ' '))
}
function Invoke-RestMethod {
  [CmdletBinding()]
  param(
    [string]$Uri,
    [string]$Method,
    [hashtable]$Headers,
    [int]$TimeoutSec,
    [int]$MaximumRedirection,
    [switch]$UseBasicParsing,
    [AllowNull()][string]$Body,
    [string]$ContentType
  )
  $script:transportCalls.Add([pscustomobject]@{
    Uri=$Uri; Method=$Method; Authorization=[string]$Headers.Authorization
    TimeoutSec=$TimeoutSec; MaximumRedirection=$MaximumRedirection
    UseBasicParsing=[bool]$UseBasicParsing; Body=$Body; ContentType=$ContentType
    BodyWasBound=$PSBoundParameters.ContainsKey('Body'); ContentTypeWasBound=$PSBoundParameters.ContainsKey('ContentType')
  })
  if ($null -ne $script:transportException) { throw $script:transportException }
  if ($Method -eq 'GET' -and $PSBoundParameters.ContainsKey('Body')) {
    throw [Net.ProtocolViolationException]::new('synthetic GET body protocol violation')
  }
  return ,$script:transportResult
}

$passed = 0
function Assert-Check([bool]$Condition,[string]$Name) {
  if (-not $Condition) { throw ('ASSERTION_FAILED:' + $Name) }
  $script:passed++
  Write-Output ('PASS=' + $Name)
}

try {
  $script:R5ProjectRef = 'uttzuegoegquowakyfoh'
  $script:R5ProductionRef = 'dvcrwzxznuqongutnifn'
  $script:R5ManagementToken = 'synthetic-management-token-never-real'
  $script:transportResult = @(
    [pscustomobject]@{ name='MULTIPLAN_STAGE7_TEST_FLAG'; value='0' },
    [pscustomobject]@{ name='SYNTHETIC_ONLY'; value='fixture-value' }
  )

  $response = Invoke-R5ManagementApi -Method GET -Path '/v1/projects/uttzuegoegquowakyfoh/secrets' -Body $null
  $call = $script:transportCalls[0]
  $parsed = ConvertFrom-Json -InputObject $response.Content -ErrorAction Stop
  Assert-Check ($response.Status -eq 200 -and @($parsed).Count -eq 2 -and $parsed[0].name -ceq 'MULTIPLAN_STAGE7_TEST_FLAG') 'management-get-flattens-powershell-51-json-array-wrapper'
  Assert-Check ($call.Uri -ceq 'https://api.supabase.com/v1/projects/uttzuegoegquowakyfoh/secrets' -and $call.Method -ceq 'GET') 'management-get-pins-project-and-method'
  Assert-Check ($call.Authorization -ceq 'Bearer synthetic-management-token-never-real') 'management-get-sends-bearer-only-through-request-header'
  Assert-Check ($call.TimeoutSec -eq 20 -and $call.MaximumRedirection -eq 0 -and $call.UseBasicParsing) 'management-get-timeout-and-redirect-controls-retained'
  Assert-Check (-not $call.BodyWasBound -and -not $call.ContentTypeWasBound) 'powershell-51-null-body-never-becomes-empty-get-body'

  $postBody = '[{"name":"SYNTHETIC_ONLY","value":"fixture-value"}]'
  [void](Invoke-R5ManagementApi -Method POST -Path '/v1/projects/uttzuegoegquowakyfoh/secrets' -Body $postBody)
  $postCall = $script:transportCalls[1]
  Assert-Check ($postCall.Method -ceq 'POST' -and $postCall.BodyWasBound -and $postCall.ContentTypeWasBound -and $postCall.Body -ceq $postBody -and $postCall.ContentType -ceq 'application/json') 'management-mutation-retains-explicit-json-body'

  $script:transportException = [System.Management.Automation.MethodInvocationException]::new(
    'synthetic-wrapper-message-must-not-be-logged',
    [Net.WebException]::new('synthetic-transport-message-must-not-be-logged', [Net.WebExceptionStatus]::NameResolutionFailure)
  )
  $caught = $null
  try { Invoke-R5ManagementApi -Method GET -Path '/v1/projects/uttzuegoegquowakyfoh/secrets' -Body $null | Out-Null }
  catch { $caught = $_.Exception.Message }
  $diagnosticText = $script:hostOutput -join "`n"
  Assert-Check ($caught -ceq 'R5_MGMT_DNS_FAILURE') 'nested-methodinvocation-webexception-is-classified-from-innerexception'
  Assert-Check ($diagnosticText -match 'exception_chain:MethodInvocationException>WebException' -and $diagnosticText -match 'operation_chain:' -and $diagnosticText -notmatch 'synthetic-wrapper-message|synthetic-transport-message|synthetic-management-token') 'nested-exception-diagnostic-is-structural-and-sanitized'
  Assert-Check ($script:transportCalls.Count -eq 3) 'management-api-transport-test-performs-no-fallback-cli-or-extra-request'

  $script:transportException = $null
  $script:R5DatabaseReadToken = 'synthetic-admin-db-token'
  $queryEndpoint = '/v1/projects/uttzuegoegquowakyfoh/database/query/read-only'
  $queryBody = ConvertTo-Json -InputObject ([ordered]@{query=$script:R5BaselineQuery}) -Compress
  [void](Invoke-R5ManagementApi -Method POST -Path $queryEndpoint -Body $queryBody)
  Assert-Check ($script:transportCalls[3].Authorization -ceq 'Bearer synthetic-admin-db-token') 'database-select-uses-admin-credential'
  [void](Invoke-R5ManagementApi -Method POST -Path '/v1/projects/uttzuegoegquowakyfoh/secrets' -Body $postBody)
  Assert-Check ($script:transportCalls[4].Authorization -ceq 'Bearer synthetic-management-token-never-real') 'secret-write-uses-write-credential-even-when-admin-is-loaded'

  $badQuery = $false
  try { [void](Invoke-R5ManagementApi -Method POST -Path $queryEndpoint -Body '{"query":"SELECT 42"}') }
  catch { $badQuery = $_.Exception.Message -ceq 'R5_MGMT_PATH_NOT_ALLOWED' }
  Assert-Check ($badQuery -and $script:transportCalls.Count -eq 5) 'admin-only-sends-the-fixed-read-only-query'

  $script:R5DatabaseReadToken = $null
  $missingAdmin = $false
  try { [void](Invoke-R5ManagementApi -Method POST -Path $queryEndpoint -Body $queryBody) }
  catch { $missingAdmin = $_.Exception.Message -ceq 'R5_MGMT_OPERATION_TOKEN_NOT_LOADED' }
  Assert-Check ($missingAdmin -and $script:transportCalls.Count -eq 5) 'missing-admin-never-falls-back-to-write-credential'

  $script:R5DatabaseReadToken = 'synthetic-admin-db-token'
  $script:R5ManagementToken = $null
  $missingWriter = $false
  try { [void](Invoke-R5ManagementApi -Method POST -Path '/v1/projects/uttzuegoegquowakyfoh/secrets' -Body $postBody) }
  catch { $missingWriter = $_.Exception.Message -ceq 'R5_MGMT_OPERATION_TOKEN_NOT_LOADED' }
  Assert-Check ($missingWriter -and $script:transportCalls.Count -eq 5) 'missing-writer-never-falls-back-to-admin-credential'

  $script:testRouting = @{admin_file='synthetic-admin.dpapi';write_file='synthetic-write.dpapi'}
  $script:selectedCredentialFile = $null
  function Get-R5CredentialRouting { return $script:testRouting }
  function Resolve-R5ManagedTokenFile([string]$Name) { return $Name }
  function Get-R5ManagementToken([string]$TokenPath='synthetic-legacy.dpapi') {
    $script:selectedCredentialFile = $TokenPath
    $script:R5ManagementToken = "synthetic-token-for-$TokenPath"
  }

  Get-R5SecretsManagementToken -ReadOnlyInspection
  [void](Invoke-R5ManagementApi -Method GET -Path '/v1/projects/uttzuegoegquowakyfoh/secrets')
  Assert-Check ($script:selectedCredentialFile -ceq 'synthetic-admin.dpapi' -and $script:transportCalls[5].Authorization -ceq 'Bearer synthetic-token-for-synthetic-admin.dpapi') 'read-only-state-inspection-uses-routed-admin'
  Get-R5SecretsManagementToken
  [void](Invoke-R5ManagementApi -Method POST -Path '/v1/projects/uttzuegoegquowakyfoh/secrets' -Body $postBody)
  Assert-Check ($script:selectedCredentialFile -ceq 'synthetic-write.dpapi' -and $script:transportCalls[6].Authorization -ceq 'Bearer synthetic-token-for-synthetic-write.dpapi') 'secret-administration-keeps-routed-writer'
  $script:testRouting = $null
  Get-R5SecretsManagementToken -ReadOnlyInspection
  Assert-Check ($script:selectedCredentialFile -ceq 'synthetic-legacy.dpapi') 'read-only-state-inspection-retains-unrouted-legacy-profile'

  Assert-Check ((Get-R5SafeSupabaseMessage -Detail '{"message":"Invalid access token"}') -ceq 'Invalid access token') 'recognized-supabase-error-preserved'
  Assert-Check ((Get-R5SafeSupabaseMessage -Detail '{"message":"Bearer sensitive-fixture","details":"sensitive-fixture"}') -ceq '[unrecognized Supabase message redacted]') 'unknown-upstream-error-fully-redacted'
  $script:R5DatabaseReadToken='synthetic-admin-db-token'
  $scope='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  $allowed=Get-R5NewAdmissionQuery -RunId $scope
  $good=ConvertTo-Json -InputObject ([ordered]@{query=$allowed}) -Compress
  [void](Invoke-R5ManagementApi -Method POST -Path $queryEndpoint -Body $good -AdmissionRunId $scope)
  Assert-Check ($script:transportCalls[-1].Body -ceq $good) 'admission-query-pinned-to-validated-uuid'
  $refused=$false
  try { [void](Invoke-R5ManagementApi -Method POST -Path $queryEndpoint -Body $good -AdmissionRunId 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') }
  catch { $refused=$_.Exception.Message -ceq 'R5_MGMT_PATH_NOT_ALLOWED' }
  Assert-Check $refused 'request-query-cannot-disagree-with-validated-scope'

  Write-Output ("R5_MANAGEMENT_API_TRANSPORT_TESTS={0}/{0} PASS" -f $passed)
}
finally {
  Clear-R5ManagementToken
  $script:transportResult = $null
  $script:transportException = $null
}
