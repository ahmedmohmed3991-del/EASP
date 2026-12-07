@echo off
setlocal
set "NUVORA_ASSISTANT_PORT=3090"
if "%~1"=="3080" set "NUVORA_ASSISTANT_PORT=3080"
start "" "http://localhost:%NUVORA_ASSISTANT_PORT%/?assistant=1"

