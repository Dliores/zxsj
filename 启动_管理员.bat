@echo off
cd /d "%~dp0"
set "PYW=H:\python\pythonw.exe"
set "PY=H:\python\python.exe"

rem In-game hotkeys need the same privilege level as the game client.
rem Exit any running tray instance before starting this file.
net session >nul 2>&1
if %ERRORLEVEL%==0 goto :elevated

echo Requesting administrator rights so hotkeys work inside the game...
powershell -NoProfile -Command "Start-Process -FilePath '%PYW%' -ArgumentList 'app.py' -WorkingDirectory '%~dp0' -Verb RunAs"
if errorlevel 1 (
  echo Elevation failed, falling back to normal mode; in-game hotkeys may not work.
  start "" "%PYW%" "%~dp0launch.pyw"
)
exit /b 0

:elevated
if not "%PYW%"=="" (
  start "" "%PYW%" "%~dp0launch.pyw"
  exit /b 0
)

if not "%PY%"=="" (
  echo pythonw.exe not found, falling back to console mode.
  echo Keep this window open. Closing it will also close the app.
  "%PY%" app.py
  echo.
  echo Exited with code %ERRORLEVEL%
  pause
  exit /b 0
)

echo Python not found. Expected H:\python\python.exe
pause
