# Provision HTTPS/WSS TLS certificates via Tailscale for secure Android PWA installation & remote access
# Prerequisites: Tailscale installed, signed in, and HTTPS enabled in Tailscale Admin Console -> DNS.
$ErrorActionPreference = "Stop"

$TailscaleBin = (Get-Command tailscale -ErrorAction SilentlyContinue)
if (-not $TailscaleBin) {
    Write-Error "Tailscale CLI not found on PATH. Install Tailscale from https://tailscale.com/download/windows first."
    exit 1
}

$StatusJson = tailscale status --json | ConvertFrom-Json
$DnsName = $StatusJson.Self.DNSName.TrimEnd(".")

if (-not $DnsName) {
    Write-Error "Could not detect Tailscale MagicDNS name. Ensure Tailscale is connected and MagicDNS is enabled."
    exit 1
}

$DataDir = Join-Path $env:LOCALAPPDATA "ControlX"
$CertDir = Join-Path $DataDir "certs"
New-Item -ItemType Directory -Force -Path $CertDir | Out-Null

$CertFile = Join-Path $CertDir "$DnsName.crt"
$KeyFile = Join-Path $CertDir "$DnsName.key"

Write-Host "Requesting TLS certificate for $DnsName via Tailscale..." -ForegroundColor Green
tailscale cert --cert-file "$CertFile" --key-file "$KeyFile" "$DnsName"

$EnvFile = Join-Path $DataDir "controlx.env"
$EnvContent = @"
CONTROLX_HOST=0.0.0.0
CONTROLX_PORT=8765
CONTROLX_DISCOVERY_PORT=8766
CONTROLX_BIND_MODE=private_all
CONTROLX_TLS_CERT=$CertFile
CONTROLX_TLS_KEY=$KeyFile
CONTROLX_LOG_LEVEL=INFO
"@
Set-Content -Path $EnvFile -Value $EnvContent -Encoding UTF8

Write-Host ""
Write-Host "TLS configured successfully!" -ForegroundColor Cyan
Write-Host "Config file: $EnvFile"
Write-Host "Open on Android Chrome: https://$DnsName:8765"
Write-Host "Restart ControlXAgent.exe to activate HTTPS/WSS."
