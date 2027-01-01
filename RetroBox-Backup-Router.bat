@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title РетроБокс — резервная копия роутера
set "EXITCODE=0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Ошибка] Не найден Node.js.
  echo Сначала запустите RetroBox-Win11.bat — он установит Node.js и зависимости сам.
  set "EXITCODE=1"
  goto end
)

echo [Роутер] Сохраняю резервную копию сайта и настроек в папку backups\router ...
echo.
call npm run backup:router
if errorlevel 1 (
  echo.
  echo [Ошибка] Не удалось сделать резервную копию. Проверьте подключение к роутеру и настройки в .env.
  set "EXITCODE=1"
) else (
  echo.
  echo [Готово] Резервная копия сохранена в backups\router.
)

:end
if /i not "%~1"=="nopause" pause
exit /b %EXITCODE%
