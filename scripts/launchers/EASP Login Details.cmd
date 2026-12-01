@echo off
if exist "%~dp0..\..\.gateway-runtime\login-details.txt" (
  start "" notepad.exe "%~dp0..\..\.gateway-runtime\login-details.txt"
) else (
  echo Start EASP first to prepare the login details.
  pause
)
