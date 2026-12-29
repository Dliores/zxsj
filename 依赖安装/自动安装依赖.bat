@echo off
cd /d "%~dp0"
chcp 65001 >nul
set "SEL=selected.txt"
set "MIRROR="

echo ================================================
echo   Python dependency installer
echo ================================================
where python >nul 2>nul
if errorlevel 1 (
  echo Python not found in PATH.
  echo Install Python 3.10-3.13 64-bit from https://www.python.org/downloads/
  echo Remember to check "Add Python to PATH" during setup.
  start "" "https://www.python.org/downloads/"
  pause
  exit /b 1
)

if not exist "%SEL%" (
  echo No selected.txt found, using default recommended packages.
  set "PKGS=PyQt5==5.15.11 PyQtWebEngine==5.15.8 numpy==2.2.2 opencv-python-headless"
) else (
  set /p PKGS=<"%SEL%"
)

if "%PKGS%"=="" (
  echo Package list is empty. Nothing to install.
  pause
  exit /b 0
)

echo Selected: %PKGS%
echo Estimated size: ~370 MB (recommended set)
echo.
python -m pip install --upgrade pip
if errorlevel 1 goto :failed

echo.
echo [1/1] Installing selected packages...
python -m pip install %PKGS% %MIRROR%
if errorlevel 1 goto :failed

echo.
echo ================================================
echo   ALL DONE - you can now run 启动.pyw
echo ================================================
pause
exit /b 0

:failed
echo.
echo [FAILED] Installation failed.
echo Try setting a mirror: edit this file and set MIRROR=-i https://pypi.tuna.tsinghua.edu.cn/simple
pause
exit /b 1
