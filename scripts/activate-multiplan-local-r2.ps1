[CmdletBinding(DefaultParameterSetName='Check')]
param(
    [Parameter(ParameterSetName='Check')][switch]$CheckOnly,
    [Parameter(Mandatory=$true,ParameterSetName='Activate')][switch]$Activate
)

# Operational launcher only. No source edits, provider calls, Git writes or rollback.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$repo='C:\Users\Sanchez O\multiplan-consolidation-r1-test'
$expectedServer=784
$expectedParent=29652
$approvedDigest='972fc8c44ca467380fd906008fedd11886b3f3b73151901ff0017d461358fbc6'
$phase='PREFLIGHT'
$oldStopped=$false
$candidate=$null
$attempts=@()
$required=@('MULTIPLAN_CERTIFIED_R2_ENDPOINT','MULTIPLAN_CERTIFIED_R2_TOKEN','MULTIPLAN_CERTIFIED_R2_IDENTITY','MULTIPLAN_CERTIFIED_R2_ENABLED','MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED')
$files=@(
    'server-consolidation-r1.mjs',
    'lib/consolidation-r1/server.mjs',
    'lib/v0124/certified-runtime.mjs',
    'lib/v0124/certified-server-route.mjs',
    'lib/v0124/generation-exclusion.mjs',
    'lib/v0125/unified-preview-server-route.mjs',
    'shadow/project-composition-v1/composition.mjs',
    'shadow/project-composition-v1/provider.mjs',
    'shadow/project-composition-v1/provider-error.mjs',
    'shadow/project-blueprint-v1/provider.mjs',
    'shadow/project-blueprint-v1/shadow.mjs',
    'shadow/project-blueprint-v1/durable-read-recovery.mjs',
    'shadow/project-blueprint-v1/grade-contribution-contract.mjs',
    'shadow/project-blueprint-v1/grade-coverage-trace.mjs',
    'shadow/project-blueprint-v1/transport-trace.mjs',
    'shadow/pipeline-v1/pipeline.mjs',
    'shadow/pipeline-v1/session-provider.mjs',
    'shadow/pipeline-v1/session-provider-split-critical.mjs',
    'shadow/pipeline-v1/critical-audit.mjs',
    'shadow/pipeline-v1/worked-applicability.mjs',
    'shadow/pipeline-v1/worked-critical-trace.mjs',
    'shadow/pipeline-v1/session-transport-trace.mjs'
)

function Fail([string]$Code) {
    $exception=New-Object System.Exception('ACTIVATION_CHECK_FAILED')
    $exception.Data['activation_code']=$Code
    throw $exception
}
function Assert-Environment {
    $present=@($required | Where-Object {
        -not [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($_,'Process'))
    }).Count
    if($present -ne 5){ Fail 'ENVIRONMENT_INCOMPLETE' }
    if($env:MULTIPLAN_CERTIFIED_R2_ENABLED -ne '1' -or $env:MULTIPLAN_CERTIFIED_R2_PROVIDER_ENABLED -ne '1'){
        Fail 'CERTIFIED_FLAGS_NOT_ENABLED'
    }
}
function Get-PortOwners {
    @(Get-NetTCPConnection -ErrorAction Stop | Where-Object {
        $_.LocalPort -eq 3000 -and $_.State -eq 'Listen'
    } | Select-Object -ExpandProperty OwningProcess -Unique)
}
function Assert-OriginalServer {
    $process=Get-CimInstance Win32_Process -Filter "ProcessId=$expectedServer" -ErrorAction Stop
    if(!$process -or $process.Name -ne 'node.exe' -or $process.ParentProcessId -ne $expectedParent -or
        $process.CommandLine -notmatch '--use-system-ca\b' -or
        $process.CommandLine -notmatch 'server-consolidation-r1\.mjs(?:"|\s|$)'){
        Fail 'SERVER_IDENTITY_MISMATCH'
    }
    $parent=Get-CimInstance Win32_Process -Filter "ProcessId=$expectedParent" -ErrorAction Stop
    if(!$parent -or $parent.Name -ne 'powershell.exe'){ Fail 'PARENT_IDENTITY_MISMATCH' }
    $owners=@(Get-PortOwners)
    if($owners.Count -ne 1 -or $owners[0] -ne $expectedServer){ Fail 'PORT_OWNER_MISMATCH' }
    return $process
}
function Invoke-NativeCheck([string]$Executable,[string[]]$Arguments,[string]$FailureCode) {
    # Capture native stderr without displaying credentials or treating diagnostic
    # stderr as failure when the native exit code is zero (Windows PowerShell 5).
    $prior=$ErrorActionPreference
    try {
        $ErrorActionPreference='Continue'
        $captured=& $Executable @Arguments 2>&1 | Out-String
        $exitCode=$LASTEXITCODE
    } finally { $ErrorActionPreference=$prior }
    if($exitCode -ne 0){ Fail $FailureCode }
    return $captured
}
function Assert-HistoricalLogs {
    foreach($log in $historical){
        try { $hash=(Get-FileHash -LiteralPath $log.Path -Algorithm SHA256 -ErrorAction Stop).Hash }
        catch { Fail 'HISTORICAL_LOG_UNREADABLE' }
        if($hash -ne $log.Hash){ Fail 'HISTORICAL_LOG_CHANGED' }
    }
    foreach($log in $activeLogs){
        # Metadata only: the server may deny read sharing and append at any time.
        # Growth is normal, not a source-integrity failure. Never hash active logs.
        try { $item=Get-Item -LiteralPath $log.Path -Force -ErrorAction Stop }
        catch { Fail 'ACTIVE_LOG_METADATA_UNAVAILABLE' }
        if($item.PSIsContainer -or $item.FullName -ine $log.Path -or
            $item.CreationTimeUtc.Ticks -ne $log.CreationTicks -or
            ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $item.Length -lt $log.InitialLength){ Fail 'ACTIVE_LOG_IDENTITY_OR_TRUNCATION_CHANGED' }
    }
}
function Assert-IdleEvidence {
    # No active-generation endpoint exists in PID 784. Manual UI confirmation is
    # mandatory; quiet logs and TCP checks are supplementary, not proof by themselves.
    try { $last=@(Get-Content -LiteralPath $currentStderr -ErrorAction Stop | Where-Object { $_.Trim().Length -gt 0 }) | Select-Object -Last 1 }
    catch { Fail 'ACTIVE_LOG_IDLE_EVIDENCE_UNREADABLE' }
    if(!$last -or !$last.StartsWith('[UNIFIED_PREVIEW_PIPELINE_NOT_READY] ')){
        Fail 'EXPECTED_TERMINAL_LOG_NOT_PRESENT'
    }
    $quietState=@(foreach($log in $activeLogs){
        $item=Get-Item -LiteralPath $log.Path -ErrorAction Stop
        [pscustomobject]@{Path=$item.FullName;Length=$item.Length;WriteTicks=$item.LastWriteTimeUtc.Ticks}
    })
    foreach($sample in 1..3){
        $connections=@(Get-NetTCPConnection -ErrorAction Stop | Where-Object {
            $_.OwningProcess -eq $expectedServer -and $_.State -eq 'Established'
        })
        if($connections.Count){ Fail 'SERVER_HAS_ESTABLISHED_CONNECTIONS' }
        Assert-HistoricalLogs
        foreach($log in $quietState){
            $item=Get-Item -LiteralPath $log.Path -ErrorAction Stop
            if($item.Length -ne $log.Length -or $item.LastWriteTimeUtc.Ticks -ne $log.WriteTicks){
                Fail 'ACTIVE_LOG_NOT_QUIET'
            }
        }
        if($sample -lt 3){ Start-Sleep -Seconds 2 }
    }
}
function New-Candidate([int]$Attempt) {
    $stamp=Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $stdout=Join-Path $repo "multiplan-local-$stamp-activation2-a$Attempt.stdout.log"
    $stderr=Join-Path $repo "multiplan-local-$stamp-activation2-a$Attempt.stderr.log"
    foreach($path in @($stdout,$stderr)){
        $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
        $stream.Dispose()
    }
    $entry='"'+(Join-Path $repo 'server-consolidation-r1.mjs')+'"'
    $process=Start-Process -FilePath $node -WorkingDirectory $repo -WindowStyle Hidden `
        -ArgumentList @('--use-system-ca','--import',"data:text/javascript;base64,$preload64",$entry) `
        -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    return [pscustomobject]@{Process=$process;Stdout=$stdout;Stderr=$stderr;Attempt=$Attempt}
}
function Test-Candidate($Item) {
    $deadline=(Get-Date).AddSeconds(30)
    $ready=$false
    do {
        $Item.Process.Refresh()
        if($Item.Process.HasExited){ Fail 'NEW_PROCESS_EXITED' }
        try {
            $localhost=Invoke-WebRequest -UseBasicParsing -DisableKeepAlive -Uri 'http://localhost:3000/consolidation_r1_health' -TimeoutSec 2
            $ipv4=Invoke-WebRequest -UseBasicParsing -DisableKeepAlive -Uri 'http://127.0.0.1:3000/consolidation_r1_health' -TimeoutSec 2
            $ready=$localhost.StatusCode -eq 200 -and $ipv4.StatusCode -eq 200
        } catch { $ready=$false }
        if(!$ready){ Start-Sleep -Milliseconds 250 }
    } until($ready -or (Get-Date) -ge $deadline)
    if(!$ready){ Fail 'NEW_HEALTH_FAILED' }
    $owners=@(Get-PortOwners)
    if($owners.Count -ne 1 -or $owners[0] -ne $Item.Process.Id){ Fail 'NEW_PORT_OWNER_MISMATCH' }
    $info=Get-CimInstance Win32_Process -Filter "ProcessId=$($Item.Process.Id)" -ErrorAction Stop
    if(!$info -or $info.Name -ne 'node.exe' -or $info.ParentProcessId -ne $PID -or
        $info.CommandLine -notmatch '--use-system-ca\b' -or $info.CommandLine -notmatch 'server-consolidation-r1\.mjs'){
        Fail 'NEW_PROCESS_IDENTITY_MISMATCH'
    }
    $line=@(Get-Content -LiteralPath $Item.Stderr | Where-Object {
        $_.StartsWith('[MULTIPLAN_LOCAL_ACTIVATION] ')
    }) | Select-Object -Last 1
    if(!$line){ Fail 'SERVER_STDERR_CAPTURE_NOT_VERIFIED' }
    $manifest=$line.Substring('[MULTIPLAN_LOCAL_ACTIVATION] '.Length) | ConvertFrom-Json
    if($manifest.pid -ne $Item.Process.Id -or $manifest.digest -ne $approvedDigest -or
        $manifest.files -ne 22 -or $manifest.modules -ne 21){ Fail 'SERVER_MODULE_MANIFEST_MISMATCH' }
    if(!(Select-String -LiteralPath $Item.Stdout -SimpleMatch 'Multiplan consolidation R1 on 3000' -Quiet)){
        Fail 'SERVER_STDOUT_CAPTURE_NOT_VERIFIED'
    }
    $page=Invoke-WebRequest -UseBasicParsing -DisableKeepAlive -Uri 'http://127.0.0.1:3000/' -TimeoutSec 5
    if($page.StatusCode -ne 200 -or $page.Content -notmatch 'mp-ui-beta-script|mpShell'){ Fail 'ROOT_PAGE_FAILED' }
    Assert-HistoricalLogs
    return [pscustomobject]@{
        STATUS='READY_FOR_ONE_REAL_RUN';PID=$Item.Process.Id;PARENT_PID=$PID
        STARTED_UTC=$Item.Process.StartTime.ToUniversalTime().ToString('o')
        MODULE_DIGEST=$manifest.digest;FILES_VERIFIED=$manifest.files;MODULES_LOADED=$manifest.modules
        HEALTH_LOCALHOST=$localhost.StatusCode;HEALTH_127001=$ipv4.StatusCode;ROOT_PAGE=$page.StatusCode
        STDOUT_LOG=$Item.Stdout;STDERR_LOG=$Item.Stderr;SERVER_STDERR_CAPTURE='VERIFIED_BY_SERVER_PID'
        HISTORICAL_LOGS='PRESERVED';START_ATTEMPT=$Item.Attempt;GENERATIONS_EXECUTED=0
    }
}

try {
    if($PID -ne $expectedParent){ Fail 'RUN_FROM_POWERSHELL_29652' }
    Set-Location -LiteralPath $repo
    Assert-Environment
    $original=Assert-OriginalServer
    $oldHandle=Get-Process -Id $expectedServer -ErrorAction Stop
    $node=(Get-Command node.exe -ErrorAction Stop).Source
    if(!$original.ExecutablePath -or $original.ExecutablePath -ine $node){ Fail 'NODE_EXECUTABLE_MISMATCH' }
    $health=Invoke-WebRequest -UseBasicParsing -DisableKeepAlive -Uri 'http://localhost:3000/consolidation_r1_health' -TimeoutSec 5
    if($health.StatusCode -ne 200){ Fail 'ORIGINAL_HEALTH_FAILED' }
    # Known redirections of the validated PID 784. Do not infer active files by
    # hash readability: an unreadable historical file must still fail preflight.
    $currentStdout=Join-Path $repo 'multiplan-local-20261116-170530-032.stdout.log'
    $currentStderr=Join-Path $repo 'multiplan-local-20261116-170530-032.stderr.log'
    $activeLogs=@(foreach($path in @($currentStdout,$currentStderr)){
        try { $item=Get-Item -LiteralPath $path -Force -ErrorAction Stop }
        catch { Fail 'EXPECTED_ACTIVE_LOG_MISSING' }
        if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){
            Fail 'ACTIVE_LOG_PATH_INVALID'
        }
        [pscustomobject]@{Path=$item.FullName;CreationTicks=$item.CreationTimeUtc.Ticks;InitialLength=$item.Length}
    })
    $historical=@(Get-ChildItem -LiteralPath $repo -Filter 'multiplan-local*.log' -File |
        Where-Object { $_.FullName -notin @($activeLogs.Path) } | ForEach-Object {
            try { $hash=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256 -ErrorAction Stop).Hash }
            catch { Fail 'HISTORICAL_LOG_UNREADABLE' }
            [pscustomobject]@{Path=$_.FullName;Hash=$hash}
        })

    $config=@{root=$repo;files=$files;digest=$approvedDigest} | ConvertTo-Json -Compress
    $config64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($config))
    $preload="const config=JSON.parse(Buffer.from('$config64','base64').toString('utf8'));"+@'
import {readFileSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
if(realpathSync(process.cwd())!==realpathSync(config.root))throw Error('ACTIVATION_CHECKOUT_MISMATCH');
const digest=()=>createHash('sha256').update(config.files.map(file=>file+'='+createHash('sha256').update(readFileSync(join(config.root,file))).digest('hex')).join('\n')).digest('hex');
if(digest()!==config.digest)throw Error('ACTIVATION_INTEGRITY_MISMATCH');
const modules=config.files.filter(file=>file!=='server-consolidation-r1.mjs');
for(const file of modules)await import(pathToFileURL(join(config.root,file)).href);
if(digest()!==config.digest)throw Error('ACTIVATION_FILES_CHANGED_DURING_IMPORT');
const marker='[MULTIPLAN_LOCAL_ACTIVATION] '+JSON.stringify({pid:process.pid,digest:config.digest,files:config.files.length,modules:modules.length,timestamp:new Date().toISOString()});
if(process.argv.includes('--activation-check'))console.log(marker);else console.error(marker);
'@
    $preload64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($preload))
    $phase='MANIFEST_IMPORTS_AND_TESTS'
    $null=Invoke-NativeCheck $node @('--use-system-ca','--input-type=module','-e',$preload,'--','--activation-check') 'MANIFEST_OR_IMPORT_FAILED'
    $null=Invoke-NativeCheck $node @('--test','shadow/project-blueprint-v1/tests/grade-contribution-contract.test.mjs','tests/final-concurrency-ui.test.mjs','tests/final-multigrade-integration.test.mjs','tests/generation-exclusion.test.mjs','tests/durable-read-recovery.test.mjs') 'CRITICAL_TESTS_FAILED'
    $git=(Get-Command git.exe -ErrorAction Stop).Source
    $null=Invoke-NativeCheck $git @('diff','--check') 'DIFF_CHECK_FAILED'
    Assert-HistoricalLogs
    if(!$Activate){
        [pscustomobject]@{STATUS='PRECHECK_PASS_NO_RESTART';SERVER_PID=$expectedServer;PARENT_PID=$expectedParent;ENVIRONMENT='5/5';MODULE_DIGEST=$approvedDigest;FILES=22;MODULES=21;CRITICAL_TESTS='PASS';IDLE='REQUIRES_UI_CONFIRMATION_AND_QUIET_CHECKS';GENERATIONS_EXECUTED=0} | Format-List
        return
    }

    $phase='IDLE_CONFIRMATION'
    Write-Host 'Confirma en la interfaz que no hay ninguna generacion en curso y cierra todas las pestanas de Multiplan.'
    if((Read-Host 'Escribe SIN_GENERACION_ACTIVA para continuar') -cne 'SIN_GENERACION_ACTIVA'){ Fail 'IDLE_NOT_CONFIRMED' }
    Assert-IdleEvidence
    $phase='FINAL_PRESTOP_CHECK'
    Assert-Environment
    $current=Assert-OriginalServer
    if($current.CreationDate -ne $original.CreationDate){ Fail 'SERVER_CHANGED_DURING_PREFLIGHT' }
    $null=Invoke-NativeCheck $node @('--use-system-ca','--input-type=module','-e',$preload,'--','--activation-check') 'FINAL_MANIFEST_FAILED'
    Assert-IdleEvidence

    # Reserve writable, unique logs before stopping the original server.
    # The first launch below uses these reserved paths.
    $stamp=Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $reservedOut=Join-Path $repo "multiplan-local-$stamp-activation2-reserved.stdout.log"
    $reservedErr=Join-Path $repo "multiplan-local-$stamp-activation2-reserved.stderr.log"
    foreach($path in @($reservedOut,$reservedErr)){
        $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
        $stream.Dispose()
    }
    $phase='STOP_ORIGINAL'
    Stop-Process -InputObject $oldHandle -Force -ErrorAction Stop
    $oldStopped=$true
    if(!$oldHandle.WaitForExit(10000)){ Fail 'ORIGINAL_DID_NOT_EXIT' }
    if(@(Get-PortOwners).Count){ Fail 'PORT_NOT_FREE_AFTER_STOP' }

    for($attempt=1;$attempt -le 2;$attempt++){
        $phase="START_ATTEMPT_$attempt"
        if($attempt -eq 1){
            $entry='"'+(Join-Path $repo 'server-consolidation-r1.mjs')+'"'
            $process=Start-Process -FilePath $node -WorkingDirectory $repo -WindowStyle Hidden `
                -ArgumentList @('--use-system-ca','--import',"data:text/javascript;base64,$preload64",$entry) `
                -RedirectStandardOutput $reservedOut -RedirectStandardError $reservedErr -PassThru
            $candidate=[pscustomobject]@{Process=$process;Stdout=$reservedOut;Stderr=$reservedErr;Attempt=1}
        }else{
            Assert-Environment
            $null=Invoke-NativeCheck $node @('--use-system-ca','--input-type=module','-e',$preload,'--','--activation-check') 'RECOVERY_MANIFEST_FAILED'
            Assert-HistoricalLogs
            if(@(Get-PortOwners).Count){ Fail 'RECOVERY_PORT_NOT_FREE' }
            $candidate=New-Candidate 2
        }
        $attempts+=@($candidate)
        try {
            $phase="VERIFY_ATTEMPT_$attempt"
            Test-Candidate $candidate | Format-List
            return
        }catch{
            $candidate.Process.Refresh()
            # One relaunch of the SAME audited code, not a code rollback.
            # Never kill a live or unidentified process just because health failed.
            if($attempt -ne 1 -or !$candidate.Process.HasExited -or @(Get-PortOwners).Count){ throw }
            Write-Host 'RECOVERY: replacement exited; port free; one controlled relaunch permitted.'
        }
    }
}catch{
    $code='SYSTEM_CHECK_OR_STARTUP_FAILED'
    if($_.Exception.Data.Contains('activation_code')){ $code=[string]$_.Exception.Data['activation_code'] }
    Write-Host "STATUS: BLOCKED_OR_FAILED; PHASE: $phase; CODE: $code"
    Write-Host "ORIGINAL_STOP_REQUESTED: $oldStopped; GENERATIONS_EXECUTED: 0"
    foreach($item in $attempts){
        Write-Host "ATTEMPT: $($item.Attempt); PID: $($item.Process.Id)"
        Write-Host "STDOUT: $($item.Stdout)"
        Write-Host "STDERR: $($item.Stderr)"
    }
    Write-Host 'No additional processes will be stopped. Historical logs and source files remain untouched.'
    throw 'CONTROLLED_ACTIVATION_ABORTED'
}
