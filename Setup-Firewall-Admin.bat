@echo off
setlocal
set "SCRIPT=%~dp0scripts\configure_firewall.ps1"
echo Requesting Administrator permission to allow ControlX through Windows Firewall and set home Wi-Fi to Private...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%SCRIPT%\" -SwitchWifiToPrivate'"
echo.
echo Firewall setup complete! You can now launch Start-ControlX.bat and scan the QR code from your smartphone.
pause
