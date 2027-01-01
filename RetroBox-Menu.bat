@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
title РетроБокс 8-Бит — меню

:menu
cls
echo ==================================================
echo    РетроБокс 8-Бит — что сделать?
echo ==================================================
echo.
echo   [1]  Запустить на этом ПК
echo   [2]  Запустить на ПК для телефона/ТВ (локальная сеть)
echo   [3]  Открыть онлайн-версию (GitHub Pages, без установки)
echo   [4]  Открыть справку
echo.
echo   [5]  Проверить проект (типы, тесты, сборка)
echo.
echo   [6]  Роутер: сделать резервную копию
echo   [7]  Роутер: обновить сайт (бэкап → сборка → заливка → проверка)
echo   [8]  Роутер: проверить, что сайт работает
echo   [9]  Роутер: установить/переустановить с нуля (мастер)
echo.
echo  [10]  Флешка: подготовить ROM (сортировка, обложки, описания)
echo  [11]  Выгрузить офлайн-пак игр с интернет-каталога
echo.
echo   [0]  Выход
echo.
echo Подсказка: адрес и доступ к роутеру задаются в файле .env (образец — .env.example).
echo.
set "choice="
set /p "choice=Введите номер и нажмите Enter: "

if "%choice%"=="1" goto run_pc
if "%choice%"=="2" goto run_lan
if "%choice%"=="3" goto run_online
if "%choice%"=="4" goto run_help
if "%choice%"=="5" goto run_check
if "%choice%"=="6" goto run_backup
if "%choice%"=="7" goto run_deploy
if "%choice%"=="8" goto run_verify_router
if "%choice%"=="9" goto run_install
if "%choice%"=="10" goto run_prepare
if "%choice%"=="11" goto run_export
if "%choice%"=="0" goto done
echo.
echo Нет такого пункта — введите число из списка.
timeout /t 2 >nul
goto menu

:run_pc
call "%~dp0RetroBox-Win11.bat"
echo.
pause
goto menu

:run_lan
call "%~dp0RetroBox-Win11-LAN.bat"
echo.
pause
goto menu

:run_online
call "%~dp0RetroBox-Online.bat" nopause
goto menu

:run_help
start "" "https://zenden32.github.io/retrobox-8bit/help.html"
goto menu

:run_check
call "%~dp0RetroBox-Check.bat" nopause
echo.
pause
goto menu

:run_backup
call "%~dp0RetroBox-Backup-Router.bat" nopause
echo.
pause
goto menu

:run_deploy
call "%~dp0RetroBox-Deploy-Router.bat" nopause
echo.
pause
goto menu

:run_verify_router
call "%~dp0RetroBox-Verify-Router.bat" nopause
echo.
pause
goto menu

:run_install
call "%~dp0deploy\keenetic-deploy.cmd"
echo.
pause
goto menu

:run_prepare
call "%~dp0RetroBox-Prepare-ROMs.bat"
goto menu

:run_export
call "%~dp0RetroBox-Export-Pack.bat"
goto menu

:done
exit /b 0
