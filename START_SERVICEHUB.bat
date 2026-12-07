@echo off
setlocal
title ServiceHub Sylhet - Local Go Server
cd /d "%~dp0"

echo ============================================================
echo   ServiceHub Sylhet - Local Home Repair Marketplace
echo ============================================================
echo.

where go >nul 2>&1
if errorlevel 1 (
  echo [!] Go is not installed on this Windows PC yet.
  echo.
  echo Please install Go 1.21+ from: https://go.dev/dl/
  echo After installing Go, double-click START_SERVICEHUB.bat again.
  echo.
  start "" "https://go.dev/dl/"
  pause
  exit /b 1
)

if not exist "uploads\profiles" mkdir "uploads\profiles"
if not exist "uploads\nid" mkdir "uploads\nid"

if "%PORT%"=="" set "PORT=8080"
echo Starting ServiceHub at: http://localhost:%PORT%
echo.
echo Default Demo Accounts:
echo   Admin    : Phone = admin       ^| Password = admin123
echo   Customer : Phone = 01711000001 ^| Password = customer123
echo   Worker   : Phone = 01811000001 ^| Password = worker123
echo.
echo Press Ctrl+C in this window anytime to stop the server.
echo ============================================================
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:%PORT%"
go run .

echo.
echo Server stopped. Press any key to close this window...
pause >nul
