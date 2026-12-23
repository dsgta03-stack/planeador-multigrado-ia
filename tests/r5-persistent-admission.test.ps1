# Offline only. Execute the actual command with in-memory transport and no DPAPI.
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$source=Join-Path $root 'scripts/stage7-r5/Set-LabR5PersistentMode.ps1'
$management=Join-Path $root 'scripts/stage7-r5/Invoke-R5ManagementWindow.ps1'
$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($source,[ref]$null,[ref]$errors)
if ($errors.Count) { throw 'SCRIPT_PARSE_FAILED' }
$lib=[Management.Automation.Language.Parser]::ParseFile($management,[ref]$null,[ref]$errors)
if ($errors.Count) { throw 'LIBRARY_PARSE_FAILED' }
foreach($name in @('Assert-R5ClosedAdmission','Get-R5Sha256Hex')){
 $func=$lib.Find({param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -eq $name},$true)
 . ([scriptblock]::Create($func.Extent.Text))
}
# Keep all validation/dispatch logic. Remove only the real library and working-directory setup.
$raw=$ast.Extent.Text
$start=$raw.IndexOf('$repoRoot =')
$end=$raw.IndexOf('$modeCount =')
$raw=$raw.Remove($start,$end-$start)
$libraryLine='. .\scripts\stage7-r5\Invoke-R5ManagementWindow.ps1 -LibraryOnly'
if(!$raw.Contains($libraryLine)){throw 'FIXTURE_LIBRARY_BOUNDARY_CHANGED'}
$run=[scriptblock]::Create($raw.Replace($libraryLine,''))
$script:R5ActivationGates=@('MULTIPLAN_PLAN_RUN_INITIALIZATION_ENABLED','MULTIPLAN_R5_LAB_INITIALIZER_RELEASE','MULTIPLAN_STAGE7_R5_CANONICAL_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_HARNESS_ENABLED','MULTIPLAN_STAGE7_CHECKPOINT_ACK_LOSS_PROBE_ENABLED')
$script:R5InvalidTemporaryNames=@('MULTIPLAN_PLAN_RUN_TEST_USER_ID')
$script:R5CanonicalName='MULTIPLAN_STAGE7_CANONICAL_CODE_VERSION'
$script:R5JournalPath='TestDrive-fixture-journal'
$script:R5BackupPath='TestDrive-fixture-backup'
function Get-R5CredentialRouting { @{write_file='fixture'} }
function Resolve-R5ManagedTokenFile { 'fixture' }
function Read-R5ManagementToken { 'offline' }
function Invoke-WebRequest { throw 'NETWORK_FORBIDDEN' }
function Invoke-RestMethod { throw 'NETWORK_FORBIDDEN' }
function node { 'b'*64 }
function Get-R5RemoteSecrets { return $script:remote.Clone() }
function Invoke-R5ManagementApi($Method,$Path,$Body){
 if($Method -ne 'POST' -or $Path -cne '/v1/projects/uttzuegoegquowakyfoh/secrets'){throw 'TARGET_CHANGED'}
 $script:writes++
 foreach($item in (ConvertFrom-Json $Body)){
  if($item.name -eq $script:R5CanonicalName){throw 'CODE_MUTATION'}
  if($item.name -in $script:R5ActivationGates -and $item.value -eq '1' -and !$script:remote.ContainsKey('MULTIPLAN_R5_LAB_ALLOWED_USERS')){throw 'SCOPE_REQUIRED_FIRST'}
  $script:remote[$item.name]=Get-R5Sha256Hex $item.value
 }
 if($script:lost -and $script:writes -eq 2){throw 'SIMULATED_ACK_LOSS'}
 return @{Status=201}
}
function Reset-OfflineFixture {
 $script:lost=$false
 $script:writes=0
 $script:remote=@{}
 foreach($key in $script:R5ActivationGates){$script:remote[$key]=Get-R5Sha256Hex '0'}
 $script:remote[$script:R5CanonicalName]=Get-R5Sha256Hex ('b'*64)
}
function Assert-Blocked($expected,$who){
 try{ & $run -Enable -AllowedUsers $who; throw 'EXPECTED_FAILURE' }
 catch{ if($_.Exception.Message -ne $expected){throw} }
}
$id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
Reset-OfflineFixture
Assert-Blocked 'R5_EXPLICIT_LAB_OWNERS_REQUIRED' ''
Assert-Blocked 'R5_EXPLICIT_LAB_OWNERS_REQUIRED' ($id+',bad')
$script:remote[$script:R5CanonicalName]='b'*64
Assert-Blocked 'R5_CODE_ADMISSION_REQUIRED' $id
if($script:writes){throw 'UNSAFE_WRITE'}
Reset-OfflineFixture
$script:remote['MULTIPLAN_PLAN_RUN_TEST_USER_ID']='existing'
Assert-Blocked 'R5_BASELINE_TEMPORARY_ADMISSION_PRESENT' $id
if($script:writes){throw 'TEMPORARY_OVERWRITE'}
Reset-OfflineFixture
$script:lost=$true
Assert-Blocked 'R5_PERSISTENT_ENABLE_FAILED_VERIFIED_CLOSED' $id
Assert-R5ClosedAdmission $script:remote
if($script:writes -ne 3){throw 'MISSING_CLOSE'}
Reset-OfflineFixture
& $run -Enable -AllowedUsers $id
if($script:writes -ne 2 -or $script:remote[$script:R5ActivationGates[-1]] -cne (Get-R5Sha256Hex '0')){throw 'ACK_LOSS_OR_WRITES'}
& $run -Disable
Assert-R5ClosedAdmission $script:remote
Write-Output ('OFFLINE_PERSISTENT_ADMISSION=PASS;POWERSHELL='+$PSVersionTable.PSVersion)
