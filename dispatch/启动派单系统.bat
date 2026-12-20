@echo off
chcp 65001 >nul
title 派单系统（美团众包模式）
cd /d "%~dp0"

echo ============================================================
echo   派单系统 - 启动器（后端 + 管理后台）
echo ============================================================
echo.

if not exist "server/server.js" goto missing

rem ---------- 检查 Node.js ----------
node --version >nul 2>nul
if errorlevel 1 goto no_node
for /f "delims=" %%v in ('node --version') do set NODE_VER=%%v
echo [1/2] 已找到 Node.js %NODE_VER%
echo.

rem ---------- 启动并打开浏览器 ----------
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:8910/'"
echo [2/2] 正在启动派单系统（端口 8910）...
echo.
echo ------------------------------------------------------------
echo   管理后台:  http://localhost:8910/
echo   老板账号:  admin / 123456
echo   骑手账号:  rider1 / 123456   rider2 / 123456
echo   关闭本窗口即停止系统
echo ------------------------------------------------------------
echo.
node server/server.js
pause
exit /b

:missing
echo 错误：找不到 server/server.js，请在项目根目录运行本脚本。
pause
exit /b 1

:no_node
echo 错误：未检测到 Node.js。请先安装：https://nodejs.org/
pause
exit /b 1
