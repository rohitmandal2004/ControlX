# ControlX Production Deployment Guide

This guide covers deploying **ControlX** on your Windows 10/11 laptop and Android smartphone for both **Local Wi-Fi** and **Remote (Tailscale / WireGuard)** operation.

> **Why does the Agent run on your Windows laptop instead of the cloud?**
> ControlX injects native Win32 mouse/keyboard input (`SendInput`), controls WASAPI audio, reads live hardware telemetry, and captures your physical monitors via WebRTC. The Agent runs directly on your Windows 10/11 laptop and **also serves the Android PWA**—so you do not need any external cloud server or port forwarding.

---

## Option A: Deploy Using GitHub Actions Release (Recommended — Zero Python/Node on Target Laptop)

ControlX includes an automated Windows release pipeline (`.github/workflows/release-windows.yml`) that compiles the React 19 PWA and bundles `ControlXAgent.exe` (windowed mode, no terminal window) into a single ZIP file.

### 1. Trigger a Windows Release Build
Either tag a release:
```bash
git tag v1.0.0
git push origin v1.0.0
```
Or open **GitHub → Actions → Release Windows Bundle → Run workflow**.

### 2. Install on Your Windows 10/11 Laptop
1. Download `ControlX-Windows-x64-v1.0.0.zip` from GitHub Releases (or the workflow Artifacts).
2. Extract it to a permanent folder, e.g. `C:\Program Files\ControlX\` or `C:\Users\<You>\Apps\ControlX\`.
3. Open **PowerShell as Administrator** inside the extracted folder and configure the Private firewall:
   ```powershell
   .\configure_firewall.ps1
   ```
4. Launch ControlX silently in the Windows System Tray (no terminal window):Hello ControlX!
abc   
   ```powershell
   .\ControlXAgent\ControlXAgent.exe --tray
   ```
5. Right-click the green **ControlX** icon in your Windows system tray and enable **"Start on Windows Login"**.

---

## Option B: Build Locally on Windows 10/11

If you prefer building directly on your Windows laptop (requires Python 3.13+ and Node.js 22+):

```powershell
git clone https://github.com/rohitmandal2004/ControlX.git
cd ControlX

# 1. Build React 19 PWA + Package ControlXAgent.exe (PyInstaller console=False)
.\scripts\build_windows.ps1

# 2. (Admin PowerShell) Allow TCP 8765 & UDP 8766 on Private networks only
.\scripts\configure_firewall.ps1

# 3. Register automatic startup on Windows login
.\scripts\install_startup.ps1

# 4. Launch silently in the system tray
.\apps\agent\dist\ControlXAgent\ControlXAgent.exe --tray
```

---

## Option C: Enable Secure Remote Access + HTTPS/WSS (Tailscale)

To control your laptop from **anywhere** (4G/5G or another Wi-Fi) with full Android PWA installability and end-to-end TLS encryption:

1. Install **Tailscale** on both your Windows 10/11 laptop and your Android smartphone, and sign in to the same Tailscale account.
2. In the [Tailscale Admin Console → DNS](https://login.tailscale.com/admin/dns), enable **MagicDNS** and **HTTPS Certificates**.
3. On your Windows laptop, run:
   ```powershell
   .\scripts\setup_tailscale_tls.ps1
   ```
   This automatically provisions a valid Let's Encrypt TLS certificate for `<laptop>.<tailnet>.ts.net` and writes `%LOCALAPPDATA%\ControlX\controlx.env`.
4. Restart `ControlXAgent.exe --tray`.
5. Open `https://<laptop>.<tailnet>.ts.net:8765` in Android Chrome.

### Using WireGuard Instead of Tailscale
If you run your own WireGuard server:
- Connect both the Windows laptop and Android phone to your WireGuard tunnel.
- ControlX automatically detects `wg*` / `WireGuard` adapters and displays the WireGuard IP under `/api/v1/diagnostics`.
- Connect from Android using `http://<laptop-wg-ip>:8765` (or configure `CONTROLX_TLS_CERT` / `CONTROLX_TLS_KEY` in `%LOCALAPPDATA%\ControlX\controlx.env`).

---

## Android PWA Installation & First Pairing

1. Ensure `ControlXAgent.exe --tray` is running on your Windows laptop.
2. Right-click the ControlX tray icon to view:
   - Your **LAN IP** (e.g. `192.168.1.42:8765`) or **Tailscale IP / MagicDNS**.
   - Your one-time **6-digit Pairing PIN** (rotates every 5 minutes).
3. On your Android phone, open **Google Chrome** and go to:
   - **Local Wi-Fi**: `http://<laptop-lan-ip>:8765`
   - **Remote (Tailscale HTTPS)**: `https://<laptop>.<tailnet>.ts.net:8765`
4. Tap Chrome's menu (`⋮`) → **Add to Home screen** → **Install** to install ControlX as a full-screen Android app.
5. Open **ControlX**, tap **Pair with Windows Laptop**, select **Local Wi-Fi** or **Tailscale / WG**, tap **Test Reachability**, enter the 6-digit PIN, and tap **Pair & Connect**.

---

## Configuration Reference (`controlx.env`)

Place `controlx.env` in `%LOCALAPPDATA%\ControlX\controlx.env` (Windows) or `~/.controlx/controlx.env` (Linux). See [controlx.env.example](../apps/agent/controlx.env.example) for all keys:

| Variable | Default | Description |
| --- | --- | --- |
| `CONTROLX_HOST` | `0.0.0.0` | Interface bind address |
| `CONTROLX_PORT` | `8765` | HTTP / WebSocket / PWA port |
| `CONTROLX_DISCOVERY_PORT` | `8766` | Local LAN UDP discovery port |
| `CONTROLX_TOKEN_TTL_DAYS` | `30` | Paired device token lifetime |
| `CONTROLX_PIN_TTL_SECONDS` | `300` | One-time pairing PIN expiration |
| `CONTROLX_TLS_CERT` | *(unset)* | Path to TLS certificate (enables HTTPS/WSS) |
| `CONTROLX_TLS_KEY` | *(unset)* | Path to TLS private key |
| `CONTROLX_LOG_LEVEL` | `INFO` | Rotating log verbosity (`%LOCALAPPDATA%\ControlX\logs`) |

---

## Production Security Checklist

- [ ] **Never port-forward** port `8765` on your home router to the public internet. Always use **Tailscale** or **WireGuard** for remote access.
- [ ] Verify Windows Firewall rules apply to the **Private** profile only (`configure_firewall.ps1`).
- [ ] Periodically review paired devices and connection history in **ControlX → Security & Network** and revoke unused devices.
- [ ] Keep **Emergency Disconnect** handy in the Windows tray menu or Android Security screen if a phone is ever lost.

---

## Troubleshooting

| Symptom | Resolution |
| --- | --- |
| Phone cannot reach laptop on Wi-Fi | Ensure Windows network profile is set to **Private** (Settings → Network & Internet → Wi-Fi) and run `.\scripts\configure_firewall.ps1` as Administrator. |
| "Add to Home screen" installs shortcut instead of standalone PWA | Use Tailscale HTTPS (`.\scripts\setup_tailscale_tls.ps1`) so Chrome treats the origin as a secure context (`https://`). |
| Input does not work inside Task Manager / UAC dialogs | Windows UIPI blocks standard-privilege apps from injecting input into elevated Administrator windows. This is an intentional Windows security boundary. |
| Brightness slider has no effect on external monitor | DDC/CI brightness depends on monitor hardware; built-in laptop displays are supported natively via WMI. |
