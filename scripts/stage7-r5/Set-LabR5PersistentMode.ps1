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

. .\scripts\stage7-r5\Invoke-R5ManagementWindow.ps1 -LibraryOnly
$routing = Get-R5CredentialRouting
if ($null -eq $routing) { throw 'R5_MGMT_CREDENTIAL_ROUTING_REQUIRED' }

$oldProto = [Net.ServicePointManager]::SecurityProtocol
[Net.ServicePointManager]::SecurityProtocol = $oldProto -bor [Net.SecurityProtocolType]::Tls12
$tok = $null
try {
  $tokenFile = if ($Status) { $routing.admin_file } else { $routing.write_file }
  $tok = Read-R5ManagementToken -TokenPath (Resolve-R5ManagedTokenFile -Name $tokenFile)
  $headers = @{ Authorization = ('Bearer ' + $tok); Accept = 'application/json' }
  $baseUrl = 'https://api.supabase.com/v1/projects/' + $projectRef

  $localCodeVersion = (& node -e "import('./shadow/pipeline-v1/local-review-checkpoint.mjs').then(m => console.log(m.localReviewCodeVersion()))").Trim()
  if ($localCodeVersion -cnotmatch '^[0-9a-f]{64}$') { throw 'R5_LOCAL_CODE_VERSION_INVALID' }

  if ($Status) {
    $secrets = Invoke-RestMethod -Uri ($baseUrl + '/secrets') -Headers $headers -TimeoutSec 20
    $names = @($secrets | ForEach-Object { $_.name } | Sort-Object)
    $ephemeral = @($names | Where-Object { $_ -like 'MULTIPLAN_PLAN_RUN_TEST_*' -or $_ -like 'MULTIPLAN_STAGE7_CHECKPOINT_TEST_*' })
    Write-Host ('R5_LAB_PROJECT=' + $projectRef)
    Write-Host ('R5_LOCAL_CODE_VERSION=' + $localCodeVersion)
    Write-Host ('R5_PERSISTENT_SECRET_PRESENT=' + ($names -contains 'MULTIPLAN_R5_PERSISTENT_LAB_MODE'))
    Write-Host ('R5_EPHEMERAL_WINDOW_SECRETS=' + $ephemeral.Count)
    Write-Host ('R5_DIAGNOSTIC_READ_PRESENT=' + ($names -contains 'MULTIPLAN_STAGE7_R5_DIAGNOSTIC_READ_ENABLED'))
    return
  }

  $ephemeralNames = @(
    'MULTIPLAN_PLAN_RUN_TEST_USER_ID',
    'MULTIPLAN_PLAN_RUN_TEST_RUN_ID',
    'MULTIPLAN_PLAN_RUN_TEST_STARTS_AT',
    'MULTIPLAN_PLAN_RUN_TEST_EXPIRES_AT',
    'MULTIPLAN_STAGE7_CHECKPOINT_TEST_STARTS_AT',
    'MULTIPLAN_STAGE7_CHECKPOINT_TEST_EXPIRES_AT'
  )

  if ($Enable) {
    $toSet = @(
      @{ name = 'MULTIPLAN_R5_PERSISTENT_LAB_MODE'; value = '1' },
      @{ name = 'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED'; value = '1' },
      @{ name = 'MULTIPLAN_R5_LAB_INITIALIZER_RELEASE'; value = '1' },
      @{ name = 'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED'; value = '1' },
      @{ name = 'MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED'; value = '1' },
      @{ name = 'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED'; value = '0' },
      @{ name = 'MULTIPLAN_STAGE7_R5_DIAGNOSTIC_READ_ENABLED'; value = '1' },
      @{ name = 'MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'; value = $localCodeVersion }
    )
    if (-not [string]::IsNullOrWhiteSpace($AllowedUsers)) {
      $toSet += @{ name = 'MULTIPLAN_R5_LAB_ALLOWED_USERS'; value = $AllowedUsers.Trim() }
    }
    $body = ConvertTo-Json -InputObject $toSet -Compress
    $resp = Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl + '/secrets') -Method Post -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 30 -MaximumRedirection 0
    if ([int]$resp.StatusCode -lt 200 -or [int]$resp.StatusCode -ge 300) { throw ('R5_ENABLE_SECRETS_FAILED:' + $resp.StatusCode) }

    $current = Invoke-RestMethod -Uri ($baseUrl + '/secrets') -Headers $headers -TimeoutSec 20
    $existingNames = @($current | ForEach-Object { $_.name })
    $toDelete = @($ephemeralNames | Where-Object { $existingNames -contains $_ })
    if ([string]::IsNullOrWhiteSpace($AllowedUsers) -and ($existingNames -contains 'MULTIPLAN_R5_LAB_ALLOWED_USERS')) {
      $toDelete += 'MULTIPLAN_R5_LAB_ALLOWED_USERS'
    }
    if ($toDelete.Count -gt 0) {
      $delBody = ConvertTo-Json -InputObject $toDelete -Compress
      $delResp = Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl + '/secrets') -Method Delete -Headers $headers -ContentType 'application/json' -Body $delBody -TimeoutSec 30 -MaximumRedirection 0
      if ([int]$delResp.StatusCode -lt 200 -or [int]$delResp.StatusCode -ge 300) { throw ('R5_DELETE_EPHEMERAL_FAILED:' + $delResp.StatusCode) }
    }
    Write-Host ('R5_PERSISTENT_LAB_MODE=ENABLED;PROJECT=' + $projectRef + ';CODE_VERSION=' + $localCodeVersion + ';ACK_LOSS=0;DIAGNOSTIC_READ=1')
    return
  }

  if ($Disable) {
    $toSet = @(
      @{ name = 'MULTIPLAN_R5_PERSISTENT_LAB_MODE'; value = '0' },
      @{ name = 'MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED'; value = '0' },
      @{ name = 'MULTIPLAN_R5_LAB_INITIALIZER_RELEASE'; value = '0' },
      @{ name = 'MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED'; value = '0' },
      @{ name = 'MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED'; value = '0' },
      @{ name = 'MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED'; value = '0' },
      @{ name = 'MULTIPLAN_STAGE7_R5_DIAGNOSTIC_READ_ENABLED'; value = '1' }
    )
    $body = ConvertTo-Json -InputObject $toSet -Compress
    $resp = Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl + '/secrets') -Method Post -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 30 -MaximumRedirection 0
    if ([int]$resp.StatusCode -lt 200 -or [int]$resp.StatusCode -ge 300) { throw ('R5_DISABLE_SECRETS_FAILED:' + $resp.StatusCode) }
    Write-Host ('R5_PERSISTENT_LAB_MODE=DISABLED;PROJECT=' + $projectRef + ';ALL_WRITE_GATES=CLOSED;DIAGNOSTIC_READ=1')
    return
  }
} finally {
  $tok = $null
  [Net.ServicePointManager]::SecurityProtocol = $oldProto
}
