@echo off
chcp 65001 >nul
title 打印店宿舍送单路线规划
cd /d "%~dp0"

echo ============================================================
echo    打印店 · 宿舍送单路线规划 - 启动器
echo ============================================================
echo.

if not exist "server/server.js" goto missing_files

rem ---------- 1. 检查 Node.js 是否安装 ----------
node --version >nul 2>nul
if errorlevel 1 goto no_node

for /f "delims=" %%v in ('node --version') do set NODE_VER=%%v
echo [1/3] 已找到 Node.js %NODE_VER%
echo.

rem ---------- 2. 检查运行状态与端口 ----------
rem    退出码: 0=本系统已在8900运行  1=本系统已在8901运行
rem            2=8900被其他程序占用   3=8900空闲可用
powershell -NoProfile -Command "foreach ($p in 8900, 8901) { try { $r = Invoke-RestMethod ('http://127.0.0.1:' + $p + '/api/health') -TimeoutSec 2; if ($r.ok) { if ($p -eq 8900) { exit 0 } else { exit 1 } } } catch {} }; $c = Get-NetTCPConnection -LocalPort 8900 -State Listen -ErrorAction SilentlyContinue; if ($c) { exit 2 } else { exit 3 }"
if "%ERRORLEVEL%"=="0" goto already_8900
if "%ERRORLEVEL%"=="1" goto already_8901

set PORT_TO_USE=8900
if "%ERRORLEVEL%"=="2" set PORT_TO_USE=8901
if "%PORT_TO_USE%"=="8901" echo [2/3] 8900 端口被其他程序占用，本次自动改用 8901
if "%PORT_TO_USE%"=="8900" echo [2/3] 8900 端口空闲，准备启动
echo.

rem ---------- 3. 稍后自动打开浏览器（哪个端口启动成功就开哪个） ----------
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 3; $u = $null; foreach ($p in 8900, 8901) { try { $r = Invoke-RestMethod ('http://127.0.0.1:' + $p + '/api/health') -TimeoutSec 1; if ($r.ok) { $u = 'http://localhost:' + $p + '/'; break } } catch {} }; if ($u) { Start-Process $u }"

echo [3/3] 正在启动服务器（端口 %PORT_TO_USE%）……
echo.
echo ------------------------------------------------------------
echo   本机访问:  http://localhost:%PORT_TO_USE%
echo   手机访问:  启动完成后，看下方日志里的「手机访问」地址
echo   停止系统:  直接关闭本窗口
echo ------------------------------------------------------------
echo.

set "PORT=%PORT_TO_USE%"
node server/server.js
set EXITCODE=%ERRORLEVEL%

rem ---------- 若 8900 启动失败，自动改用 8901 再试一次 ----------
if not "%EXITCODE%"=="1" goto after_retry
if "%PORT_TO_USE%"=="8901" goto after_retry
echo.
echo [自动重试] 8900 端口不可用，改用 8901 再试一次……
set "PORT=8901"
node server/server.js
set EXITCODE=%ERRORLEVEL%
:after_retry

echo.
echo ------------------------------------------------------------
if "%EXITCODE%"=="0" (
  echo 系统已停止，本窗口可以关闭。
) else (
  echo 系统异常退出（代码 %EXITCODE%）。
  echo 如果提示「端口已被占用」，请关闭占用端口的程序后重新双击本文件。
)
echo ------------------------------------------------------------
pause
exit /b 0

:already_8900
echo [提示] 配送系统已经在运行（8900 端口），直接为您打开页面。
start "" http://localhost:8900/
powershell -NoProfile -Command "Start-Sleep -Seconds 3"
exit /b 0

:already_8901
echo [提示] 配送系统已经在运行（8901 端口），直接为您打开页面。
start "" http://localhost:8901/
powershell -NoProfile -Command "Start-Sleep -Seconds 3"
exit /b 0

:no_node
echo [错误] 电脑上还没有安装 Node.js，系统无法启动。
echo.
echo 解决办法（只需做一次）：
echo   1. 用浏览器打开 https://nodejs.org/zh-cn
echo   2. 下载 LTS 长期支持版 并安装，一路点「下一步」
echo   3. 安装完成后，重新双击本文件
echo.
pause
exit /b 1

:missing_files
echo [错误] 没有找到 server/server.js。
echo 本文件必须放在项目文件夹里运行，请不要把它单独拷到桌面。
echo.
pause
exit /b 1
