@echo off
chcp 65001 >nul
cd /d "%~dp0"
node scripts/local-system.mjs stop
if not errorlevel 1 exit /b 0
pause
exit /b 1
