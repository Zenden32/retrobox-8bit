@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title РетроБокс — проверка проекта
set "EXITCODE=0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Ошибка] Не найден Node.js.
  echo Сначала запустите RetroBox-Win11.bat — он установит Node.js и зависимости сам.
  set "EXITCODE=1"
  goto end
)

echo [Проверка] Типы, тесты и сборка (npm run verify)...
echo.
call npm run verify
if errorlevel 1 (
  echo.
  echo [Ошибка] Проверка не пройдена — смотрите сообщения выше.
  set "EXITCODE=1"
) else (
  echo.
  echo [Готово] Проверка пройдена: типы, тесты и сборка в порядке.
)

:end
if /i not "%~1"=="nopause" pause
exit /b %EXITCODE%
