[CmdletBinding()]
param([switch]$PromptForReadToken,[string]$EdgeEvidenceFile,[switch]$RequireMatch,[switch]$EdgeOnly,[switch]$RequireWindowScope)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Invoke-R5ManagementWindow.ps1') -LibraryOnly

if($script:R5ProjectRef -cne 'uttzuegoegquowakyfoh'){
  throw 'R5_MGMT_TARGET_PIN_FAILED'
}
function Compare-R5EdgeEvidence([string]$EvidenceFile,[switch]$RequireWindowScope){
  $root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
  $normalize={param($value) ([string]$value).TrimStart([char]0xfeff).Replace(([string][char]13+[char]10),[string][char]10)}
  $evidence=( [IO.File]::ReadAllText($EvidenceFile,[Text.UTF8Encoding]::new($false,$true)) | ConvertFrom-Json )
  if($evidence.project_ref -cne $script:R5ProjectRef){throw 'R5_RELEASE_EVIDENCE_WRONG_PROJECT'}
  $required=@('initialize-plan-run-v1','multiplan-stage7-worker-canonical-r5-lab',
    'multiplan-stage7-checkpoint-harness-r5-lab','plan-project-blueprint-v1-shadow','persist-final-plan-snapshot-v1')
  return @(foreach($slug in $required){
    $item=@($evidence.functions | Where-Object {$_.slug -ceq $slug})
    if($item.Count -ne 1 -or $item[0].status -cne 'ACTIVE' -or $item[0].verify_jwt -isnot [bool] -or !$item[0].verify_jwt -or
      $item[0].ezbr_sha256 -cnotmatch '^[a-f0-9]{64}$' -or !@($item[0].files).Count){
      throw 'R5_RELEASE_EVIDENCE_INCOMPLETE'
    }
    $seen=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $initializerProjection=$false
    $different=@(foreach($file in $item[0].files){
      $name=[string]$file.name
      $parts=$name -split '/'
      if($name -cnotmatch '^[a-zA-Z0-9_.-]+(/[a-zA-Z0-9_.-]+)*$' -or $parts -contains '.' -or $parts -contains '..'){
        throw 'R5_RELEASE_EVIDENCE_PATH_DENIED'
      }
      $path=if($name.StartsWith('supabase/functions/')){$name}
      elseif($name.StartsWith('functions/')){'supabase/'+$name}
      else{'supabase/functions/'+$slug+'/'+$name}
      if(!$seen.Add($path) -or [string]::IsNullOrWhiteSpace($file.content)){throw 'R5_RELEASE_EVIDENCE_INVALID_FILE'}
      $local=Join-Path $root $path
      if(!(Test-Path -LiteralPath $local -PathType Leaf)){$path;continue}
      $left=& $normalize ([IO.File]::ReadAllText($local))
      $right=& $normalize $file.content
      if($left -ceq $right){continue}
      if($slug -ceq 'initialize-plan-run-v1' -and $item[0].version -ge 180 -and
          $path -ceq 'supabase/functions/initialize-plan-run-v1/contract.mjs' -and
          $item[0].ezbr_sha256 -in @('9a10703bba0ec1bf97bd5e2bcc805439534a39815b4875b3d4a422a53a617c3f','d0b65fd96ddb4aaf6ea94f552457c3242a2a60e2e89f971c3097bade88570b39') -and
          (Get-R5Sha256Hex $left) -ceq '2015b865ac32aee8078c9692f32bf067931608c874922b505b21062c36bee9ed' -and
          (Get-R5Sha256Hex $right) -ceq '62500431c81bc0babddca2317ee74a365acf5f5372109db5a022e2d09fe66355' -and
          (Get-R5Sha256Hex (& $normalize ([IO.File]::ReadAllText((Join-Path $root 'supabase/functions/_shared/plan-run-binding.mjs'))))) -ceq 'f247aa1c4d71568e463fa4f4251048f1b952c648aa6de91f91f8ef022051187f'){
        $initializerProjection=$true
        continue
      }
      $path
    })
    if(!$seen.Contains("supabase/functions/$slug/index.ts")){throw 'R5_RELEASE_EVIDENCE_ENTRYPOINT_MISSING'}
    if($RequireWindowScope -and $slug -in @('multiplan-stage7-worker-canonical-r5-lab','multiplan-stage7-checkpoint-harness-r5-lab')){
      $requiredScopePaths=@('supabase/functions/_shared/r5-window-scope.mjs')
      if($slug -ceq 'multiplan-stage7-worker-canonical-r5-lab'){
        $requiredScopePaths+=@("supabase/functions/$slug/v18-adapter.mjs","supabase/functions/$slug/vendor/worker-core.mjs")
      }else{
        $requiredScopePaths+=@("supabase/functions/$slug/checkpoint-core.mjs")
      }
      $different+=@($requiredScopePaths | Where-Object {!$seen.Contains($_)})
    }
    [pscustomobject]@{initializer_projection_verified=$initializerProjection;function_name=$slug;version=$item[0].version;bundle_sha256=$item[0].ezbr_sha256;differences=$different}
  })
}


$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$expression="import {localReviewCodeVersion} from './shadow/pipeline-v1/local-review-checkpoint.mjs'; console.log(JSON.stringify({node:process.versions.node,code:localReviewCodeVersion()}));"
Push-Location -LiteralPath $root
try {
  $result=& node --input-type=module -e $expression
  if($LASTEXITCODE){throw 'R5_VERSION_DERIVATION_FAILED'}
  $runtime=ConvertFrom-Json -InputObject ($result -join '')
} finally {Pop-Location}
if($runtime.node -cne '24.19.0' -or $runtime.code -cnotmatch '^[0-9a-f]{64}$'){
  throw 'R5_VERSION_DERIVATION_UNSUPPORTED'
}

$edgeChecks=@(if($EdgeEvidenceFile){Compare-R5EdgeEvidence -EvidenceFile $EdgeEvidenceFile -RequireWindowScope:$RequireWindowScope})
if(($RequireMatch -or $EdgeOnly) -and !$EdgeEvidenceFile){throw 'R5_RELEASE_EVIDENCE_REQUIRED'}
$edgeDifferences=@($edgeChecks | Where-Object {$_.differences.Count})
if($EdgeOnly -or ($RequireMatch -and $edgeDifferences.Count)){
  $edgeChecks
  if($edgeDifferences.Count){throw 'R5_RELEASE_EDGE_CONTENT_MISMATCH'}
  return
}

$pointer=[IntPtr]::Zero
$entered=$null
try {
  if($PromptForReadToken){
    $entered=Read-Host 'Token de lectura de secretos para MULTIPLAN-LAB' -AsSecureString
    if(!$entered.Length){throw 'R5_VERSION_INSPECTION_CANCELLED'}
    $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($entered)
    $script:R5ManagementToken=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  }else{
    Get-R5SecretsManagementToken -ReadOnlyInspection
  }
  $remote=Get-R5RemoteSecrets
  Assert-R5ClosedAdmission -Remote $remote
  if(Test-Path -LiteralPath $script:R5JournalPath){throw 'R5_ADMISSION_RESTORE_PENDING'}
  if(Test-Path -LiteralPath $script:R5BackupPath){throw 'R5_MGMT_PENDING_BASELINE_REQUIRES_RESTORE'}
  $profile=Get-R5VerifiedVersionsRestoreCandidate
  $inspection=[pscustomobject]@{
    project_ref=$script:R5ProjectRef
    node=$runtime.node
    candidate_code=$runtime.code
    prior_approved_code=$script:R5ApprovedCanonicalVersion
    remote_matches_candidate=(Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$remote[$script:R5CanonicalName]) -ExpectedValue $runtime.code)
    remote_matches_prior=(Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$remote[$script:R5CanonicalName]) -ExpectedValue $script:R5ApprovedCanonicalVersion)
    remote_matches_profile_versions=(Test-R5RemoteValueMatchesExpected -RemoteValue ([string]$remote[$script:R5VersionsName]) -ExpectedValue $profile.Value)
    closed_gates=$script:R5ActivationGates.Count
    edge_checks=$edgeChecks
  }
  $inspection
  if($RequireMatch -and (!$inspection.remote_matches_candidate -or !$inspection.remote_matches_profile_versions -or
    @($edgeChecks | Where-Object {$_.differences.Count}).Count)){throw 'R5_RELEASE_ADMISSION_INCOMPATIBLE'}
}finally{
  Clear-R5ManagementToken
  if($pointer -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)}
  if($entered){$entered.Dispose()}
  $remote=$null
}
