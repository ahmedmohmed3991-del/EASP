@echo off
cd /d "%~dp0..\.."
node team\dev.cjs setup-offline
pause
