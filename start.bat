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

rem Node's fetch ignores the Windows system proxy and only follows HTTP(S)_PROXY.
rem Detect one automatically (registry first, then common local ports such as 7890)
rem so the app works behind Clash / Mihomo / v2ray without manual setup.
set "CUTI_NODE_FLAGS="
node --use-env-proxy -e "0" >nul 2>nul
if not errorlevel 1 set "CUTI_NODE_FLAGS=--use-env-proxy"

if not defined HTTPS_PROXY if not defined HTTP_PROXY (
  for /f "usebackq delims=" %%P in (`node "%~dp0scripts\proxy-detect.cjs" 2^>nul`) do set "CUTI_PROXY=%%P"
)
if not defined CUTI_PROXY goto :no_proxy
set "HTTPS_PROXY=%CUTI_PROXY%"
set "HTTP_PROXY=%CUTI_PROXY%"
if not defined NO_PROXY set "NO_PROXY=localhost,127.0.0.1,::1"
:no_proxy

echo.
echo  Starting CutiAIBrowser...
if defined HTTPS_PROXY echo  Proxy: %HTTPS_PROXY%
if not defined HTTPS_PROXY echo  Proxy: none detected, connecting directly.
if not defined CUTI_NODE_FLAGS if defined HTTPS_PROXY echo  [!] HTTPS_PROXY needs Node 24+. Use TUN mode or upgrade Node.
echo  The browser will open automatically. Press Ctrl+C to stop.
echo.

node %CUTI_NODE_FLAGS% server.js
if errorlevel 1 pause
