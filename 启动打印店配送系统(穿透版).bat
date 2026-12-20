@echo off
chcp 65001 >nul
title 打印店 · 宿舍送单路线规划 - 公网访问启动器
cd /d "%~dp0"

echo ============================================================
echo    打印店 · 宿舍送单路线规划 - 公网访问启动器
echo ============================================================
echo.

if not exist "server/server.js" goto missing_files

rem ---------- 1. 检查 Node.js 是否安装 ----------
node --version >nul 2>nul
if errorlevel 1 goto no_node

rem ---------- 2. 检查后端运行状态与端口 ----------
rem    退出码: 0=本系统已在8900运行  1=本系统已在8901运行
rem            2=8900被其他程序占用   3=8900空闲可用
powershell -NoProfile -Command "foreach ($p in 8900, 8901) { try { $r = Invoke-RestMethod ('http://127.0.0.1:' + $p + '/api/health') -TimeoutSec 2; if ($r.ok) { if ($p -eq 8900) { exit 0 } else { exit 1 } } } catch {} }; $c = Get-NetTCPConnection -LocalPort 8900 -State Listen -ErrorAction SilentlyContinue; if ($c) { exit 2 } else { exit 3 }"
if "%ERRORLEVEL%"=="0" (
  echo [1/2] 后端已在运行（8900 端口）
  set PORT_TO_USE=8900
) else if "%ERRORLEVEL%"=="1" (
  echo [1/2] 后端已在运行（8901 端口）
  set PORT_TO_USE=8901
) else (
  set PORT_TO_USE=8900
  if "%ERRORLEVEL%"=="2" (
    echo [1/2] 8900 端口被其他程序占用，本次自动改用 8901
    set PORT_TO_USE=8901
  ) else (
    echo [1/2] 8900 端口空闲，正在启动后端……
  )
  set "PORT=%PORT_TO_USE%"
  start "PrintShopBackend" cmd /k "node server/server.js"
  timeout /t 3 /nobreak >nul
)

echo.
echo [2/2] 请确认 cpolar 隧道正在运行（本地端口应指向 %PORT_TO_USE%）
echo.
echo ============================================================
echo   公网访问:  http://5200f02.r31.cpolar.top/
echo   本机访问:  http://localhost:%PORT_TO_USE%/
echo.
echo   提示: 电脑需保持开机，且 cpolar 隧道保持在线
echo ============================================================
echo.
pause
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
