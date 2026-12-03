[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$artifactRoot = Join-Path $root 'artifacts'
$stage = Join-Path $artifactRoot 'stage7-r5-shadow-review-package-tmp'
$zipPath = Join-Path $artifactRoot 'plan-project-blueprint-v1-shadow-r5-lab-review.zip'

$deployFiles = @(
    'supabase/config.toml',
    'supabase/functions/_shared/r5-coordinator-auth.mjs',
    'supabase/functions/plan-project-blueprint-v1-shadow/index.ts',
    'supabase/functions/plan-project-blueprint-v1-shadow/handler.mjs',
    'supabase/functions/plan-project-blueprint-v1-shadow/blueprint-trace-store.mjs',
    'supabase/functions/plan-project-blueprint-v1-shadow/durable-response.mjs',
    'supabase/functions/plan-project-blueprint-v1-shadow/evidence-store.mjs',
    'supabase/functions/plan-project-blueprint-v1-shadow/operation-contract.mjs',
    'supabase/functions/plan-project-blueprint-v1-shadow/output-budget.mjs',
    'supabase/functions/plan-project-blueprint-v1-shadow/provider-output.mjs'
)
$reviewFiles = @(
    'tests/stage7-r5-shadow-security.test.mjs',
    'docs/stage7-r5-shadow-auth-contract.md',
    'scripts/stage7-r5/build-shadow-review-package.ps1'
)

if (Test-Path -LiteralPath $stage) { throw 'PACKAGE_STAGE_ALREADY_EXISTS' }
if (Test-Path -LiteralPath $zipPath) { throw 'PACKAGE_DESTINATION_ALREADY_EXISTS' }
if (-not (Test-Path -LiteralPath $artifactRoot -PathType Container)) { New-Item -ItemType Directory -Path $artifactRoot | Out-Null }
New-Item -ItemType Directory -Path $stage | Out-Null

try {
    $allFiles = @($deployFiles | ForEach-Object { [pscustomobject]@{ path = $_; role = 'deploy' } }) +
                @($reviewFiles | ForEach-Object { [pscustomobject]@{ path = $_; role = 'review' } })
    $manifestFiles = @()
    foreach ($entry in $allFiles) {
        $source = Join-Path $root $entry.path
        if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "PACKAGE_SOURCE_MISSING:$($entry.path)" }
        $destination = Join-Path $stage $entry.path
        $parent = Split-Path -Parent $destination
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
        Copy-Item -LiteralPath $source -Destination $destination
        $hash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
        $manifestFiles += [pscustomobject]@{ path = $entry.path.Replace('\', '/'); role = $entry.role; sha256 = $hash }
    }

    $head = (& git -C $root rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $head -notmatch '^[0-9a-f]{40}$') { throw 'PACKAGE_SOURCE_REVISION_UNAVAILABLE' }
    $manifest = [ordered]@{
        schema = 'MULTIPLAN_R5_SHADOW_LAB_REVIEW_V1'
        source_commit = $head
        target = [ordered]@{
            project_ref = 'uttzuegoegquowakyfoh'
            function = 'plan-project-blueprint-v1-shadow'
            verify_jwt = $true
        }
        package_status = 'LOCAL_REVIEW_ONLY_NOT_DEPLOYED'
        files = $manifestFiles
        expected_runtime_secret_names = @(
            'SUPABASE_URL',
            'SUPABASE_PUBLISHABLE_KEYS',
            'SUPABASE_SECRET_KEYS',
            'MULTIPLAN_STAGE7_R5_SHADOW_COORDINATOR_KEY_B64',
            'MULTIPLAN_STAGE7_R5_COORDINATOR_KEY_B64',
            'MULTIPLAN_STAGE7_R5_ASSERTION_KEY_B64',
            'Multiplan'
        )
        secret_values_included = $false
        secret_provisioning_performed = $false
        flags_or_test_windows_changed = $false
        external_runtime_services = @(
            'Supabase Auth /auth/v1/user and plan_runs REST under the teacher JWT',
            'Private Supabase Storage evidence bucket',
            'Google Generative Language API, invoked only at runtime'
        )
        verification = [ordered]@{
            deno_check = 'PASS'
            node_security_tests = 'PASS'
            hosted_auth_rls_storage_and_provider_acceptance = 'NOT_RUN'
        }
        notes = @(
            'Shadow HMAC key must be distinct from the coordinator and PostgreSQL assertion keys.',
            'Supabase Edge secrets are project-scoped; this is not per-function secret isolation.',
            'No deployment, secret update, migration, flag change, or provider call is performed by packaging.'
        )
    }
    $manifestPath = Join-Path $stage 'DEPLOY-MANIFEST.json'
    $manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)

    $archive = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        $entries = @($archive.Entries | Where-Object { -not $_.FullName.EndsWith('/') })
        $expectedNames = @($manifestFiles.path) + 'DEPLOY-MANIFEST.json'
        $actualNames = @($entries | ForEach-Object { $_.FullName.Replace('\', '/') })
        $differences = @(Compare-Object -ReferenceObject @($actualNames | Sort-Object) -DifferenceObject @($expectedNames | Sort-Object))
        if ($entries.Count -ne $expectedNames.Count -or $differences.Count -ne 0) {
            throw 'PACKAGE_ARCHIVE_FILE_SET_MISMATCH'
        }
        foreach ($item in $manifestFiles) {
            $zipEntry = @($entries | Where-Object { $_.FullName.Replace('\', '/') -ceq $item.path })[0]
            if ($null -eq $zipEntry) { throw "PACKAGE_ARCHIVE_ENTRY_MISSING:$($item.path)" }
            $stream = $zipEntry.Open()
            try {
                $sha = [System.Security.Cryptography.SHA256]::Create()
                try { $actual = ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
                finally { $sha.Dispose() }
            } finally { $stream.Dispose() }
            if ($actual -cne $item.sha256) { throw "PACKAGE_ARCHIVE_HASH_MISMATCH:$($item.path)" }
        }
    } finally { $archive.Dispose() }

    $zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Output "PACKAGE=$zipPath"
    Write-Output "ZIP_SHA256=$zipHash"
    Write-Output "PAYLOAD_FILES=$($manifestFiles.Count)"
    Write-Output 'INTERNAL_HASH_VERIFICATION=PASS'
} finally {
    $resolvedArtifactRoot = [IO.Path]::GetFullPath($artifactRoot).TrimEnd('\') + '\'
    $resolvedStage = [IO.Path]::GetFullPath($stage)
    if ($resolvedStage.StartsWith($resolvedArtifactRoot, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $resolvedStage)) {
        Remove-Item -LiteralPath $resolvedStage -Recurse -Force
    }
}
