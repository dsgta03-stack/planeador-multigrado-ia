param(
  [switch]$EnableR5ForAuthorizedLabTest,
  [switch]$RequireWindowScope
)
$ErrorActionPreference = 'Stop'

$expectedRoot = 'C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$expectedLabUrl = 'https://uttzuegoegquowakyfoh.supabase.co'
$port = 62047
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$integratedRoot = Join-Path $env:USERPROFILE '.codex\worktrees\multiplan-integrated-r5\multiplan-consolidation-r1-test'
if ($projectRoot -eq $integratedRoot) {
  if (-not $EnableR5ForAuthorizedLabTest) { $port = 62049 }
} elseif ($projectRoot -ne $expectedRoot) {
  throw 'R5_LAB_START_WRONG_REPOSITORY'
}

$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
try { $listener.Start(); $listener.Stop() } catch { try { $listener.Stop() } catch {}; throw ('R5_LAB_PORT_' + $port + '_IN_USE') }

$requiredBase = @('SUPABASE_PUBLISHABLE_KEY')
$missing = @($requiredBase | Where-Object { [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($_, 'Process')) })
if ($missing.Count -gt 0) { throw ('R5_LAB_CONFIG_REQUIRED: ' + ($missing -join ', ')) }
$configuredUrl = [Environment]::GetEnvironmentVariable('SUPABASE_URL', 'Process')
if ($configuredUrl -ne $expectedLabUrl) { throw 'R5_LAB_SUPABASE_URL_MUST_MATCH_LAB' }
$appPublishable = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEY', 'Process')
$r5Publishable = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_PUBLISHABLE_KEY', 'Process')
if (-not [string]::IsNullOrWhiteSpace($r5Publishable) -and $r5Publishable -ne $appPublishable) { throw 'R5_LAB_PUBLISHABLE_KEY_CONFIG_MISMATCH' }
$publishableMap = [Environment]::GetEnvironmentVariable('SUPABASE_PUBLISHABLE_KEYS', 'Process')
if (-not [string]::IsNullOrWhiteSpace($publishableMap)) {
  try { $mapped = ($publishableMap | ConvertFrom-Json -ErrorAction Stop).default } catch { throw 'R5_LAB_PUBLISHABLE_KEY_CONFIG_INVALID' }
  if (-not [string]::IsNullOrWhiteSpace($mapped) -and $mapped -ne $appPublishable) { throw 'R5_LAB_PUBLISHABLE_KEY_CONFIG_MISMATCH' }
}

# A syntactically valid publishable key can still belong to another Supabase
# project. Ask only LAB Auth's public settings endpoint; never print its body,
# the key, or the exception. A non-200/network/TLS result fails before startup.
$labAuthSettings = $null
try {
  $labAuthSettings = Invoke-WebRequest -Uri ($expectedLabUrl + '/auth/v1/settings') `
    -Method Get -Headers @{ apikey = $appPublishable } -TimeoutSec 15 -MaximumRedirection 0 -UseBasicParsing -ErrorAction Stop
  if ([int]$labAuthSettings.StatusCode -ne 200) { throw 'LAB_AUTH_SETTINGS_REJECTED' }
}
catch {
  throw 'R5_LAB_PUBLISHABLE_KEY_NOT_ACCEPTED_BY_LAB'
}
finally {
  $labAuthSettings = $null
}

$r5Required = @(
  'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64',
  'MULTIPLAN_STAGE7_R5_VERSIONS_JSON',
  'MULTIPLAN_STAGE7_CHECKPOINT_DB_URL',
  'MULTIPLAN_STAGE7_R5_CA_FILE',
  'MULTIPLAN_STAGE7_R5_ASSERTION_KID',
  'MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64',
  'MULTIPLAN_STAGE7_R5_LAB_CERTIFIED_R2_ENDPOINT',
  'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64'
)
if ($EnableR5ForAuthorizedLabTest) {
  $missing = @($r5Required | Where-Object { [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($_, 'Process')) })
  if ($missing.Count -gt 0) { throw ('R5_LAB_RUNTIME_CONFIG_REQUIRED: ' + ($missing -join ', ')) }
  $caPath = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_CA_FILE', 'Process')
  if (-not (Test-Path -LiteralPath $caPath -PathType Leaf)) { throw 'R5_LAB_CA_FILE_NOT_FOUND' }
  $shadowCoordinatorKey = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64', 'Process')
  $coordinatorKey = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64', 'Process')
  $assertionKey = [Environment]::GetEnvironmentVariable('MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64', 'Process')
  if ($shadowCoordinatorKey -cnotmatch '^[A-Za-z0-9_-]{43}$' -or $shadowCoordinatorKey -ceq $coordinatorKey -or $shadowCoordinatorKey -ceq $assertionKey) { throw 'R5_LAB_SHADOW_KEY_INVALID_OR_REUSED' }
}

$scoped = @{
  PORT = [string]$port
  MULTIPLAN_BIND_HOST = '127.0.0.1'
  MULTIPLAN_AUTH_LAB_ENABLED = '1'
  MULTIPLAN_R5_PERSISTENT_LAB_MODE = $(if ($EnableR5ForAuthorizedLabTest -and $projectRoot -eq $integratedRoot -and -not $RequireWindowScope) { '1' } else { '0' })
  MULTIPLAN_STAGE7_R5_REQUIRE_WINDOW_SCOPE = $(if ($projectRoot -eq $integratedRoot -and $RequireWindowScope) { '1' } else { '0' })
  MULTIPLAN_STAGE7_R5_HISTORY_DECOUPLED_READ = $(if ($EnableR5ForAuthorizedLabTest -and $projectRoot -eq $integratedRoot) { '1' } else { '0' })
  MULTIPLAN_PLAN_RUN_PREFLIGHT_EXPERIMENTAL = $(if ($EnableR5ForAuthorizedLabTest) { '1' } else { '0' })
  MULTIPLAN_STAGE7_R5_INITIALIZATION_ENABLED = $(if ($EnableR5ForAuthorizedLabTest) { '1' } else { '0' })
  MULTIPLAN_STAGE7_R5_PIPELINE_ENABLED = $(if ($EnableR5ForAuthorizedLabTest) { '1' } else { '0' })
  MULTIPLAN_CERTIFIED_R2_ENABLED = $(if ($EnableR5ForAuthorizedLabTest) { '1' } else { '0' })
  MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED = $(if ($EnableR5ForAuthorizedLabTest) { '1' } else { '0' })
}
if ($env:NODE_TLS_REJECT_UNAUTHORIZED -eq '0') { throw 'R5_LAB_INSECURE_NODE_TLS_CONFIGURATION' }
# Use the same Windows trust store as the profile's PowerShell HTTPS checks.
# Hostname validation and certificate verification remain enabled in Node.
$scoped['NODE_OPTIONS'] = (($env:NODE_OPTIONS, '--use-system-ca') -join ' ').Trim()
$previous = @{}
foreach ($name in $scoped.Keys) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
  foreach ($name in $scoped.Keys) { [Environment]::SetEnvironmentVariable($name, $scoped[$name], 'Process') }
  Write-Host ('Starting isolated MULTIPLAN LAB on http://127.0.0.1:' + $port)
  if ($EnableR5ForAuthorizedLabTest) { Write-Host 'R5 local process flags are enabled for this invocation only; remote test-window flags are not changed.' }
  else { Write-Host 'R5 local process flags are OFF. No initialization or recovery can be requested.' }
  & npm.cmd --prefix $projectRoot start
  if ($LASTEXITCODE -ne 0) { throw 'R5_LAB_SERVER_EXITED_NONZERO' }
} finally {
  foreach ($name in $scoped.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
}
