@echo off
setlocal
set "ROOT=%~dp0"
set "EXE=%ROOT%apps\agent\dist\ControlXAgent\ControlXAgent.exe"
set "VENV_PYW=%ROOT%apps\agent\.venv\Scripts\pythonw.exe"

REM If ControlX Agent is already running on port 8765, open the QR Pairing Hub directly
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 'http://127.0.0.1:8765/api/v1/health'; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if %ERRORLEVEL% EQU 0 (
    start "" "http://127.0.0.1:8765/local/pair"
    exit /b 0
)

if exist "%EXE%" (
    start "" "%EXE%" --tray --open-pair
    exit /b 0
)

if exist "%VENV_PYW%" (
    pushd "%ROOT%apps\agent"
    start "" "%VENV_PYW%" -m app.main --tray --open-pair
    popd
    exit /b 0
)

echo ControlX is not built yet. Run scripts\build_windows.ps1 first.
pause
exit /b 1
