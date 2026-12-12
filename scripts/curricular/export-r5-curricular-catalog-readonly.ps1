[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$PsqlPath,
    [Parameter(Mandatory=$true)][string]$HostName,
    [Parameter(Mandatory=$true)][string]$UserName,
    [Parameter(Mandatory=$true)][string]$CaFile,
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [ValidateSet(5432)][int]$Port = 5432,
    [switch]$ActivitiesOnly
)

$ErrorActionPreference = 'Stop'
$sourceRef = 'dvcrwzxznuqongutnifn'
$sourceDirectHost = "db.$sourceRef.supabase.co"
$sourcePoolerUser = "postgres.$sourceRef"
$sqlName = if ($ActivitiesOnly) { 'lab-ltg-activities-export-readonly.sql' } else { 'r5-curricular-source-export-readonly.sql' }
$sqlPath = Join-Path $PSScriptRoot "..\..\docs\sql\$sqlName"
$sqlPath = [IO.Path]::GetFullPath($sqlPath)

if (-not (Test-Path -LiteralPath $PsqlPath -PathType Leaf)) { throw 'PSQL_NOT_FOUND' }
if (-not (Test-Path -LiteralPath $sqlPath -PathType Leaf)) { throw 'EXPORT_SQL_NOT_FOUND' }
if (-not (Test-Path -LiteralPath $CaFile -PathType Leaf)) { throw 'SOURCE_CA_NOT_FOUND' }
if ([IO.Path]::GetFullPath($OutputPath) -match '\.(env|log)$') { throw 'UNSAFE_OUTPUT_EXTENSION' }

$direct = ($HostName -eq $sourceDirectHost -and $UserName -eq 'postgres')
$pooler = ($HostName -match '^[a-z0-9-]+\.pooler\.supabase\.com$' -and $UserName -eq $sourcePoolerUser)
if (-not ($direct -or $pooler)) { throw 'SOURCE_DESTINATION_IDENTITY_MISMATCH' }
if ($Port -ne 5432) { throw 'SOURCE_PORT_NOT_ALLOWED' }
if (Test-Path -LiteralPath $OutputPath) { throw 'OUTPUT_ALREADY_EXISTS' }

try {
    $null = [Security.Cryptography.X509Certificates.X509Certificate2]::new([IO.Path]::GetFullPath($CaFile))
} catch { throw 'SOURCE_CA_INVALID' }

$outputFull = [IO.Path]::GetFullPath($OutputPath)
$parent = Split-Path -Parent $outputFull
if (-not (Test-Path -LiteralPath $parent -PathType Container)) { throw 'OUTPUT_DIRECTORY_MISSING' }
$temporary = Join-Path $parent ('.catalog-export-' + [guid]::NewGuid().ToString('N') + '.tmp')
$oldSslMode = $env:PGSSLMODE
$oldRootCert = $env:PGSSLROOTCERT
$oldEncoding = $env:PGCLIENTENCODING
$oldHostAddress = $env:PGHOSTADDR
try {
    $env:PGSSLMODE = 'verify-full'
    $env:PGSSLROOTCERT = [IO.Path]::GetFullPath($CaFile)
    $env:PGCLIENTENCODING = 'UTF8'
    Remove-Item Env:PGHOSTADDR -ErrorAction SilentlyContinue
    & $PsqlPath -X -q -h $HostName -p $Port -U $UserName -d postgres -W -v ON_ERROR_STOP=1 -A -t -f $sqlPath -o $temporary
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0 -or -not (Test-Path -LiteralPath $temporary -PathType Leaf)) { throw 'READONLY_EXPORT_CONNECTION_OR_QUERY_FAILED' }
    if ($ActivitiesOnly) {
        & node (Join-Path $PSScriptRoot 'verify-ltg-export.mjs') $temporary $outputFull
        if ($LASTEXITCODE -ne 0) { throw 'LTG_SOURCE_VERIFICATION_FAILED' }
        return
    }
    $catalog = Get-Content -LiteralPath $temporary -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($catalog.format -ne 'MULTIPLAN-CURRICULAR-CATALOG-V1' -or $catalog.source_project_ref -ne $sourceRef) { throw 'SOURCE_EXPORT_IDENTITY_MISMATCH' }
    $expected = @{ pda=1333; pda_metadata=1333; projects_ltg=427; project_pda=1418 }
    foreach ($name in $expected.Keys) {
        if (@($catalog.tables.$name).Count -ne $expected[$name] -or [int]$catalog.counts.$name -ne $expected[$name]) { throw "SOURCE_EXPORT_COUNT_MISMATCH:$name" }
    }
    Move-Item -LiteralPath $temporary -Destination $outputFull
    Write-Output 'SOURCE_EXPORT_PASS: counts and project target verified; SHA-256 validation follows with verify-and-build-r5-catalog.mjs.'
} finally {
    if ($oldSslMode) { $env:PGSSLMODE = $oldSslMode } else { Remove-Item Env:PGSSLMODE -ErrorAction SilentlyContinue }
    if ($oldRootCert) { $env:PGSSLROOTCERT = $oldRootCert } else { Remove-Item Env:PGSSLROOTCERT -ErrorAction SilentlyContinue }
    if ($oldEncoding) { $env:PGCLIENTENCODING = $oldEncoding } else { Remove-Item Env:PGCLIENTENCODING -ErrorAction SilentlyContinue }
    if ($oldHostAddress) { $env:PGHOSTADDR = $oldHostAddress } else { Remove-Item Env:PGHOSTADDR -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
}
