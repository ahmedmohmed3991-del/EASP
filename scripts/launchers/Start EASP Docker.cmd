@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\gateway\start-gateway-docker.ps1" -Lan
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://localhost:3081"
