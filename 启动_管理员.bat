@echo off
cd /d "%~dp0"
set "PYW="
set "PY="
for %%P in (pythonw.exe) do set "PYW=%%~$PATH:P"
for %%P in (python.exe) do set "PY=%%~$PATH:P"

rem In-game hotkeys need the same privilege level as the game client.
rem Exit any running tray instance before starting this file.
net session >nul 2>&1
if %ERRORLEVEL%==0 goto :elevated

if "%PYW%"=="" if "%PY%"=="" (
  echo Python not found in PATH. Please install Python 3 and add it to PATH.
  pause
  exit /b 0
)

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

echo Python not found in PATH. Please install Python 3 and add it to PATH.
pause
