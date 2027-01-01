@echo off
chcp 65001 >nul
setlocal
echo Подготовка флешки с ROM: сортировка по платформам, обложки и описания.
echo.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0prepare-roms.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
if %EXIT_CODE% NEQ 0 (
  echo.
  echo [!] Ошибка, код: %EXIT_CODE%
)
echo.
pause
exit /b %EXIT_CODE%
