# Package built ControlXAgent.exe + deployment scripts into a distributable Windows ZIP archive
param(
    [string]$Version = "1.0.0"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$DistApp = Join-Path $Root "apps\agent\dist\ControlXAgent"
$ReleaseRoot = Join-Path $Root "release"
$StagingDir = Join-Path $ReleaseRoot "ControlX-Windows-x64"
$ZipPath = Join-Path $ReleaseRoot "ControlX-Windows-x64-v$Version.zip"

if (-not (Test-Path (Join-Path $DistApp "ControlXAgent.exe"))) {
    Write-Error "ControlXAgent.exe not found. Run .\scripts\build_windows.ps1 first."
    exit 1
}

if (Test-Path $StagingDir) { Remove-Item -Recurse -Force $StagingDir }
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }

New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null
Copy-Item -Recurse -Force $DistApp (Join-Path $StagingDir "ControlXAgent")
Copy-Item -Force (Join-Path $Root "scripts\configure_firewall.ps1") $StagingDir
Copy-Item -Force (Join-Path $Root "scripts\setup_tailscale_tls.ps1") $StagingDir
Copy-Item -Force (Join-Path $Root "apps\agent\controlx.env.example") $StagingDir
Copy-Item -Force (Join-Path $Root "docs\DEPLOYMENT.md") $StagingDir

$ReleaseStartBat = @"
@echo off
start "" "%~dp0ControlXAgent\ControlXAgent.exe" --tray --open-pair
"@
Set-Content -Path (Join-Path $StagingDir "Start-ControlX.bat") -Value $ReleaseStartBat -Encoding ASCII

$ReleaseFirewallBat = @"
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0configure_firewall.ps1\" -SwitchWifiToPrivate'"
pause
"@
Set-Content -Path (Join-Path $StagingDir "Setup-Firewall-Admin.bat") -Value $ReleaseFirewallBat -Encoding ASCII

$QuickStart = @"
ControlX Windows Agent v$Version
================================

1. (One-time, Administrator PowerShell) Configure Private Firewall:
   .\configure_firewall.ps1

2. Launch silently in the Windows System Tray (no terminal window):
   .\ControlXAgent\ControlXAgent.exe --tray

3. Right-click the ControlX tray icon to:
   - View your LAN / Tailscale IP and 6-digit Pairing PIN
   - Enable "Start on Windows Login"

4. Open http://<your-laptop-ip>:8765 on Android Chrome and tap "Add to Home screen".
   For remote 4G/5G access with HTTPS, run .\setup_tailscale_tls.ps1 (see DEPLOYMENT.md).
"@
Set-Content -Path (Join-Path $StagingDir "README-WINDOWS.txt") -Value $QuickStart -Encoding UTF8

Compress-Archive -Path (Join-Path $StagingDir "*") -DestinationPath $ZipPath
Write-Host "Created release archive: $ZipPath" -ForegroundColor Cyan
