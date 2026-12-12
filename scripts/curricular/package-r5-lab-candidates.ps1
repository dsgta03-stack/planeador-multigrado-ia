[CmdletBinding()]
param([switch] $ReviewOnly, [string] $OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$artifactRoot = if ($OutputDirectory) { (Resolve-Path -LiteralPath $OutputDirectory).Path } else { Join-Path $root 'artifacts' }
$projectRef = 'uttzuegoegquowakyfoh'
$tempRoot = Join-Path $env:TEMP ('multiplan-r5-review-packages-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot | Out-Null

function Get-Sha256([string] $Path) {
  (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-RelativePath([string] $Base, [string] $Path) {
  $prefix = [IO.Path]::GetFullPath($Base).TrimEnd('\','/') + '\'
  $fullPath = [IO.Path]::GetFullPath($Path)
  if (-not $fullPath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'PACKAGE_PATH_ESCAPES_STAGE' }
  $fullPath.Substring($prefix.Length).Replace('\','/')
}

function Copy-IntoPackage([string] $Source, [string] $Stage, [string] $Relative) {
  $sourcePath = Join-Path $root $Source
  if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) { throw "PACKAGE_INPUT_MISSING:$Source" }
  $destination = Join-Path $Stage $Relative
  $parent = Split-Path -Parent $destination
  if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
  Copy-Item -LiteralPath $sourcePath -Destination $destination
}

function Write-Utf8([string] $Path, [string] $Content) {
  $parent = Split-Path -Parent $Path
  if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
  [IO.File]::WriteAllText($Path, $Content, [Text.UTF8Encoding]::new($false))
}

function Add-PackageManifest([string] $Stage, [System.Collections.IDictionary] $Metadata) {
  $files = @(Get-ChildItem -LiteralPath $Stage -Recurse -File | Sort-Object FullName | ForEach-Object {
    $relative = Get-RelativePath $Stage $_.FullName
    [ordered]@{ path = $relative; bytes = $_.Length; sha256 = (Get-Sha256 $_.FullName) }
  })
  $manifest = [ordered]@{}
  foreach ($key in $Metadata.Keys) { $manifest[$key] = $Metadata[$key] }
  $manifest['files'] = $files
  Write-Utf8 (Join-Path $Stage 'DEPLOY-MANIFEST.json') (($manifest | ConvertTo-Json -Depth 20) + "`n")
}

function Compress-And-Verify([string] $Stage, [string] $ZipPath) {
  if (Test-Path -LiteralPath $ZipPath) { throw "PACKAGE_OUTPUT_EXISTS:$ZipPath" }
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [IO.Compression.ZipFile]::Open($ZipPath, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($file in Get-ChildItem -LiteralPath $Stage -Recurse -File) {
      $relative = Get-RelativePath $Stage $file.FullName
      $entry = $archive.CreateEntry($relative, [IO.Compression.CompressionLevel]::Optimal)
      $input = [IO.File]::OpenRead($file.FullName)
      $output = $entry.Open()
      try { $input.CopyTo($output) } finally { $output.Dispose(); $input.Dispose() }
    }
  } finally { $archive.Dispose() }
  $archive = [IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    $manifestEntry = $archive.GetEntry('DEPLOY-MANIFEST.json')
    if (-not $manifestEntry) { throw 'PACKAGE_MANIFEST_MISSING_FROM_ZIP' }
    $reader = [IO.StreamReader]::new($manifestEntry.Open())
    try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    foreach ($file in $manifest.files) {
      $entry = $archive.GetEntry([string]$file.path)
      if (-not $entry) { throw "PACKAGE_ENTRY_MISSING:$($file.path)" }
      $stream = $entry.Open()
      try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $actual = ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-','').ToLowerInvariant() } finally { $sha.Dispose() }
      } finally { $stream.Dispose() }
      if ($actual -ne [string]$file.sha256) { throw "PACKAGE_ENTRY_HASH_MISMATCH:$($file.path)" }
    }
    $entries = @($archive.Entries | ForEach-Object FullName)
    if ($entries.Count -ne ($manifest.files.Count + 1)) { throw 'PACKAGE_UNDECLARED_ENTRY_PRESENT' }
  } finally { $archive.Dispose() }
  [ordered]@{ path = $ZipPath; sha256 = (Get-Sha256 $ZipPath); entries = $entries.Count; manifest_files = $manifest.files.Count }
}

function New-EdgePackage([string] $Name, [string[]] $ExtraSources, [string[]] $RequiredSecrets, [string[]] $SqlPrerequisites, [string] $ZipName) {
  $stage = Join-Path $tempRoot $Name
  New-Item -ItemType Directory -Path $stage | Out-Null
  $sourceFolder = "supabase/functions/$Name"
  foreach ($file in @('index.ts','deno.json','deno.lock') + $ExtraSources) {
    Copy-IntoPackage "$sourceFolder/$file" $stage "$sourceFolder/$file"
  }
  Copy-IntoPackage 'supabase/functions/_shared/curricular-lab-auth.mjs' $stage 'supabase/functions/_shared/curricular-lab-auth.mjs'
  if ($Name -eq 'plan-review-pedagogical-context-v1') {
    foreach ($dependency in @('supabase/functions/persist-final-plan-snapshot-v1/contract.mjs','supabase/functions/_shared/plan-run-binding.mjs')) {
      Copy-IntoPackage $dependency $stage $dependency
    }
  }
  $config = "[functions.$Name]`nverify_jwt = true`n"
  Write-Utf8 (Join-Path $stage 'supabase/config.toml') $config
  $readme = @"
# $Name — paquete de revisión LAB

Destino único: proyecto $projectRef (uttzuegoegquowakyfoh). El config incluido conserva verify_jwt=true.

## Archivos y contratos

El manifiesto enumera cada archivo y su SHA-256. No contiene credenciales. Los imports `npm:`/`jsr:` están fijados por `deno.lock` y el helper local valida la URL exacta de LAB, llama `auth.getUser` con el JWT docente y construye un cliente con RLS.

Variables requeridas (solo nombres): `$($RequiredSecrets -join ', ')`.

Prerequisitos: `$($SqlPrerequisites -join '; ')`.

## Secuencia posterior, previa autorización separada

1. Confirmar proyecto `uttzuegoegquowakyfoh`, secretos por nombre y preflight SQL correspondiente.
2. Para sustituir una función activa, guardar primero su versión remota y hashes; función nueva, registrar que no existía.
3. Extraer el ZIP en una copia de revisión con estructura `supabase/` y desplegar únicamente `$Name` a ese project ref, conservando `verify_jwt=true`.
4. Probar Auth A/B, RLS y contratos sin escribir datos curriculares; revertir exclusivamente esta función si falla.

El ZIP no habilita banderas R5, no cambia RLS ni contiene una clave service_role.
"@
  Write-Utf8 (Join-Path $stage 'README-DEPLOY.md') $readme
  Add-PackageManifest $stage ([ordered]@{
    format = 'MULTIPLAN-LAB-EDGE-CANDIDATE-V1'
    target_project_ref = $projectRef
    function_name = $Name
    verify_jwt = $true
    required_secret_names = $RequiredSecrets
    external_dependencies = @('jsr:@supabase/functions-js/edge-runtime.d.ts','npm:@supabase/supabase-js@2.57.4')
    sql_prerequisites = $SqlPrerequisites
    deployment_changes_r5_flags = $false
    secret_values_included = $false
  })
  return Compress-And-Verify $stage (Join-Path $artifactRoot $ZipName)
}

try {
  $results = @()
  $authSecrets = @('SUPABASE_URL (exact LAB URL)','SUPABASE_ANON_KEY or SUPABASE_PUBLISHABLE_KEY','R5_LAB_WEB_ORIGIN','Multiplan')
  if ($ReviewOnly) {
    New-EdgePackage -Name 'plan-review-pedagogical-context-v1' -ExtraSources @('handler.ts','review-core.mjs') -RequiredSecrets $authSecrets -SqlPrerequisites @('Owned final plan snapshot with matching hash read by teacher JWT through RLS', 'Verified PDA available through the same JWT') -ZipName 'r5-lab-review-pedagogical-context-20261210.zip' | ConvertTo-Json -Depth 8
    return
  }
  $results += New-EdgePackage -Name 'recommend-methodology-v1' -ExtraSources @('methodology-core.mjs') -RequiredSecrets $authSecrets -SqlPrerequisites @('No database RPC; Auth JWT and exact LAB helper required') -ZipName 'r5-lab-recommend-methodology-v1-final-20261203.zip'
  $results += New-EdgePackage -Name 'generate-teaching-material-lab' -ExtraSources @() -RequiredSecrets $authSecrets -SqlPrerequisites @('public.pda SELECT via authenticated JWT + RLS; active/verified rows') -ZipName 'r5-lab-generate-teaching-material-final-20261203.zip'
  $results += New-EdgePackage -Name 'evaluate-pda-gemini-lab' -ExtraSources @() -RequiredSecrets $authSecrets -SqlPrerequisites @('public.pda + pda_metadata + projects_ltg + project_pda via RLS; authenticated EXECUTE on evaluate_pda_relevance_lab_v5 and existing projects_for_pda') -ZipName 'r5-lab-evaluate-pda-gemini-v5-final-20261203.zip'

  $catalogStage = Join-Path $tempRoot 'curricular-restore'
  New-Item -ItemType Directory -Path $catalogStage | Out-Null
  $dataSource = Join-Path $root 'recovery/curricular-source/data'
  if (-not (Test-Path -LiteralPath (Join-Path $dataSource 'manifest.json'))) { throw 'CURRICULAR_SOURCE_MANIFEST_MISSING' }
  New-Item -ItemType Directory -Path (Join-Path $catalogStage 'source') -Force | Out-Null
  Copy-Item -LiteralPath $dataSource -Destination (Join-Path $catalogStage 'source/curricular-data') -Recurse
  Copy-IntoPackage 'artifacts/r5-curricular-lab-pda-metadata-v1-proposed.sql' $catalogStage 'migrations/001-pda-metadata-schema.sql'
  Copy-IntoPackage 'artifacts/r5-curricular-lab-import-20261203-v5.sql' $catalogStage 'migrations/002-catalog-import-v5.sql'
  Copy-IntoPackage 'artifacts/r5-curricular-lab-import-20261203-v5.manifest.json' $catalogStage 'source/import-v5.manifest.json'
  Copy-IntoPackage 'artifacts/r5-curricular-lab-search-v1-proposed.sql' $catalogStage 'migrations/003-versioned-search-rpc-v1.sql'
  Copy-IntoPackage 'artifacts/r5-curricular-lab-search-v1-rollback.sql' $catalogStage 'rollback/003-versioned-search-rpc-v1.sql'
  Copy-IntoPackage 'docs/sql/r5-curricular-lab-search-postinstall-readonly.sql' $catalogStage 'verification/postinstall-readonly.sql'
  $catalogReadme = @'
# Catálogo curricular completo y búsqueda avanzada — candidato local LAB

Target exacto: `uttzuegoegquowakyfoh`. Este paquete está preparado, no instalado.

## Contenido/procedencia

`source/curricular-data/manifest.json` y 28 shards JSON representan la exportación de solo lectura: 1,333 PDA, 1,333 metadatos derivados, 427 proyectos y 1,418 relaciones. El import SQL v5 y su manifiesto validan conteos, IDs, referencias y hash del catálogo. Los campos oficiales `content_official` y `pda_official` permanecen separados; `pda_metadata` es derivado y lleva `metadata_origin`/`metadata_version`, no sustituye el texto oficial.

## Orden de preparación para una futura instalación, solo tras autorización

1. Obtener backup LAB verificable y confirmar que sus 8 PDA/1 proyecto/8 relaciones coinciden con el preimport snapshot y que `pda_metadata` está ausente.
2. Aplicar `001-pda-metadata-schema.sql` en una sesión conectada únicamente a LAB, con `multiplan.target_project_ref=uttzuegoegquowakyfoh` en esa misma sesión.
3. Ejecutar `002-catalog-import-v5.sql` una sola vez en LAB en sesión con el mismo marcador. El SQL es transaccional, idempotente y aborta si el estado inicial difiere; `pda.fts` puede ser GENERATED o una columna ordinaria, pero debe terminar poblada con el hash/vector esperado.
4. Ejecutar `003-versioned-search-rpc-v1.sql` en LAB con el marcador. Crea helper RPC ausentes y una nueva `evaluate_pda_relevance_lab_v5`; no reemplaza v4 ni `projects_for_pda`. Solo `authenticated` recibe EXECUTE para helpers nuevos y RLS aplica SELECT.
5. Ejecutar `verification/postinstall-readonly.sql` y conservar resultados agregados, políticas, ACL, FTS, y funciones.
6. Después, y solo mediante autorización separada, desplegar el candidato evaluator empaquetado aquí con `verify_jwt=true`.

El preflight de la RPC exige exactamente esos conteos, cobertura de grados 1–6, vectores FTS consistentes, RLS/ACL de lectura compatibles y funciones existentes SECURITY INVOKER. Si algo difiere, no aplicar ni reparar a ciegas.

## Reversión

`rollback/003-versioned-search-rpc-v1.sql` elimina únicamente las cuatro RPC nuevas con `RESTRICT`; no borra catálogo, metadatos ni objetos R5. Si una función tiene dependencias no previstas, el rollback aborta. La tabla y los datos curriculares se conservan para no afectar intentos R5; su retiro manual requiere una revisión posterior de dependencias y backup, no forma parte de esta reversión.

No ejecutar este paquete contra producción. No contiene claves, contraseñas ni valores secretos.
'@
  Write-Utf8 (Join-Path $catalogStage 'README-REVIEW.md') $catalogReadme
  Add-PackageManifest $catalogStage ([ordered]@{
    format = 'MULTIPLAN-LAB-CURRICULAR-RESTORE-CANDIDATE-V1'
    target_project_ref = $projectRef
    source_project_ref = 'dvcrwzxznuqongutnifn'
    source_read_only = $true
    target_applied = $false
    expected_rows = [ordered]@{ pda = 1333; pda_metadata = 1333; projects_ltg = 427; project_pda = 1418 }
    migrations = @('001-pda-metadata-schema.sql','002-catalog-import-v5.sql','003-versioned-search-rpc-v1.sql')
    rollback = 'Only removes the four additive search RPCs; preserves catalog rows, metadata and R5 objects.'
    r5_flags_changed = $false
    secret_values_included = $false
  })
  $results += Compress-And-Verify $catalogStage (Join-Path $artifactRoot 'r5-lab-curricular-full-restore-search-v1-final-20261203.zip')
  $results | ConvertTo-Json -Depth 8
} finally {
  $resolvedTemp = [IO.Path]::GetFullPath($tempRoot)
  $resolvedBase = [IO.Path]::GetFullPath($env:TEMP)
  if ($resolvedTemp.StartsWith($resolvedBase, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path -Leaf $resolvedTemp).StartsWith('multiplan-r5-review-packages-')) {
    Remove-Item -LiteralPath $resolvedTemp -Recurse -Force -ErrorAction SilentlyContinue
  }
}
