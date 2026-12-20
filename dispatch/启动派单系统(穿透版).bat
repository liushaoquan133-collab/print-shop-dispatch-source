@echo off
chcp 936 >nul
title Dispatch System - Launcher
cd /d "%~dp0"

echo ============================================================
echo   Dispatch System Launcher
echo ============================================================
echo.

rem --- 1. Check backend ---
powershell -NoProfile -Command "try { $r = Invoke-RestMethod 'http://127.0.0.1:8910/api/health' -TimeoutSec 2; if ($r.ok) { exit 0 } else { exit 1 } } catch { exit 1 }"
if "%ERRORLEVEL%"=="0" (
  echo [1/2] Backend already running
) else (
  echo [1/2] Starting backend...
  start "DispatchBackend" cmd /k "node server/server.js"
  timeout /t 2 /nobreak >nul
)

echo.
echo [2/2] Make sure cpolar client is running!
echo.
echo ============================================================
echo   Your URLs:
echo.
echo   Boss:  http://5200f02.r31.cpolar.top/
echo   Rider: http://5200f02.r31.cpolar.top/rider.html
echo.
echo   Note: keep computer on; keep cpolar running
echo ============================================================
echo.
pause
