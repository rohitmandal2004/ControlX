# Build standalone Windows ControlX Agent + bundled Android PWA (no terminal required)
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$MobileDir = Join-Path $Root "apps\mobile"
$AgentDir = Join-Path $Root "apps\agent"
$AgentMobileDist = Join-Path $AgentDir "mobile_dist"

Write-Host "==> 1/3 Building Android Mobile PWA..." -ForegroundColor Green
Push-Location $MobileDir
npm ci
npm run build
Pop-Location

Write-Host "==> 2/3 Copying PWA bundle into Agent package..." -ForegroundColor Green
if (Test-Path $AgentMobileDist) {
    Remove-Item -Recurse -Force $AgentMobileDist
}
Copy-Item -Recurse -Force (Join-Path $MobileDir "dist") $AgentMobileDist

Write-Host "==> 3/3 Packaging ControlXAgent.exe via PyInstaller (windowed mode)..." -ForegroundColor Green
Push-Location $AgentDir
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\pyinstaller.exe --noconfirm --clean controlx_agent.spec
Pop-Location

Write-Host ""
Write-Host "Build complete!" -ForegroundColor Cyan
Write-Host "Executable: $AgentDir\dist\ControlXAgent\ControlXAgent.exe"
Write-Host "Run with:   $AgentDir\dist\ControlXAgent\ControlXAgent.exe --tray"
