@echo off
chcp 65001 >nul
start "" "https://zenden32.github.io/retrobox-8bit/"
if /i not "%~1"=="nopause" (
  echo Открываю онлайн-версию РетроБокс: https://zenden32.github.io/retrobox-8bit/
  timeout /t 2 >nul
)
exit /b 0
