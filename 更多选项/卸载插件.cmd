@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0..\package" || exit /b 1
echo Codex Pulse   /   卸载插件
echo.
call ".\setup.cmd" --remove
set "rc=%errorlevel%"
popd
echo.
if not "%rc%"=="0" echo 操作没有完成，请查看上方的原因。
if not defined PULSE_SETUP_NO_PAUSE pause
exit /b %rc%
