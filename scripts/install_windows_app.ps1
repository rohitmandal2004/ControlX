# Install ControlX as a native Windows application (Program files, Start Menu, Desktop shortcut, Uninstaller, Firewall)
param(
    [switch]$Uninstall,
    [switch]$SkipFirewall,
    [switch]$EnableStartup = $true
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\ControlX"
$StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\ControlX"
$DesktopShortcut = Join-Path ([Environment]::GetFolderPath("Desktop")) "Click-It.lnk"
$UninstallRegPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ControlX"
$StartupRegPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"

if ($Uninstall) {
    Write-Host "Uninstalling ControlX..." -ForegroundColor Yellow
    Get-Process -Name "ControlXAgent" -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Milliseconds 600
    Remove-ItemProperty -Path $StartupRegPath -Name "ControlXAgent" -ErrorAction SilentlyContinue
    Remove-Item -Path $UninstallRegPath -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $DesktopShortcut -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $StartMenuDir -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path $InstallDir) { Remove-Item -Path $InstallDir -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host "ControlX has been uninstalled cleanly." -ForegroundColor Green
    exit 0
}

$SourceDist = Join-Path $Root "apps\agent\dist\ControlXAgent"
if (-not (Test-Path (Join-Path $SourceDist "ControlXAgent.exe"))) {
    Write-Error "ControlXAgent.exe not found at $SourceDist. Build the Windows bundle first."
    exit 1
}

Write-Host "==> Installing ControlX to $InstallDir ..." -ForegroundColor Cyan
Get-Process -Name "ControlXAgent" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 700

if (Test-Path $InstallDir) { Remove-Item -Path $InstallDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item -Recurse -Force (Join-Path $SourceDist "*") $InstallDir

$IconSource = Join-Path $Root "apps\agent\controlx.ico"
$InstalledIcon = Join-Path $InstallDir "controlx.ico"
if (Test-Path $IconSource) {
    Copy-Item -Force $IconSource $InstalledIcon
}

$ApkSource = Join-Path $Root "release\ControlX.apk"
if (Test-Path $ApkSource) {
    $DlDir = Join-Path $InstallDir "downloads"
    New-Item -ItemType Directory -Force -Path $DlDir | Out-Null
    Copy-Item -Force $ApkSource (Join-Path $DlDir "ControlX.apk")
}

# Copy uninstaller helper
Copy-Item -Force $PSCommandPath (Join-Path $InstallDir "uninstall.ps1")

$InstalledExe = Join-Path $InstallDir "ControlXAgent.exe"
$WshShell = New-Object -ComObject WScript.Shell

# Desktop Shortcut
$sc = $WshShell.CreateShortcut($DesktopShortcut)
$sc.TargetPath = $InstalledExe
$sc.Arguments = "--tray --open-pair"
$sc.WorkingDirectory = $InstallDir
$sc.Description = "Click-It — Control Your Laptop Remotely From Your Phone"
if (Test-Path $InstalledIcon) { $sc.IconLocation = $InstalledIcon }
$sc.Save()

# Start Menu Shortcuts
New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
$sm = $WshShell.CreateShortcut((Join-Path $StartMenuDir "Click-It.lnk"))
$sm.TargetPath = $InstalledExe
$sm.Arguments = "--tray --open-pair"
$sm.WorkingDirectory = $InstallDir
$sm.Description = "Click-It — Control Your Laptop Remotely From Your Phone"
if (Test-Path $InstalledIcon) { $sm.IconLocation = $InstalledIcon }
$sm.Save()

$un = $WshShell.CreateShortcut((Join-Path $StartMenuDir "Uninstall Click-It.lnk"))
$un.TargetPath = "powershell.exe"
$un.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$InstallDir\uninstall.ps1`" -Uninstall"
$un.WorkingDirectory = $InstallDir
$un.Save()

# Register in Windows Installed Apps (Add or Remove Programs)
New-Item -Path $UninstallRegPath -Force | Out-Null
Set-ItemProperty -Path $UninstallRegPath -Name "DisplayName" -Value "Click-It"
Set-ItemProperty -Path $UninstallRegPath -Name "DisplayVersion" -Value "1.2.1"
Set-ItemProperty -Path $UninstallRegPath -Name "Publisher" -Value "Click-It"
Set-ItemProperty -Path $UninstallRegPath -Name "InstallLocation" -Value $InstallDir
if (Test-Path $InstalledIcon) {
    Set-ItemProperty -Path $UninstallRegPath -Name "DisplayIcon" -Value $InstalledIcon
}
Set-ItemProperty -Path $UninstallRegPath -Name "UninstallString" -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$InstallDir\uninstall.ps1`" -Uninstall"
Set-ItemProperty -Path $UninstallRegPath -Name "NoModify" -Value 1 -Type DWord
Set-ItemProperty -Path $UninstallRegPath -Name "NoRepair" -Value 1 -Type DWord

if ($EnableStartup) {
    Set-ItemProperty -Path $StartupRegPath -Name "ControlXAgent" -Value "`"$InstalledExe`" --tray"
}

if (-not $SkipFirewall) {
    $FwScript = Join-Path $Root "scripts\configure_firewall.ps1"
    if (Test-Path $FwScript) {
        Write-Host "==> Configuring Windows Firewall (approve UAC prompt)..." -ForegroundColor Cyan
        try {
            Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$FwScript`" -SwitchWifiToPrivate"
        } catch {
            Write-Warning "Firewall setup was skipped or cancelled. Run Setup-Firewall-Admin.bat later if your phone cannot connect."
        }
    }
}

Write-Host "==> Launching ControlX..." -ForegroundColor Green
Start-Process -FilePath $InstalledExe -ArgumentList "--tray --open-pair"

Write-Host ""
Write-Host "ControlX is installed!" -ForegroundColor Green
Write-Host "  - Installed to: $InstallDir"
Write-Host "  - Desktop & Start Menu shortcuts created"
Write-Host "  - Android APK available at: $ApkSource (and via Laptop Hub QR download)"
