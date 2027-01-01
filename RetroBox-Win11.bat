@echo off
cd /d "%~dp0"
if not exist "%~dp0win11-launch.ps1" (
  echo Missing win11-launch.ps1 in "%~dp0"
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0win11-launch.ps1"
if errorlevel 1 (
  echo.
  echo Launch failed with code %errorlevel%.
  pause
)
