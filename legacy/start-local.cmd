@echo off
setlocal
cd /d "%~dp0"
if not "%~1"=="" set "PORT=%~1"
where node.exe >nul 2>nul
if not errorlevel 1 (
  node.exe server.mjs
  goto :done
)
set "DMG_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if exist "%DMG_NODE%" (
  "%DMG_NODE%" server.mjs
  goto :done
)
echo Node.js was not found. Install Node.js or make the Codex runtime available.
:done
pause
