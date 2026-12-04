@echo off
cd /d "%~dp0"
where node.exe >nul 2>&1 || (echo Install Node.js 22 from https://nodejs.org/ and run START.bat again. & pause & exit /b 1)
node scripts\preview.js
pause
