[CmdletBinding()]
param(
  [string]$RunIdA = '10218c52-3793-4595-9df8-f2baa1a844b5',
  [string]$HashA = '218f3b3fbc2070fb815cb4a3beb823fe3465a78bf51d8391aa5bd76d5088c0ef',
  [string]$OwnerA = '80772b10-e460-4632-90e3-a4f183fcc2c4',
  [string]$EmailB = 'docenteb@gmail.com'
)

$ErrorActionPreference = 'Stop'
$profilePath = Join-Path $env:LOCALAPPDATA 'MULTIPLAN-LAB-R5-Profile\lab-profile.json'
if (-not (Test-Path -LiteralPath $profilePath -PathType Leaf)) {
  throw 'LAB_PROFILE_MISSING'
}
$profile = Get-Content -LiteralPath $profilePath -Raw | ConvertFrom-Json
if ($profile.project_ref -cne 'uttzuegoegquowakyfoh' -or $profile.supabase_url -cne 'https://uttzuegoegquowakyfoh.supabase.co' -or [string]::IsNullOrWhiteSpace($profile.publishable_key)) {
  throw 'LAB_PROFILE_INVALID'
}

$scriptPath = Join-Path $PSScriptRoot 'verify-direct-cross-teacher.mjs'
$oldKey = $env:MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY
$oldRun = $env:MULTIPLAN_DIRECT_CROSS_RUN_ID_A
$oldHash = $env:MULTIPLAN_DIRECT_CROSS_HASH_A
$oldOwner = $env:MULTIPLAN_DIRECT_CROSS_OWNER_A
$oldEmail = $env:MULTIPLAN_DIRECT_CROSS_EMAIL_B
try {
  $env:MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY = $profile.publishable_key
  $env:MULTIPLAN_DIRECT_CROSS_RUN_ID_A = $RunIdA
  $env:MULTIPLAN_DIRECT_CROSS_HASH_A = $HashA
  $env:MULTIPLAN_DIRECT_CROSS_OWNER_A = $OwnerA
  $env:MULTIPLAN_DIRECT_CROSS_EMAIL_B = $EmailB
  & node $scriptPath
  exit $LASTEXITCODE
} finally {
  $env:MULTIPLAN_STAGE7_R5_LAB_PUBLISHABLE_KEY = $oldKey
  $env:MULTIPLAN_DIRECT_CROSS_RUN_ID_A = $oldRun
  $env:MULTIPLAN_DIRECT_CROSS_HASH_A = $oldHash
  $env:MULTIPLAN_DIRECT_CROSS_OWNER_A = $oldOwner
  $env:MULTIPLAN_DIRECT_CROSS_EMAIL_B = $oldEmail
}
