# Configure Windows Defender Firewall rules for ControlX (Private networks ONLY)
# Run in an elevated PowerShell prompt (Run as Administrator)
param(
    [int]$Port = 8765,
    [int]$DiscoveryPort = 8766,
    [switch]$Remove
)

$ErrorActionPreference = "Stop"

$TcpRuleName = "ControlX Agent (Private TCP)"
$UdpRuleName = "ControlX Discovery (Private UDP)"

if ($Remove) {
    Remove-NetFirewallRule -DisplayName $TcpRuleName -ErrorAction SilentlyContinue
    Remove-NetFirewallRule -DisplayName $UdpRuleName -ErrorAction SilentlyContinue
    Write-Host "Removed ControlX firewall rules." -ForegroundColor Yellow
    exit 0
}

# Remove existing rules to keep idempotent
Remove-NetFirewallRule -DisplayName $TcpRuleName -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName $UdpRuleName -ErrorAction SilentlyContinue

New-NetFirewallRule `
    -DisplayName $TcpRuleName `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort $Port `
    -Profile Private `
    -Action Allow | Out-Null

New-NetFirewallRule `
    -DisplayName $UdpRuleName `
    -Direction Inbound `
    -Protocol UDP `
    -LocalPort $DiscoveryPort `
    -Profile Private `
    -Action Allow | Out-Null

Write-Host "Firewall configured (Private profile only):" -ForegroundColor Green
Write-Host "  - TCP $Port (WebSocket / HTTP / PWA)"
Write-Host "  - UDP $DiscoveryPort (Local LAN Discovery)"
