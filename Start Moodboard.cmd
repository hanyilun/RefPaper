@echo off
setlocal
pushd "%~dp0" || exit /b 1
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) < 22 ? 1 : 0)" >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or later is required. Install Node.js and open this file again.
  pause
  popd
  exit /b 1
)
node.exe "%~dp0moodboard.mjs" open
if errorlevel 1 (
  pause
  popd
  exit /b 1
)
popd
