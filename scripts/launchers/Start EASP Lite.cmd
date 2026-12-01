@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\gateway\start-easp-easy.ps1" -Lite
if errorlevel 1 pause
