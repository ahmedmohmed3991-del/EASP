@echo off
setlocal
title EASP Enterprise AI Security Platform - Launcher

cd /d "%~dp0..\.."

echo ====================================================================
echo   EASP - Enterprise AI Security Platform
echo   Launching Dual-Engine AI Microservice, Backend, and Frontend
echo ====================================================================
echo.

powershell -ExecutionPolicy Bypass -NoProfile -File "%~dp0run_all.ps1"

echo.
echo ====================================================================
echo   All services launched. Keep the opened windows active while working.
echo ====================================================================
echo.
pause
