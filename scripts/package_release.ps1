# Package a dead-simple, beginner-friendly shareable ControlX bundle (Windows + Android APK)
param(
    [string]$Version = "1.0.0"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$DistApp = Join-Path $Root "apps\agent\dist\ControlXAgent"
$ApkFile = Join-Path $Root "release\ControlX.apk"
$IconFile = Join-Path $Root "apps\agent\controlx.ico"
$ReleaseRoot = Join-Path $Root "release"
$StagingDir = Join-Path $ReleaseRoot "ControlX-Share"
$AppInternalDir = Join-Path $StagingDir "app"
$ZipPath = Join-Path $ReleaseRoot "Click-It-Windows-x64-v$Version.zip"

if (-not (Test-Path (Join-Path $DistApp "ControlXAgent.exe"))) {
    Write-Error "ControlXAgent.exe not found. Run .\scripts\build_windows.ps1 first."
    exit 1
}

if (Test-Path $StagingDir) { Remove-Item -Recurse -Force $StagingDir }
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }

New-Item -ItemType Directory -Force -Path $AppInternalDir | Out-Null
Copy-Item -Recurse -Force $DistApp (Join-Path $AppInternalDir "ControlXAgent")
Copy-Item -Force (Join-Path $Root "scripts\configure_firewall.ps1") $AppInternalDir
if (Test-Path $IconFile) {
    Copy-Item -Force $IconFile (Join-Path $AppInternalDir "controlx.ico")
}

# Include Android APK both at top level (easy to send to phone) and inside internal app folder
if (Test-Path $ApkFile) {
    Copy-Item -Force $ApkFile (Join-Path $StagingDir "ControlX-Android.apk")
    $DlDir = Join-Path $AppInternalDir "ControlXAgent\downloads"
    New-Item -ItemType Directory -Force -Path $DlDir | Out-Null
    Copy-Item -Force $ApkFile (Join-Path $DlDir "ControlX.apk")
}

# Self-contained 1-click installer script inside app/
$InstallPs1 = @'
param([switch]$Uninstall)
$ErrorActionPreference = "Stop"
$AppSrc = $PSScriptRoot
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\ControlX"
$StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\ControlX"
$DesktopShortcut = Join-Path ([Environment]::GetFolderPath("Desktop")) "ControlX.lnk"
$UninstallReg = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ControlX"
$StartupReg = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"

if ($Uninstall) {
    Get-Process -Name "ControlXAgent" -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Milliseconds 500
    Remove-ItemProperty -Path $StartupReg -Name "ControlXAgent" -ErrorAction SilentlyContinue
    Remove-Item -Path $UninstallReg -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $DesktopShortcut -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $StartMenuDir -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path $InstallDir) { Remove-Item -Path $InstallDir -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host "ControlX has been uninstalled." -ForegroundColor Green
    exit 0
}

Write-Host ""
Write-Host "  ==========================================" -ForegroundColor Cyan
Write-Host "       Setting up ControlX on Windows" -ForegroundColor Cyan
Write-Host "  ==========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  [1/3] Installing ControlX app..." -ForegroundColor White

Get-Process -Name "ControlXAgent" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 600

if (Test-Path $InstallDir) { Remove-Item -Path $InstallDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item -Recurse -Force (Join-Path $AppSrc "ControlXAgent\*") $InstallDir
if (Test-Path (Join-Path $AppSrc "controlx.ico")) {
    Copy-Item -Force (Join-Path $AppSrc "controlx.ico") (Join-Path $InstallDir "controlx.ico")
}
Copy-Item -Force $PSCommandPath (Join-Path $InstallDir "uninstall.ps1")

$Exe = Join-Path $InstallDir "ControlXAgent.exe"
$Icon = Join-Path $InstallDir "controlx.ico"
$Wsh = New-Object -ComObject WScript.Shell

$sc = $Wsh.CreateShortcut($DesktopShortcut)
$sc.TargetPath = $Exe
$sc.Arguments = "--tray --open-pair"
$sc.WorkingDirectory = $InstallDir
$sc.Description = "ControlX — Control laptop from your phone"
if (Test-Path $Icon) { $sc.IconLocation = $Icon }
$sc.Save()

New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
$sm = $Wsh.CreateShortcut((Join-Path $StartMenuDir "ControlX.lnk"))
$sm.TargetPath = $Exe
$sm.Arguments = "--tray --open-pair"
$sm.WorkingDirectory = $InstallDir
if (Test-Path $Icon) { $sm.IconLocation = $Icon }
$sm.Save()

$un = $Wsh.CreateShortcut((Join-Path $StartMenuDir "Uninstall ControlX.lnk"))
$un.TargetPath = "powershell.exe"
$un.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$InstallDir\uninstall.ps1`" -Uninstall"
$un.Save()

New-Item -Path $UninstallReg -Force | Out-Null
Set-ItemProperty -Path $UninstallReg -Name "DisplayName" -Value "ControlX"
Set-ItemProperty -Path $UninstallReg -Name "DisplayVersion" -Value "1.0.0"
Set-ItemProperty -Path $UninstallReg -Name "Publisher" -Value "ControlX"
Set-ItemProperty -Path $UninstallReg -Name "InstallLocation" -Value $InstallDir
if (Test-Path $Icon) { Set-ItemProperty -Path $UninstallReg -Name "DisplayIcon" -Value $Icon }
Set-ItemProperty -Path $UninstallReg -Name "UninstallString" -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$InstallDir\uninstall.ps1`" -Uninstall"
Set-ItemProperty -Path $UninstallReg -Name "NoModify" -Value 1 -Type DWord
Set-ItemProperty -Path $UninstallReg -Name "NoRepair" -Value 1 -Type DWord
Set-ItemProperty -Path $StartupReg -Name "ControlXAgent" -Value "`"$Exe`" --tray"

Write-Host "  [2/3] Allowing your phone to connect over Wi-Fi..." -ForegroundColor White
Write-Host "        (Please click YES if Windows asks for permission)" -ForegroundColor Yellow
$FwScript = Join-Path $AppSrc "configure_firewall.ps1"
if (Test-Path $FwScript) {
    try {
        Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$FwScript`" -SwitchWifiToPrivate"
    } catch {
        Write-Host "        Skipped permission step. Re-run Setup ControlX if your phone cannot connect." -ForegroundColor Yellow
    }
}

Write-Host "  [3/3] Opening ControlX..." -ForegroundColor Green
Start-Process -FilePath $Exe -ArgumentList "--tray --open-pair"

Write-Host ""
Write-Host "  All done! A QR code page is opening in your browser." -ForegroundColor Green
Write-Host "  Next time, just double-click 'ControlX' on your Desktop." -ForegroundColor White
Write-Host ""
'@
Set-Content -Path (Join-Path $AppInternalDir "install.ps1") -Value $InstallPs1 -Encoding UTF8

# ONE clean file at top level for the user to double-click
$SetupBat = @"
@echo off
title Setup ControlX
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\install.ps1"
echo Press any key to close this window...
pause >nul
"@
Set-Content -Path (Join-Path $StagingDir "Setup ControlX.bat") -Value $SetupBat -Encoding ASCII

# Plain-English 3-step guide (zero technical jargon)
$HowToUse = @"
How to Use ControlX (Super Easy!)
=================================

1. ON YOUR WINDOWS LAPTOP:
   Double-click "Setup ControlX.bat" (click Yes if Windows asks for permission).
   A QR code page will open automatically.

2. ON YOUR ANDROID PHONE (first time only):
   On the laptop QR page, click "1. Get Phone App" and scan the QR code
   with your normal phone camera to download and install ControlX.
   (Or copy "ControlX-Android.apk" to your phone and tap it to install.)

3. CONNECT & CONTROL:
   Make sure your phone and laptop are on the SAME Wi-Fi.
   Open the ControlX app on your phone -> tap "Scan QR Code" -> point at the
   "2. Connect Phone" QR code on your laptop. Done!
"@
Set-Content -Path (Join-Path $StagingDir "How to Use.txt") -Value $HowToUse -Encoding UTF8

Compress-Archive -Path (Join-Path $StagingDir "*") -DestinationPath $ZipPath
Write-Host "Created beginner-friendly release archive: $ZipPath" -ForegroundColor Cyan
