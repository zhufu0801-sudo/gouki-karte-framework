@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.16 or later is required: https://nodejs.org/ & pause & exit /b 1)
node --disable-warning=ExperimentalWarning server.js --demo --open
pause
