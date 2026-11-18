@echo off
chcp 65001 >nul
cd /d "%~dp0"
node scripts/local-system.mjs open
if not errorlevel 1 exit /b 0
echo 请先运行“启动系统.cmd”。
pause
exit /b 1
