$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../scripts/stage7-r5/Invoke-R5ManagementWindow.ps1') -LibraryOnly
$script:R5ProfileHome=Join-Path ([IO.Path]::GetTempPath()) ('r5-version-fixture-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $script:R5ProfileHome
$script:R5JournalPath=Join-Path $script:R5ProfileHome 'admission.dpapi'
$script:versionsJson='{"canonical_store":"POSTGRES_CANONICAL_V1"}'
$script:codeVersion='a'*64
$script:R5ManagedAdmission=$true
$script:R5WindowMode=$true
$script:R5CandidateVersionAdmission=$true
$run='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
$closed=[ordered]@{}
$original=@{ unrelated='synthetic-unchanged' }
foreach($name in $script:R5ActivationGates){$closed[$name]='0';$original[$name]=Get-R5Sha256Hex '0'}
foreach($name in $script:R5InvalidTemporaryNames){$closed[$name]='fixture-'+$name}
$closed.MULTIPLAN_PLAN_RUN_TEST_RUN_ID=$run
$original[$script:R5VersionsName]=Get-R5Sha256Hex $script:versionsJson
$original[$script:R5CanonicalName]=Get-R5Sha256Hex $script:R5ApprovedCanonicalVersion
$stateFile=Join-Path $script:R5ProfileHome 'synthetic.env'
[IO.File]::WriteAllLines($stateFile,[string[]]@($closed.Keys|ForEach-Object {$_+'='+$closed[$_]}))
function Get-R5RemoteSecrets { return $script:mock.Clone() }
function Invoke-R5AdmissionDatabaseRead([string]$Query,[string]$AdmissionRunId,[string]$ResumeCodeVersion) {
  if (!$Query.Contains($run) -or !$Query.Contains('lease_until')) { throw 'TEST_SCOPE_QUERY' }
  if ($ResumeCodeVersion) {
    if (!$Query.Contains($ResumeCodeVersion) -or !$Query.Contains("validation'='INCOMPLETE")) { throw 'TEST_RESUME_QUERY' }
    return [pscustomobject]@{
      full_visibility=$true
      run_generating=$script:resumeGenerating
      context_matches_candidate=$script:resumeVersionMatches
      attempt_unfinished=$script:resumeUnfinished
      no_active_lease=$script:resumeNoLease
      has_sealed_incomplete_stage=$script:resumeSealedIncomplete
    }
  }
  return [pscustomobject]@{run_unused=$script:fresh;no_active_lease=$true}
}
function Invoke-R5ManagementApi([string]$Method,[string]$Path,[string]$Body) {
  if($Path -cne '/v1/projects/uttzuegoegquowakyfoh/secrets'){throw 'TEST_WRONG_TARGET'}
  $script:writes++
  $items=ConvertFrom-Json -InputObject $Body
  if($Method -ceq 'POST'){
    foreach($item in $items){
      if ($item.name -eq $script:R5VersionsName -or $item.name -eq 'unrelated') {throw 'TEST_WRONG_WRITE'}
      if ($item.name -eq $script:R5CanonicalName -and @($script:R5ActivationGates|Where-Object {$script:mock[$_] -cne (Get-R5Sha256Hex '0')}).Count) {throw 'TEST_GATE_OPEN_DURING_VERSION_WRITE'}
      $script:mock[$item.name]=Get-R5Sha256Hex $item.value
    }
    if($script:lostAck){$script:lostAck=$false;throw 'TEST_ACK_LOST_AFTER_COMMIT'}
  } elseif($Method -ceq 'DELETE') {
    foreach($name in $items){if($name -notin $script:R5InvalidTemporaryNames){throw 'TEST_DELETE_OUTSIDE_ADMISSION'};$script:mock.Remove($name)}
  } else {throw 'TEST_METHOD'}
  return [pscustomobject]@{Status=200}
}
function Assert-Throws([scriptblock]$Action,[string]$Code){
  try {& $Action;throw 'TEST_EXPECTED_REJECTION'} catch {if($_.Exception.Message -cne $Code){throw}}
}
function Reset-State {
  $script:mock=$original.Clone()
  $script:lostAck=$false
  $script:writes=0
  $script:fresh=$true
  $script:R5ResumeCandidateRunId=''
  $script:resumeGenerating=$true
  $script:resumeVersionMatches=$true
  $script:resumeUnfinished=$true
  $script:resumeNoLease=$true
  $script:resumeSealedIncomplete=$false
}
$setArgs=[string[]]@('secrets','set','--project-ref=uttzuegoegquowakyfoh',('--env-file='+$stateFile))
try {
  foreach ($conflict in @((Get-R5Sha256Hex '1'),(Get-R5Sha256Hex 'unknown'))) {
    Reset-State
    $script:mock['MULTIPLAN_R5_PERSISTENT_LAB_MODE']=$conflict
    Assert-Throws {Invoke-R5ManagementAdapter -Arguments $setArgs} 'R5_ADMISSION_PERSISTENT_SCOPE_CONFLICT'
    if($script:writes -or (Test-Path -LiteralPath $script:R5JournalPath)){throw 'TEST_MIXED_SCOPE_MUTATED'}
  }
  'OVERLAPPING_PERSISTENT_SCOPE_DENIED=PASS'
  Reset-State
  $script:fresh=$false
  Assert-Throws {Invoke-R5ManagementAdapter -Arguments $setArgs} 'R5_ADMISSION_RUN_OR_LEASE_CONFLICT'
  if($script:writes -or (Test-Path -LiteralPath $script:R5JournalPath)){throw 'TEST_HISTORICAL_MUTATION'}
  'HISTORICAL_UUID_REJECTED_BEFORE_JOURNAL_OR_WRITES=PASS'
  foreach($loseAck in @($false,$true)){
    Reset-State
    $script:lostAck=$loseAck
    if($loseAck){Assert-Throws {Invoke-R5ManagementAdapter -Arguments $setArgs} 'TEST_ACK_LOST_AFTER_COMMIT'}
    else {$null=Invoke-R5ManagementAdapter -Arguments $setArgs}
    $journal=Read-R5AdmissionJournal
    if($journal.code_transition.original -cne $script:R5ApprovedCanonicalVersion -or
       $journal.temporary.MULTIPLAN_PLAN_RUN_TEST_RUN_ID -cne (Get-R5Sha256Hex $run) -or
       $script:mock[$script:R5CanonicalName] -cne (Get-R5Sha256Hex $script:codeVersion)){throw 'TEST_BAD_STAGE'}
    $script:mock[$script:R5ActivationGates[0]]=Get-R5Sha256Hex '1'
    Restore-R5ManagedAdmission
    $null=Assert-R5SameSecretInventory -Before $original -After $script:mock
    $mutations=$script:writes
    Restore-R5ManagedAdmission
    if($script:writes -ne $mutations -or (Test-Path -LiteralPath $script:R5JournalPath)){throw 'TEST_NON_IDEMPOTENT'}
    'DPAPI_EXACT_RESTORE_ACK_LOST_'+$loseAck+'=PASS'
  }
  Reset-State
  $null=Invoke-R5ManagementAdapter -Arguments $setArgs
  $mutations=$script:writes
  $script:mock[$script:R5CanonicalName]=Get-R5Sha256Hex ('b'*64)
  Assert-Throws {Restore-R5ManagedAdmission} 'R5_ADMISSION_PINNED_VERSIONS_DRIFT'
  if($script:writes -ne $mutations -or !(Test-Path -LiteralPath $script:R5JournalPath)){throw 'TEST_FOREIGN_DRIFT_MUTATED'}
  'FOREIGN_CHANGE_REFUSED_JOURNAL_RETAINED=PASS'
  Remove-Item -LiteralPath $script:R5JournalPath -Force

  Reset-State
  $script:R5ResumeCandidateRunId=$run
  $script:resumeSealedIncomplete=$true
  Assert-Throws {Invoke-R5ManagementAdapter -Arguments $setArgs} 'R5_ADMISSION_RESUME_SEALED_INCOMPLETE'
  if($script:writes -or (Test-Path -LiteralPath $script:R5JournalPath)){throw 'TEST_SEALED_INCOMPLETE_MUTATED'}
  'RESUME_SEALED_INCOMPLETE_REJECTED=PASS'

  Reset-State
  $script:R5ResumeCandidateRunId=$run
  $script:resumeVersionMatches=$false
  Assert-Throws {Invoke-R5ManagementAdapter -Arguments $setArgs} 'R5_ADMISSION_RESUME_VERSION_MISMATCH'
  if($script:writes -or (Test-Path -LiteralPath $script:R5JournalPath)){throw 'TEST_RESUME_VERSION_MUTATED'}
  'RESUME_VERSION_MISMATCH_REJECTED=PASS'

  Reset-State
  $script:R5ResumeCandidateRunId=$run
  $null=Invoke-R5ManagementAdapter -Arguments $setArgs
  $journal=Read-R5AdmissionJournal
  if($journal.code_transition.candidate -cne $script:codeVersion -or $script:mock[$script:R5CanonicalName] -cne (Get-R5Sha256Hex $script:codeVersion)){throw 'TEST_RESUME_BAD_STAGE'}
  Restore-R5ManagedAdmission
  $null=Assert-R5SameSecretInventory -Before $original -After $script:mock
  'RESUME_COMPATIBLE_CANDIDATE_RUN=PASS'
}finally{
  foreach($item in Get-ChildItem -LiteralPath $script:R5ProfileHome -File){Remove-Item -LiteralPath $item.FullName}
  Remove-Item -LiteralPath $script:R5ProfileHome
}
