[CmdletBinding()]
param(
  [string]$WriteToken,
  [switch]$AdminOnly,
  [Parameter(Mandatory=$true)][string]$AdminToken
)
$ErrorActionPreference='Stop'
$base='https://api.supabase.com/v1/projects/uttzuegoegquowakyfoh'
$oldProtocol=[Net.ServicePointManager]::SecurityProtocol
try {
  [Net.ServicePointManager]::SecurityProtocol=$oldProtocol -bor [Net.SecurityProtocolType]::Tls12
  if(!$AdminOnly -and !$WriteToken){throw 'R5_MGMT_CREDENTIAL_NOT_SUPPLIED'}
  $credentials=if($AdminOnly){@('ADMIN')}else{@('WRITE','ADMIN')}
  foreach($credential in $credentials){
    $headers=$null
    if($credential -ceq 'WRITE'){
      $method='GET'
      $uri=$base+'/secrets'
      $headers=@{Authorization=('Bearer '+$WriteToken);Accept='application/json'}
      $request=@{Uri=$uri;Method=$method;Headers=$headers;TimeoutSec=20;MaximumRedirection=0;UseBasicParsing=$true;ErrorAction='Stop'}
    }else{
      $method='POST'
      $uri=$base+'/database/query/read-only'
      $headers=@{Authorization=('Bearer '+$AdminToken);Accept='application/json'}
      $request=@{Uri=$uri;Method=$method;Headers=$headers;TimeoutSec=20;MaximumRedirection=0;UseBasicParsing=$true;
        Body='{"query":"SELECT 1 AS credential_verified"}';ContentType='application/json';ErrorAction='Stop'}
    }
    $observedStatus=0
    $stage='http-request'
    try {
      $response=Invoke-WebRequest @request
      $observedStatus=[int]$response.StatusCode
      $stage='response-status'
      $allowedStatus=if($credential -ceq 'ADMIN'){@(200,201)}else{@(200)}
      if($observedStatus -notin $allowedStatus){throw 'R5_CREDENTIAL_RESPONSE_UNEXPECTED'}
      if($credential -ceq 'ADMIN'){
        $stage='response-json'
        $parsed=ConvertFrom-Json -InputObject $response.Content
        $rowCount=0
        $verified=$false
        foreach($row in $parsed){ $rowCount++; $verified=($row.credential_verified -eq 1) }
        if($rowCount -ne 1 -or !$verified){throw 'R5_CREDENTIAL_RESPONSE_UNEXPECTED'}
      }
      Write-Host ('R5_INDEPENDENT_CREDENTIAL_READ=PASS;credential:'+$credential+';method:'+$method+';endpoint:'+$uri+';http_status:'+$observedStatus)
    }catch{
      $errorRecord=$_
      $ex=$errorRecord.Exception
      $status=$observedStatus
      if($ex.PSObject.Properties['Response'] -and $ex.Response){$status=[int]$ex.Response.StatusCode}
      Write-Host ('R5_INDEPENDENT_CREDENTIAL_READ=FAIL;credential:'+$credential+';method:'+$method+';endpoint:'+$uri+';http_status:'+$status+';stage:'+$stage+';line:'+$errorRecord.InvocationInfo.ScriptLineNumber+';exception:'+$ex.GetType().Name)
      # The caller owns sanitization. Never print the exception or response body.
      if(Get-Command Get-R5SafeSupabaseMessage -ErrorAction SilentlyContinue){
        $detail=if($errorRecord.ErrorDetails){$errorRecord.ErrorDetails.Message}else{$null}
        Write-Host ('R5_INDEPENDENT_SUPABASE_MESSAGE='+(Get-R5SafeSupabaseMessage -Detail $detail))
      }
      throw ('R5_INDEPENDENT_CREDENTIAL_READ_FAILED:'+$credential+'_'+$status)
    }finally{
      if($headers){$headers.Clear()}
      $request=$null; $response=$null
    }
  }
}finally{
  $WriteToken=$null; $AdminToken=$null
  [Net.ServicePointManager]::SecurityProtocol=$oldProtocol
}
