# ControlX — Universal Wireless Laptop Remote Control System

ControlX turns an Android smartphone into a low-latency, secure wireless remote controller for a Windows 10/11 laptop over local Wi-Fi or private remote networks (Tailscale / WireGuard).

- **Download Website:** https://rohitmandal2004.github.io/ControlX/
- **Windows 1-Click Installer:** https://github.com/rohitmandal2004/ControlX/releases/latest/download/ControlX-Setup.exe
- **Android Native App (APK):** https://github.com/rohitmandal2004/ControlX/releases/latest/download/ControlX.apk

## Capabilities

- **Smart Trackpad & Gestures**: Sub-pixel cursor tracking, pointer acceleration, adjustable sensitivity, tap-to-click, right-click, double-click, drag lock, 2-finger scroll & pinch-to-zoom (`Ctrl + Scroll`), 3-finger Windows gestures (`Task View`, `Show Desktop`, `Switch Virtual Desktops`), and haptic feedback.
- **Virtual Keyboard & 123 Numpad**: Full QWERTY touch keyboard, dedicated numeric keypad mode, direct text transmission, sticky modifiers (`Ctrl`, `Alt`, `Shift`, `Win`), quick shortcuts, and custom user macros.
- **Media & Hardware Volume Remote**: Live Windows Now Playing metadata, Play/Pause, Next/Previous track, volume & brightness sliders, fullscreen toggle, and physical Android Volume buttons to adjust laptop volume.
- **Presentation Mode**: Start/exit slideshows, large tactile slide controls, hardware Volume buttons for Next/Previous slide, slide timer, blank screen toggle, and live laser pointer.
- **Remote Screen**: WebRTC screen streaming with multi-monitor selection, adjustable quality/resolution/FPS, and direct touch input over the stream.
- **Two-Way Clipboard & Wi-Fi File Transfer**: Sync clipboard text/OTPs between phone and laptop, drop photos & files straight into `Downloads\ControlX`, and browse/download files from your laptop's `Downloads`, `Desktop`, or `ControlX` folders back to your phone.
- **System Control**: Live CPU, memory, and battery telemetry, running apps, window switching, allowlisted application launcher, and confirmation-gated power controls (`Lock`, `Sleep`, `Restart`, `Shutdown`).
- **Security First**: Local Wi-Fi auto-discovery (UDP `8766`), one-time 6-digit pairing PIN, SHA-256 hashed tokens, token expiration & revocation, replay protection, rate limiting, per-device permissions, connection history, and emergency disconnect.

## Monorepo Layout

```
ControlX/
├── apps/
│   ├── mobile/          # React 19 + Vite + TypeScript + Tailwind + Capacitor Android app
│   └── agent/           # Python 3.13 + FastAPI + WebSockets + WebRTC Windows Agent
├── shared/protocol/     # Versioned JSON protocol schema & TypeScript types
├── site/                # Public download website (deployed via GitHub Pages)
├── docs/                # ARCHITECTURE.md, SECURITY.md, API.md, SETUP.md, DEPLOYMENT.md
└── scripts/             # Windows PyInstaller, Inno Setup installer, firewall & TLS scripts
```

## Quick Install (End Users)

1. **Windows Laptop**: Download and run [`ControlX-Setup.exe`](https://github.com/rohitmandal2004/ControlX/releases/latest/download/ControlX-Setup.exe). It installs ControlX, configures local Wi-Fi access, starts quietly in the system tray, and opens the **Laptop QR Hub**.
2. **Android Phone**: Download and install [`ControlX.apk`](https://github.com/rohitmandal2004/ControlX/releases/latest/download/ControlX.apk) (or scan the QR directly on the Laptop QR Hub).
3. **Connect**: Make sure your phone and laptop are on the same Wi-Fi, open **ControlX**, tap **Scan QR Code**, and point at your laptop screen.

## Documentation

- **Production Deployment (Windows Release, Firewall, Tailscale HTTPS, PWA)**: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **Local Development Setup**: [docs/SETUP.md](docs/SETUP.md)
- **Architecture, Security & API**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SECURITY.md](docs/SECURITY.md), and [docs/API.md](docs/API.md)
