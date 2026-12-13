@echo off
setlocal
set "REPO=C:\Users\Sanchez O\multiplan-consolidation-r1-test"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%REPO%\scripts\stage7-r5\Start-Multiplan-LAB.ps1" %*
endlocal
