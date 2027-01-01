@echo off
chcp 65001 >nul
setlocal
echo Выгрузка офлайн-пака игр (ROM, обложки, описания) в папку на ПК.
echo.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0export-full-pack.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
if %EXIT_CODE% NEQ 0 (
  echo.
  echo [!] Ошибка, код: %EXIT_CODE%
)
echo.
pause
exit /b %EXIT_CODE%
