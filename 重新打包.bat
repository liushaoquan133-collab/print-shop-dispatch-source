@echo off
chcp 65001 >nul
title 重新打包 · 打印店送单系统
cd /d "%~dp0"

echo ============================================================
echo    打印店送单系统 · 一键重新打包
echo ============================================================
echo.

if not exist "scripts/rebuild.js" goto missing
if not exist "server/server.js" goto missing

node --version >nul 2>nul
if errorlevel 1 goto no_node

echo 正在打包（需要联网下载工具，首次较慢，请耐心等待）……
echo.
node scripts/rebuild.js
set EXITCODE=%ERRORLEVEL%
echo.
echo ------------------------------------------------------------
if "%EXITCODE%"=="0" (
  echo 打包完成！产物在「发布包」文件夹：
  echo   - 打印店送单系统.exe          （单文件版）
  echo   - 打印店送单系统-绿色版.zip    （绿色版）
) else (
  echo 打包失败（代码 %EXITCODE%），请查看上方的报错信息。
)
echo ------------------------------------------------------------
pause
exit /b 0

:no_node
echo [错误] 打包需要本机安装 Node.js。
echo 请先安装：https://nodejs.org/zh-cn （LTS 版，一路点下一步）
echo.
pause
exit /b 1

:missing
echo [错误] 请把本文件放回项目文件夹里运行（需要 scripts 和 server 目录）。
echo.
pause
exit /b 1
