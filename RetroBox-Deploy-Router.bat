@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title РетроБокс — обновление сайта на роутере
set "EXITCODE=0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Ошибка] Не найден Node.js.
  echo Сначала запустите RetroBox-Win11.bat — он установит Node.js и зависимости сам.
  set "EXITCODE=1"
  goto end
)

echo Шаг 1 из 3: резервная копия сайта и настроек роутера...
call npm run backup:router
if errorlevel 1 (
  echo.
  echo [Ошибка] Резервная копия не сделана — обновление остановлено, чтобы ничего не сломать.
  set "EXITCODE=1"
  goto end
)
echo.
echo Шаг 2 из 3: сборка и заливка на роутер (с проверкой и очисткой старых файлов)...
call npm run deploy:router
if errorlevel 1 (
  echo.
  echo [Ошибка] Обновление не подтвердилось. Резервная копия лежит в backups\router.
  set "EXITCODE=1"
  goto end
)
echo.
echo Шаг 3 из 3: проверка сайта на роутере...
call npm run verify:router
if errorlevel 1 (
  echo.
  echo [Ошибка] Проверка сайта на роутере не пройдена. Смотрите сообщения выше.
  set "EXITCODE=1"
  goto end
)
echo.
echo [Готово] Сайт на роутере обновлён и проверен.

:end
if /i not "%~1"=="nopause" pause
exit /b %EXITCODE%
