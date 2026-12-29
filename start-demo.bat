@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "server.js" (echo Please extract the zip file first, then run this again. & pause & exit /b 1)
set "NODE=node"
if exist "runtime\node.exe" set "NODE=%~dp0runtime\node.exe"
if "%NODE%"=="node" where node >nul 2>nul || (echo Node.js 22.16 or later is required: https://nodejs.org/ & pause & exit /b 1)
"%NODE%" --disable-warning=ExperimentalWarning server.js --demo --open
pause
