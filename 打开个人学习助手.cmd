@echo off
cd /d "%~dp0"
node scripts/classroom-local.mjs open
if errorlevel 1 pause
