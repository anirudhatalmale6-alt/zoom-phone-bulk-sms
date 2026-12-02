@echo off
title Zoom SMS
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Please install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist "server\node_modules" (
  echo Installing, please wait. This only happens the first time...
  call npm --prefix server install --omit=dev || goto :error
)
if not exist "client\dist\index.html" (
  echo Building the app, please wait. This only happens the first time...
  call npm --prefix client install || goto :error
  call npm --prefix client run build || goto :error
)
if not exist ".env" (
  node server\scripts\setup-env.js || goto :error
)

node server\src\index.js --open
pause
exit /b 0

:error
echo.
echo Something went wrong. Please send a screenshot of this window.
pause
exit /b 1
