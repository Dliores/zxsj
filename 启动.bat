@echo off
cd /d "%~dp0"

rem Use pythonw.exe so no black console window appears.
rem Logs go to app.log instead. Content of this file must stay ASCII-only.
set "PYW="
set "PY="
for %%P in (pythonw.exe) do set "PYW=%%~$PATH:P"
for %%P in (python.exe) do set "PY=%%~$PATH:P"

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
