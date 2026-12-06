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

rem Let fetch follow HTTP(S)_PROXY env vars when the installed Node supports it.
set "CUTI_NODE_FLAGS="
node --use-env-proxy -e "0" >nul 2>nul
if not errorlevel 1 set "CUTI_NODE_FLAGS=--use-env-proxy"

node %CUTI_NODE_FLAGS% server.js
if errorlevel 1 pause
