@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 22.13 or newer from https://nodejs.org/
  echo Then reopen this folder and run START-WINDOWS.cmd again.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js 22.13 or newer is required.
  node --version
  pause
  exit /b 1
)
echo.
echo Open http://localhost:3000 in your browser.
echo Keep this window open. Press Ctrl+C to stop the server.
echo.
node server.mjs
pause
