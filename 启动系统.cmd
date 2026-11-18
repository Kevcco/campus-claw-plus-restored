@echo off
chcp 65001 >nul
cd /d "%~dp0"
node scripts/local-system.mjs start
if errorlevel 1 goto failed
node scripts/local-system.mjs open
if errorlevel 1 goto failed
exit /b 0
:failed
echo 系统启动未完成，请保留窗口中的具体提示。
pause
exit /b 1
