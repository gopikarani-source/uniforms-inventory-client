@echo off
title Uniforms Inventory
cd /d "%~dp0"
rem v4.4.2: a source zip unzipped inside the app folder has no data. Start the real app in the folder above instead.
if not exist "data\db.json" if exist "..\data\db.json" if exist "..\Start Uniforms.bat" (
  echo This folder is a copy of the app's source files, not the app itself. It has none of your data.
  echo Starting Uniforms Inventory from the main app folder instead...
  echo.
  call "%~dp0..\Start Uniforms.bat"
  exit /b
)
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Please install the LTS version from https://nodejs.org and run this again.
  start https://nodejs.org
  pause
  exit /b 1
)
rem Local mode: data in the data folder, local sign-in, mails wait in the Outbox
set STORAGE=file
set AUTH_MODE=local
set MAIL_PROVIDER=outbox
if "%PORT%"=="" set PORT=3000

node scripts\prestart.mjs
set READY=%errorlevel%
if "%READY%"=="2" (
  echo Installing the app, this takes a minute or two...
  call npm install --no-fund --no-audit
  if errorlevel 1 (
    echo Install failed. Check your internet connection.
    echo If this folder is deep inside OneDrive, Windows may refuse the long file paths: move the folder to a short path such as C:\Uniforms and run this again.
    pause
    exit /b 1
  )
  set READY=3
)
if "%READY%"=="3" (
  echo Building the app...
  call npm run build
  if errorlevel 1 (
    echo Build failed. See the messages above.
    echo A message such as "Failed to resolve entry for package" means the install is incomplete. This happens when the folder path is too long for Windows, often deep inside OneDrive: move the folder to a short path such as C:\Uniforms, delete its node_modules folder and run this again.
    pause
    exit /b 1
  )
)

rem Find the port: reuse a running Uniforms Inventory, else the first free port from 3000 (another app may hold 3000)
for /f %%p in ('node scripts\port-check.mjs %PORT%') do set PORT=%%p
node scripts\port-check.mjs %PORT% >nul
set PORTSTATE=%errorlevel%
if "%PORTSTATE%"=="10" (
  echo Uniforms Inventory is already running. Opening http://localhost:%PORT% in your browser...
  start "" http://localhost:%PORT%
  ping -n 3 127.0.0.1 >nul
  exit /b 0
)
if "%PORTSTATE%"=="1" (
  echo Ports %PORT% to 10 above are all in use by other programs. Close some and run this again.
  pause
  exit /b 1
)

echo.
echo Uniforms Inventory is starting at http://localhost:%PORT%
echo Your browser opens by itself when it is ready. Keep this window open. Close it to stop the app.
echo.
start "" /b node scripts\open-when-ready.mjs %PORT%
node server/index.js
echo.
echo The app has stopped. See the messages above.
pause
