# Configure Windows Defender Firewall rules for ControlX
# Run in an elevated PowerShell prompt (Run as Administrator)
param(
    [int]$Port = 8765,
    [int]$DiscoveryPort = 8766,
    [switch]$SwitchWifiToPrivate,
    [switch]$AllowCurrentProfile,
    [switch]$Remove
)

$ErrorActionPreference = "Stop"

$TcpRuleName = "ControlX Agent (TCP)"
$UdpRuleName = "ControlX Discovery (UDP)"
$LegacyTcpRule = "ControlX Agent (Private TCP)"
$LegacyUdpRule = "ControlX Discovery (Private UDP)"

if ($Remove) {
    Remove-NetFirewallRule -DisplayName $TcpRuleName -ErrorAction SilentlyContinue
    Remove-NetFirewallRule -DisplayName $UdpRuleName -ErrorAction SilentlyContinue
    Remove-NetFirewallRule -DisplayName $LegacyTcpRule -ErrorAction SilentlyContinue
    Remove-NetFirewallRule -DisplayName $LegacyUdpRule -ErrorAction SilentlyContinue
    Write-Host "Removed ControlX firewall rules." -ForegroundColor Yellow
    exit 0
}

# Optionally switch active Wi-Fi profile from Public to Private (recommended for home Wi-Fi)
$ActiveProfiles = Get-NetConnectionProfile -ErrorAction SilentlyContinue
$HasPublic = $false
foreach ($prof in $ActiveProfiles) {
    if ($prof.NetworkCategory -eq "Public") {
        $HasPublic = $true
        if ($SwitchWifiToPrivate) {
            Write-Host "Switching network '$($prof.Name)' ($($prof.InterfaceAlias)) from Public to Private..." -ForegroundColor Cyan
            Set-NetConnectionProfile -InterfaceIndex $prof.InterfaceIndex -NetworkCategory Private
            $HasPublic = $false
        }
    }
}

$Profiles = @("Private")
if ($AllowCurrentProfile -and $HasPublic) {
    $Profiles = @("Private", "Public")
}

# Remove existing rules to keep idempotent
Remove-NetFirewallRule -DisplayName $TcpRuleName -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName $UdpRuleName -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName $LegacyTcpRule -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName $LegacyUdpRule -ErrorAction SilentlyContinue

New-NetFirewallRule `
    -DisplayName $TcpRuleName `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort $Port `
    -Profile $Profiles `
    -Action Allow | Out-Null

New-NetFirewallRule `
    -DisplayName $UdpRuleName `
    -Direction Inbound `
    -Protocol UDP `
    -LocalPort $DiscoveryPort `
    -Profile $Profiles `
    -Action Allow | Out-Null

Write-Host "Firewall configured (Profiles: $($Profiles -join ', ')):" -ForegroundColor Green
Write-Host "  - TCP $Port (WebSocket / HTTP / PWA)"
Write-Host "  - UDP $DiscoveryPort (Local LAN Discovery)"

if ($HasPublic -and -not $AllowCurrentProfile) {
    Write-Host ""
    Write-Host "WARNING: Your active Wi-Fi is currently set to 'Public'." -ForegroundColor Yellow
    Write-Host "Windows Firewall will block your smartphone until you either:" -ForegroundColor Yellow
    Write-Host "  1) Set your home Wi-Fi to Private in Windows Settings -> Network & Internet -> Wi-Fi" -ForegroundColor Yellow
    Write-Host "  2) Or re-run: .\scripts\configure_firewall.ps1 -SwitchWifiToPrivate" -ForegroundColor Yellow
}
