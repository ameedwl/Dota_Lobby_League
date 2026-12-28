@echo off
setlocal
cd /d "%~dp0"
if exist "%APPDATA%\npm\node_modules\n8n\node_modules\playwright\package.json" set "NODE_PATH=%APPDATA%\npm\node_modules\n8n\node_modules;%NODE_PATH%"
echo Starting local World Events with simulated accounts. No real credentials required.
call npm.cmd run preview:worlds
if errorlevel 1 (
  echo Preview could not start. See WORLD-EVENTS.md for local build instructions.
  pause
  exit /b 1
)
endlocal
