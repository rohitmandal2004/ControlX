# Register ControlXAgent to start automatically on Windows user login (no terminal window)
param(
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$ExePath = Join-Path $Root "apps\agent\dist\ControlXAgent\ControlXAgent.exe"
$RegPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$Name = "ControlXAgent"

if ($Uninstall) {
    Remove-ItemProperty -Path $RegPath -Name $Name -ErrorAction SilentlyContinue
    Write-Host "Removed ControlXAgent from Windows startup." -ForegroundColor Yellow
    exit 0
}

if (-not (Test-Path $ExePath)) {
    Write-Error "ControlXAgent.exe not found at $ExePath. Run .\scripts\build_windows.ps1 first."
    exit 1
}

Set-ItemProperty -Path $RegPath -Name $Name -Value "`"$ExePath`" --tray"
Write-Host "Registered ControlXAgent for automatic Windows startup." -ForegroundColor Green
