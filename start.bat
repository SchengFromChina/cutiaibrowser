@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js 20+ is required.
  echo  Download: https://nodejs.org/
  echo.
  pause
  exit /b 1
)

echo.
echo  Starting CutiAIBrowser...
echo  The browser will open automatically. Press Ctrl+C to stop.
echo.

node server.js
if errorlevel 1 pause
