@echo off
setlocal

cd /d "%~dp0"
echo ============================================
echo  TraderRewind - dev launcher
echo ============================================

rem Some hosts inject these two vars; they make Electron fail with "app is undefined".
set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="

rem Double-clicking this file does not inherit an IDE/terminal PATH that has npm.
rem Try PATH first, then probe the usual Node installations.
where npm >nul 2>&1
if not errorlevel 1 goto :npm_ready

echo [setup] npm not on PATH, probing common locations ...

set "NPM_BIN="
for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\node\versions\*") do (
  if exist "%%~D\npm.cmd" set "NPM_BIN=%%~D"
)
if defined NPM_BIN goto :npm_found

for %%D in ("%ProgramFiles%\nodejs" "%LOCALAPPDATA%\Programs\nodejs" "%APPDATA%\npm") do (
  if exist "%%~D\npm.cmd" set "NPM_BIN=%%~D"
)
if defined NPM_BIN goto :npm_found

for /d %%D in ("%APPDATA%\nvm\v*" "%USERPROFILE%\.nvm\versions\node\v*") do (
  if exist "%%~D\npm.cmd" set "NPM_BIN=%%~D"
)
if defined NPM_BIN goto :npm_found

echo [error] npm.cmd not found. Install Node.js 20+ or add it to PATH.
goto :fail

:npm_found
set "PATH=%NPM_BIN%;%PATH%"
echo [setup] using npm from %NPM_BIN%

:npm_ready
if not exist "node_modules" (
  echo [setup] node_modules missing, running npm install ...
  call npm install
  if errorlevel 1 goto :fail
)

echo [start] launching electron-vite dev ...
call npm run dev
if errorlevel 1 goto :fail
exit /b 0

:fail
echo.
echo [error] Launch failed. See output above.
echo         If you see a better-sqlite3 ABI error, run: npm run rebuild
echo.
pause
exit /b 1
