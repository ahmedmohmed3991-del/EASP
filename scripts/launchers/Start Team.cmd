@echo off
cd /d "%~dp0..\.."
if exist "C:\Users\kimoa\miniconda3\python.exe" set "TEAM_PYTHON=C:\Users\kimoa\miniconda3\python.exe"
node team\dev.cjs start
pause
