@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\agent\start-endpoint-agent.ps1" -Port 3080
pause
