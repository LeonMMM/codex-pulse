@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "pulseNode="
if defined CODEX_MCP_NODE_PATH if exist "%CODEX_MCP_NODE_PATH%" (
  set "candidate=%CODEX_MCP_NODE_PATH%"
  call :tryNode
)
if not defined pulseNode (
  set "candidate=%ProgramFiles%\nodejs\node.exe"
  call :tryNode
)
if not defined pulseNode for %%N in (node.exe) do (
  set "candidate=%%~$PATH:N"
  call :tryNode
)
if not defined pulseNode for /d %%N in ("%LOCALAPPDATA%\OpenAI\Codex\runtimes\cua_node\*") do (
  set "candidate=%%~fN\bin\node.exe"
  call :tryNode
)
if not defined pulseNode for /d %%P in ("%LOCALAPPDATA%\Packages\OpenAI.Codex_*") do (
  for /d %%N in ("%%~fP\LocalCache\Local\OpenAI\Codex\runtimes\cua_node\*") do (
    set "candidate=%%~fN\bin\node.exe"
    call :tryNode
  )
)
if not defined pulseNode (
  echo 未找到可用的 Node.js。请先打开一次 Codex 桌面端再重试。 1>&2
  echo 若仍然缺少运行环境，请从 https://nodejs.org/ 安装 Node.js 22.13 或以上版本。 1>&2
  exit /b 1
)
"%pulseNode%" --disable-warning=ExperimentalWarning "%~dp0pulse.mjs" %*
exit /b %errorlevel%

:tryNode
if defined pulseNode exit /b 0
if not defined candidate exit /b 0
if not exist "%candidate%" exit /b 0
"%candidate%" -e "const [a,b]=process.versions.node.split('.').map(Number);if(a<22||(a===22&&b<13))process.exit(1);require('node:sqlite')" >nul 2>nul
if not errorlevel 1 set "pulseNode=%candidate%"
exit /b 0
