@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\agent\stop-endpoint-agent.ps1" -Port 3080
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\gateway\stop-gateway-native.ps1"
if errorlevel 1 pause
