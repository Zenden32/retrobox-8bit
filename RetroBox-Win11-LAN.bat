@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
if not exist "%~dp0win11-launch.ps1" (
  echo [Ошибка] Не найден win11-launch.ps1 в "%~dp0"
  pause
  exit /b 1
)
set "HOST=0.0.0.0"
echo Запуск РетроБокс с доступом из локальной сети (телефон, ТВ, другой ПК)...
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0win11-launch.ps1"
if errorlevel 1 (
  echo.
  echo [Ошибка] Запуск завершился с кодом %errorlevel%.
  pause
  exit /b 1
)
exit /b 0
