# ControlX — Universal Wireless Laptop Remote Control System

ControlX turns an Android smartphone into a low-latency, secure wireless remote controller for a Windows 10/11 laptop over local Wi-Fi or private remote networks (Tailscale / WireGuard).

## Capabilities

- **Smart Touchpad**: Smooth relative cursor control, pointer acceleration, adjustable sensitivity, tap-to-click, right-click, double-click, two-finger scroll, drag-and-drop, and Android haptic feedback.
- **Virtual Keyboard**: Full QWERTY touch keyboard, direct text transmission, sticky modifiers (`Ctrl`, `Alt`, `Shift`, `Win`), common shortcuts, and custom user macros.
- **Media Control**: Play/Pause, Next/Previous track, volume & mute control, brightness adjustment, and fullscreen toggle.
- **System Control**: Live CPU, memory, and battery telemetry, running apps, window switching, allowlisted application launcher, and confirmation-gated power controls (`Lock`, `Sleep`, `Restart`, `Shutdown`).
- **Presentation Mode**: Start/exit slideshows, large tactile slide navigation, presentation timer, blank screen toggles, and live laser pointer.
- **Remote Screen**: WebRTC screen streaming with multi-monitor selection, adjustable quality/resolution/FPS, and direct touch input over the stream.
- **Security First**: One-time 6-digit pairing PIN, SHA-256 hashed cryptographic tokens, token expiration & revocation, replay protection, rate limiting, per-device permissions, connection history, and emergency disconnect.

## Monorepo Layout

```
controlx/
├── apps/
│   ├── mobile/          # React 19 + Vite + TypeScript + Tailwind + Framer Motion PWA
│   └── agent/           # Python 3.13 + FastAPI + WebSockets + WebRTC Windows Agent
├── shared/protocol/     # Versioned JSON protocol schema & TypeScript types
├── docs/                # ARCHITECTURE.md, SECURITY.md, API.md, SETUP.md
└── scripts/             # Windows PyInstaller packaging, startup & dev scripts
```

## Quick Start & Deployment

1. **One-Time Firewall Setup (Windows)**: Double-click `Setup-Firewall-Admin.bat` (allows TCP `8765` & UDP `8766` on Private networks and switches home Wi-Fi to Private).
2. **Launch ControlX on Laptop**: Double-click `Start-ControlX.bat` — starts silently in the Windows System Tray and opens the **Local QR Pairing Hub** (`http://127.0.0.1:8765/local/pair`).
3. **Connect from Smartphone (Android / iOS)**: Scan the QR code with your phone camera, tap **Pair & Connect**, and optionally tap **Add to Home Screen** to install as a full-screen remote app.

- **Production Deployment (Windows Release, Firewall, Tailscale HTTPS, PWA)**: See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
- **Local Development Setup**: See [docs/SETUP.md](docs/SETUP.md).
- **Architecture, Security & API**: See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SECURITY.md](docs/SECURITY.md), and [docs/API.md](docs/API.md).
