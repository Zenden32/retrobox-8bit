@echo off
chcp 65001 >nul
call "%~dp0deploy\export-full-pack.cmd"
exit /b %ERRORLEVEL%
