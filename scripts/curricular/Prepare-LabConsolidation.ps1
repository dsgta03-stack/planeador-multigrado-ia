[CmdletBinding()]
param(
  [Parameter(Mandatory)][string] $Destination,
  [Alias('ActivitiesExport')][string] $ActivitiesNdjson,
  [string] $LabActivitiesBackup
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$project = 'uttzuegoegquowakyfoh'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$output = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $output) { throw 'CONSOLIDATION_DESTINATION_EXISTS' }
$artifacts = Join-Path $root 'artifacts'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-Hash([string] $Path) {
  (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Expand-VerifiedCandidate([string] $Name, [string] $Digest, [string] $Target, [string] $ExpectedFunction = '') {
  $package = Join-Path $artifacts $Name
  if ((Get-Hash $package) -cne $Digest) { throw 'CONSOLIDATION_BASE_PACKAGE_HASH_MISMATCH' }
  $zip = [IO.Compression.ZipFile]::OpenRead($package)
  try {
    $reader = [IO.StreamReader]::new($zip.GetEntry('DEPLOY-MANIFEST.json').Open())
    try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    if ($manifest.target_project_ref -cne $project -or $zip.Entries.Count -ne (@($manifest.files).Count + 1)) {
      throw 'CONSOLIDATION_MANIFEST_MISMATCH'
    }
    if ($ExpectedFunction -and ($manifest.function_name -cne $ExpectedFunction -or $manifest.verify_jwt -ne $true)) {
      throw 'CONSOLIDATION_FUNCTION_MANIFEST_MISMATCH'
    }
    $paths = @{}
    foreach ($entry in @($manifest.files)) {
      $nameInZip = [string]$entry.path
      if ($nameInZip -notmatch '^[a-z0-9_.-]+(?:/[a-z0-9_.-]+)*$' -or
          ($nameInZip -split '/') -match '^\.{1,2}$' -or $paths.ContainsKey($nameInZip)) { throw 'CONSOLIDATION_INVALID_ARCHIVE_PATH' }
      $paths[$nameInZip] = $true
      $resource = $zip.GetEntry($nameInZip)
      if ($null -eq $resource -or $resource.Length -ne $entry.bytes) { throw 'CONSOLIDATION_ARCHIVE_ENTRY_MISMATCH' }
      $stream = $resource.Open()
      $sha = [Security.Cryptography.SHA256]::Create()
      try { $actual = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
      finally { $stream.Dispose(); $sha.Dispose() }
      if ($actual -cne $entry.sha256) { throw 'CONSOLIDATION_ARCHIVE_ENTRY_HASH_MISMATCH' }
    }
  } finally { $zip.Dispose() }
  [IO.Compression.ZipFile]::ExtractToDirectory($package, $Target)
}

New-Item -ItemType Directory -Path $output | Out-Null
$catalog = Join-Path $output 'catalog'
Expand-VerifiedCandidate 'r5-lab-curricular-full-restore-search-v1-final-20261203.zip' 'cdb1226ff53530af694dbf0ffff34ef167bba75c775af2909c2afadc004acb4c' $catalog
Expand-VerifiedCandidate 'r5-lab-evaluate-pda-gemini-v5-final-20261203.zip' 'bffc34b26c84c255b047042ca279857c29964b64c25b2716aacd896971ade4e8' (Join-Path $output 'edge-evaluator') 'evaluate-pda-gemini-lab'
Expand-VerifiedCandidate 'r5-lab-generate-teaching-material-final-20261203.zip' 'b63977760994c9769478f89a1b9b4f9de581840b0adcc7c79b931c08f300c8fa' (Join-Path $output 'edge-material') 'generate-teaching-material-lab'
& (Join-Path $PSScriptRoot 'package-r5-lab-candidates.ps1') -ReviewOnly -OutputDirectory $output | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'recovery/curricular-source/ltg-activities.source-manifest.json') -Destination $catalog
Copy-Item -LiteralPath (Join-Path $root 'docs/sql/lab-ltg-activities-export-readonly.sql') -Destination (Join-Path $catalog 'source')
Copy-Item -LiteralPath (Join-Path $root 'docs/sql/lab-ltg-activities-postinstall-readonly.sql') -Destination (Join-Path $catalog 'verification')

$install = @(
  'migrations/001-pda-metadata-schema.sql',
  'migrations/002-catalog-import-v5.sql',
  'migrations/003-versioned-search-rpc-v1.sql'
)
$activities = 'SOURCE_EXPORT_REQUIRED'
$activityRollback = 'PRIVATE_LAB_BACKUP_REQUIRED'
Copy-Item -LiteralPath (Join-Path $root 'docs/sql/lab-ltg-activities-backup-readonly.sql') -Destination (Join-Path $catalog 'verification')
if ($LabActivitiesBackup) {
  if (-not $ActivitiesNdjson) { throw 'CONSOLIDATION_ROLLBACK_NEEDS_VERIFIED_EXPORT' }
  & node (Join-Path $PSScriptRoot 'prepare-lab-ltg-rollback.mjs') $LabActivitiesBackup (Join-Path $catalog 'rollback/004-ltg-activities.sql')
  if ($LASTEXITCODE -ne 0) { throw 'CONSOLIDATION_LTG_BACKUP_REJECTED' }
  $activityRollback = 'VERIFIED_BASELINE_SQL_PREPARED'
}
if ($ActivitiesNdjson) {
  $activitySql = Join-Path $catalog 'migrations/004-ltg-activities.sql'
  $verifiedNdjson = Join-Path $catalog 'source/ltg-activities.ndjson'
  & node (Join-Path $PSScriptRoot 'verify-ltg-export.mjs') $ActivitiesNdjson $verifiedNdjson
  if ($LASTEXITCODE -ne 0) { throw 'CONSOLIDATION_LTG_EXPORT_REJECTED' }
  & node (Join-Path $PSScriptRoot 'prepare-lab-ltg-activities.mjs') $verifiedNdjson $activitySql
  if ($LASTEXITCODE -ne 0) { throw 'CONSOLIDATION_LTG_EXPORT_REJECTED' }
  $install += 'migrations/004-ltg-activities.sql'
  $activities = 'SOURCE_AND_SQL_VERIFIED'
  $batch = @(
    '\set ON_ERROR_STOP on',
    '\if :{?target_project_ref}',
    "SELECT :'target_project_ref' = '$project' AS multiplan_lab_target \gset",
    '\if :multiplan_lab_target',
    "SET multiplan.target_project_ref = '$project';"
  ) + @($install | ForEach-Object { '\ir ' + $_ }) + @(
    '\ir verification/postinstall-readonly.sql',
    '\ir verification/lab-ltg-activities-postinstall-readonly.sql',
    '\else','SELECT 1 / 0;','\endif',
    '\else','SELECT 1 / 0;','\endif'
  )
  [IO.File]::WriteAllLines((Join-Path $catalog 'apply-after-authorization.psql'), [string[]]$batch, [Text.UTF8Encoding]::new($false))
}

$toolRoot = Join-Path $output 'local-tools'
foreach ($relativePath in @(
  'scripts/curricular/verify-ltg-export.mjs',
  'scripts/curricular/prepare-lab-ltg-activities.mjs',
  'scripts/curricular/prepare-lab-ltg-rollback.mjs',
  'scripts/curricular/export-r5-curricular-catalog-readonly.ps1',
  'recovery/curricular-source/ltg-activities.source-manifest.json',
  'docs/sql/lab-ltg-activities-export-readonly.sql',
  'docs/sql/lab-ltg-activities-backup-readonly.sql',
  'docs/MULTIPLAN-LAB-LTG-EXPORT-ROLLBACK.md'
)) {
  $destinationFile = Join-Path $toolRoot $relativePath
  New-Item -ItemType Directory -Path (Split-Path -Parent $destinationFile) -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $root $relativePath) -Destination $destinationFile
}
$release = [ordered]@{
  target_project_ref = $project
  remote_action_performed = $false
  activities = $activities
  activity_rollback = $activityRollback
  install_order = $install
  deploy_order = @('evaluate-pda-gemini-lab', 'generate-teaching-material-lab', 'plan-review-pedagogical-context-v1')
  pending_before_apply = @('R5 acceptance and deployment freeze', 'explicit authorization', 'verified LAB backup and live preflight')
  files = @(Get-ChildItem -LiteralPath $output -Recurse -File | Sort-Object FullName | ForEach-Object {
    [ordered]@{ path = $_.FullName.Substring($output.TrimEnd('\','/').Length + 1).Replace('\','/'); sha256 = (Get-Hash $_.FullName) }
  })
}
[IO.File]::WriteAllText((Join-Path $output 'LAB-RELEASE-MANIFEST.json'), ($release | ConvertTo-Json -Depth 10), [Text.UTF8Encoding]::new($false))
[PSCustomObject]@{ Destination = $output; Status = 'LOCAL_PREPARATION_ONLY'; Activities = $activities }
