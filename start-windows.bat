@echo off
title Zoom SMS
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Please install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

rem Install / rebuild on first run and whenever VERSION changes (after an update).
set "NEEDBUILD="
if not exist "client\dist\index.html" set NEEDBUILD=1
if not exist "client\dist\VERSION" set NEEDBUILD=1
if not defined NEEDBUILD (
  fc /b "VERSION" "client\dist\VERSION" >nul 2>nul || set NEEDBUILD=1
)
if defined NEEDBUILD (
  echo.
  echo Installing / updating. This takes 2-3 minutes - please do not press any keys.
  echo It only happens the first time and after an update.
  echo.
  call npm --prefix server install --omit=dev --no-audit --no-fund --loglevel=error || goto :error
  call npm --prefix client install --no-audit --no-fund --loglevel=error || goto :error
  call npm --prefix client run build || goto :error
  copy /y "VERSION" "client\dist\VERSION" >nul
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
