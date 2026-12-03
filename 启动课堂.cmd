@echo off
cd /d "%~dp0"
node scripts/classroom-local.mjs start
if errorlevel 1 pause
