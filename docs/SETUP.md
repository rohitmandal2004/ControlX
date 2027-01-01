# ControlX Setup & Installation Guide

## Prerequisites

- **Windows Laptop**: Windows 10/11, Python 3.13 (or 3.12+).
- **Android Smartphone**: Chrome 120+ on Android.
- **Remote Networking (Optional)**: [Tailscale](https://tailscale.com) or WireGuard installed on both the Windows laptop and Android phone.

---

## 1. Build the Mobile PWA (Once)

```bash
cd controlx/apps/mobile
npm install
npm run build
```

The Windows agent automatically serves `apps/mobile/dist` at `http://<laptop-ip>:8765`, so you do not need a separate web server.

---

## 2. Run the Windows Agent (Development)

```powershell
cd controlx\apps\agent
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m app.main --tray
```

When launched with `--tray`, ControlX runs in the Windows system tray and displays the 6-digit pairing PIN and local/Tailscale addresses.

---

## 3. Package as a Standalone Windows Executable (No Terminal Window)

Run the PowerShell packaging script on Windows:

```powershell
cd controlx
.\scripts\build_windows.ps1
```

This builds `apps\agent\dist\ControlXAgent\ControlXAgent.exe` using PyInstaller (`console=False`) so it runs silently without opening a terminal window.

### Enable Automatic Windows Startup

Either toggle **"Start on Windows Login"** from the ControlX system tray menu, or run:

```powershell
.\scripts\install_startup.ps1
```

---

## 4. Install the Android PWA

1. Ensure the Windows agent is running.
2. Open Chrome on your Android phone and navigate to:
   - **Local Wi-Fi**: `http://<laptop-lan-ip>:8765`
   - **Remote (Tailscale)**: `http://<laptop-tailscale-ip>:8765` (or `https://<magicdns-name>:8765` if TLS is configured)
3. Tap the Chrome menu (`⋮`) → **Add to Home screen** → **Install**.
4. Launch **ControlX** from your Android home screen.
5. Enter the 6-digit pairing PIN shown on your Windows laptop tray.

---

## 5. Remote Networking Setup (Tailscale / WireGuard)

1. Install **Tailscale** on your Windows 10/11 laptop and sign in.
2. Install **Tailscale** from the Google Play Store on your Android phone and sign in to the same tailnet.
3. ControlX automatically detects the `100.64.0.0/10` Tailscale interface.
4. In the ControlX Android app, open **Device Pairing** → select **Remote (Tailscale / WireGuard)** → enter your laptop's `100.x.y.z` Tailscale IP (or MagicDNS name) and port `8765`.
5. You can now control your laptop securely over 4G/5G or any external Wi-Fi without opening firewall ports on your router.

---

## 6. Windows Firewall Rule

Allow inbound TCP port `8765` (WebSocket/HTTP) and UDP port `8766` (LAN discovery) on **Private** networks only:

```powershell
New-NetFirewallRule -DisplayName "ControlX Agent (Private)" -Direction Inbound -Protocol TCP -LocalPort 8765 -Profile Private -Action Allow
New-NetFirewallRule -DisplayName "ControlX Discovery (Private)" -Direction Inbound -Protocol UDP -LocalPort 8766 -Profile Private -Action Allow
```
