param([ValidatePattern('^cluster-\d+$')][string]$ClusterName='cluster-02',[switch]$StopOnly,[switch]$Integration,[switch]$IntegrationOnly)
# Real PostgreSQL only. No installer, service, remote DB or application calls.
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent $PSScriptRoot
$root=Join-Path $repo 'artifacts\postgres-local-test-20261117'
$bin=Join-Path $root 'portable\pgsql\bin'
$data=Join-Path $root $ClusterName
$port=55439
$db='multiplan_recovery_test_20261118'
$run=Join-Path $root ('results-'+$ClusterName+'-'+(Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $run | Out-Null
# Remove inherited libpq overrides in THIS helper process only. Never print them.
Get-ChildItem Env:PG* | Remove-Item
$env:PGCLIENTENCODING='UTF8'
$report=[ordered]@{cluster=$ClusterName;port=$port;database=$db;started=$false;stopped=$false;results=@();error=$null}
$counter=0
function Quote-Arg([string]$value){ '"'+($value -replace '(\\*)"','$1$1\"' -replace '(\\+)$','$1$1')+'"' }
function Launch([string]$name,[string]$exe,[string[]]$arguments){
 $script:counter++
 $label=('{0:D2}-{1}' -f $script:counter,$name)
 $out=Join-Path $run ($label+'.stdout.log');$err=Join-Path $run ($label+'.stderr.log')
 $p=Start-Process -FilePath $exe -ArgumentList (($arguments | ForEach-Object {Quote-Arg $_}) -join ' ') -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
 $null=$p.Handle # Retain the process handle before a short-lived child exits.
 [pscustomobject]@{Process=$p;Stdout=$out;Stderr=$err;Name=$name;Started=[DateTime]::UtcNow}
}
function Finish($job){
 $job.Process.WaitForExit()
 $entry=[ordered]@{name=$job.Name;exit_code=$job.Process.ExitCode;duration_ms=[math]::Round(([DateTime]::UtcNow-$job.Started).TotalMilliseconds);stdout=$job.Stdout;stderr=$job.Stderr}
 $script:report.results+=,$entry
 if($job.Process.ExitCode -ne 0){throw ('TEST_FAILED: '+$job.Name+'; '+$job.Stderr)}
 $entry
}
function Native([string]$name,[string]$exe,[string[]]$arguments){Finish (Launch $name $exe $arguments)}
function Sql([string]$name,[string]$file){
 Native $name (Join-Path $bin 'psql.exe') @('-X','-w','-h','127.0.0.1','-p',"$port",'-U','postgres','-d',$db,'-v','ON_ERROR_STOP=1','-f',$file)
}
function Guard-Server {
 $lines=Get-Content -LiteralPath (Join-Path $data 'postmaster.pid')
 $pgProcessId=[int]$lines[0]
 $p=Get-CimInstance Win32_Process -Filter "ProcessId=$pgProcessId"
 if($p.Name -ne 'postgres.exe' -or $p.ExecutablePath -ne (Join-Path $bin 'postgres.exe') -or
 [IO.Path]::GetFullPath($lines[1]) -ne [IO.Path]::GetFullPath($data) -or [int]$lines[3] -ne $port){throw 'TEST_SERVER_IDENTITY_MISMATCH'}
 $script:report.postgres_pid=$pgProcessId
}
function Start-TestServer {
 if(Test-Path -LiteralPath (Join-Path $data 'postmaster.pid')){throw 'CLUSTER_ALREADY_ACTIVE_OR_STALE_PID'}
 $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port)
 try{$listener.Start()}finally{$listener.Stop()}
 Native 'pg-start' (Join-Path $bin 'pg_ctl.exe') @('-D',$data,'-l',(Join-Path $run 'postgres-server.log'),'-o',"-h 127.0.0.1 -p $port",'-w','-t','30','start') | Out-Null
 $script:report.started=$true;Guard-Server
}
function Stop-TestServer {
 Guard-Server
 Native 'pg-stop' (Join-Path $bin 'pg_ctl.exe') @('-D',$data,'-m','fast','-w','-t','30','stop') | Out-Null
 $script:report.stopped=$true
}
try {
 if($StopOnly){Guard-Server;Stop-TestServer;$report.status='PASS'}else{
 foreach($exe in @('postgres.exe','initdb.exe','pg_ctl.exe','psql.exe','createdb.exe')){if(-not(Test-Path -LiteralPath (Join-Path $bin $exe))){throw ('BINARY_MISSING: '+$exe)}}
 if(-not(Test-Path -LiteralPath $data)){
  Native 'initdb' (Join-Path $bin 'initdb.exe') @('-D',$data,'--username=postgres','--encoding=UTF8','--locale=C','--auth=trust') | Out-Null
 }
 Start-TestServer
 Native 'server-identity' (Join-Path $bin 'psql.exe') @('-X','-w','-h','127.0.0.1','-p',"$port",'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',"select version(),current_setting('data_directory'),inet_server_addr(),inet_server_port();") | Out-Null
 if(-not $IntegrationOnly){
 Native 'createdb' (Join-Path $bin 'createdb.exe') @('-w','-h','127.0.0.1','-p',"$port",'-U','postgres',$db) | Out-Null
 $tests=Join-Path $repo 'docs\sql\tests'
 Sql 'sequential' (Join-Path $tests 'recovery-checkpoints-v1.test.sql') | Out-Null
 Sql 'concurrent-setup' (Join-Path $tests 'recovery-checkpoints-v1.concurrent-setup.sql') | Out-Null
 $base=@('-X','-w','-h','127.0.0.1','-p',"$port",'-U','postgres','-d',$db,'-v','ON_ERROR_STOP=1','-f')
 $a=Launch 'session-a' (Join-Path $bin 'psql.exe') ($base+@(Join-Path $tests 'recovery-checkpoints-v1.session-a.sql'))
 $barrier=$false
 for($i=0;$i -lt 100;$i++){
  if((Get-Content -LiteralPath $a.Stdout -Raw -ErrorAction SilentlyContinue) -match 'SESSION_A_HOLDS_ROW_LOCK'){$barrier=$true;break}
  if($a.Process.HasExited){break};Start-Sleep -Milliseconds 100
 }
 if(-not $barrier){throw 'CONCURRENCY_BARRIER_NOT_REACHED'}
 $b=Launch 'session-b' (Join-Path $bin 'psql.exe') ($base+@(Join-Path $tests 'recovery-checkpoints-v1.session-b.sql'))
 $br=Finish $b;$ar=Finish $a
 $report.concurrent_wait_ms=$br.duration_ms
 if($br.duration_ms -lt 1000){throw 'CONCURRENT_WAIT_NOT_DEMONSTRATED'}
 Sql 'durable-register' (Join-Path $tests 'recovery-checkpoints-v1.durable-register.sql') | Out-Null
 Sql 'durable-observe-before-send' (Join-Path $tests 'recovery-checkpoints-v1.durable-observe.sql') | Out-Null
 # This is the only simulated external send. It occurs after another DB connection
 # has observed the committed ID. No HTTP is performed and no provider is called.
 [ordered]@{request_id='sessiongraph-review-worked-70000000-0000-4000-8000-000000000001';dispatch_count=1;after_commit_observed=$true;real_provider_called=$false} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $run 'simulated-dispatch.json') -Encoding UTF8
 Sql 'unique-reservation' (Join-Path $tests 'recovery-checkpoints-v1.unique-reservation.sql') | Out-Null
 Stop-TestServer
 $oldPid=$report.postgres_pid
 Start-TestServer
 $report.restart_new_pid=$report.postgres_pid;$report.restart_previous_pid=$oldPid
 if($report.postgres_pid -eq $oldPid){throw 'RESTART_NOT_DEMONSTRATED'}
 Sql 'durable-observe-after-restart' (Join-Path $tests 'recovery-checkpoints-v1.durable-observe.sql') | Out-Null
 }
 if($Integration -or $IntegrationOnly){
  $env:MULTIPLAN_POSTGRES_LAB_TEST='1'
  $env:MULTIPLAN_LAB_PSQL=Join-Path $bin 'psql.exe'
  $env:MULTIPLAN_LAB_RESULTS=Join-Path $run 'integration'
  New-Item -ItemType Directory -Path $env:MULTIPLAN_LAB_RESULTS | Out-Null
  Native 'node-pipeline-integration' (Get-Command node.exe).Source @('--test','--test-reporter=tap',(Join-Path $repo 'shadow\pipeline-v1\tests\lab-postgres-review-recovery.test.mjs')) | Out-Null
 }
 $report.status='PASS'
 }
}catch {
 $report.status='FAIL';$report.error=$_.Exception.Message
}finally {
 if($report.started -and (Test-Path -LiteralPath (Join-Path $data 'postmaster.pid'))){
  try{Stop-TestServer}catch{$report.status='FAIL';$report.cleanup_error=$_.Exception.Message}
 }
 $report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $run 'report.json') -Encoding UTF8
 Write-Output ('REPORT='+ (Join-Path $run 'report.json'))
 Write-Output ('STATUS='+$report.status)
}
if($report.status -ne 'PASS'){exit 1}
