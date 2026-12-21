@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0..\package" || exit /b 1
echo Codex Pulse   /   关闭自动打开
echo.
call ".\setup.cmd" --disable-auto
set "rc=%errorlevel%"
popd
echo.
if not "%rc%"=="0" echo 操作没有完成，请查看上方的原因。
if not defined PULSE_SETUP_NO_PAUSE pause
exit /b %rc%
