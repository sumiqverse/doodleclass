@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0scripts\resolve-current-build.ps1" -ProjectRoot "%~dp0."
if errorlevel 1 pause
endlocal
