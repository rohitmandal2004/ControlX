# Click-It — Control Your Laptop Remotely From Your Phone

Click-It turns your smartphone into a low-latency, secure wireless remote controller for your laptop over local Wi-Fi or private remote networks (Tailscale / WireGuard).

- **Live Website:** https://rohitmandal2004.github.io/ControlX/
- **Windows 1-Click Installer:** https://github.com/rohitmandal2004/ControlX/releases/latest/download/Click-It-Setup.exe
- **macOS App (`Click-It.app`):** https://github.com/rohitmandal2004/ControlX/releases/latest/download/Click-It-macOS.zip
- **Android Native App (APK):** https://github.com/rohitmandal2004/ControlX/releases/latest/download/Click-It.apk
- **iPhone & iPad (iOS):** Scan your Windows or Mac QR code with the Camera app and tap **Share → Add to Home Screen** in Safari.

## Capabilities

- **Precision Trackpad & Multi-Touch Gestures**: Sub-pixel cursor tracking, pointer acceleration, adjustable sensitivity, tap-to-click, right-click, double-click, drag lock, 2-finger scroll & pinch-to-zoom (`Ctrl + Scroll`), 3-finger Windows gestures (`Task View`, `Show Desktop`, `Switch Virtual Desktops`), and haptic feedback.
- **Virtual Keyboard & 123 Numpad**: Full QWERTY touch keyboard, dedicated numeric keypad mode, direct text transmission, sticky modifiers (`Ctrl`, `Alt`, `Shift`, `Win`), quick shortcuts, and custom user macros.
- **Media & Hardware Volume Remote**: Live Windows Now Playing metadata, Play/Pause, Next/Previous track, volume & brightness sliders, fullscreen toggle, and physical Android Volume buttons to adjust laptop volume.
- **Presentation Mode**: Start/exit slideshows, large tactile slide controls, hardware Volume buttons for Next/Previous slide, slide timer, blank screen toggle, and live laser pointer.
- **Remote Screen**: WebRTC screen streaming with multi-monitor selection, adjustable quality/resolution/FPS, and direct touch input over the stream.
- **Two-Way Clipboard & Wi-Fi File Transfer**: Sync clipboard text/OTPs between phone and laptop, drop photos & files straight into your laptop's Downloads folder, and browse/download files from your laptop back to your phone.
- **System Control**: Live CPU, memory, and battery telemetry, running apps, window switching, allowlisted application launcher, and confirmation-gated power controls (`Lock`, `Sleep`, `Restart`, `Shutdown`).
- **Local-First Security**: Local Wi-Fi auto-discovery (UDP `8766`), one-time 6-digit pairing PIN, SHA-256 hashed tokens, token expiration & revocation, replay protection, rate limiting, per-device permissions, connection history, and emergency disconnect.

## Quick Install

1. **Windows Laptop**: Download and run [`Click-It-Setup.exe`](https://github.com/rohitmandal2004/ControlX/releases/latest/download/Click-It-Setup.exe). It installs Click-It, configures local Wi-Fi access, starts quietly in the system tray, and opens your **Laptop QR Hub**.
2. **Android Phone**: Download and install [`Click-It.apk`](https://github.com/rohitmandal2004/ControlX/releases/latest/download/Click-It.apk) (or scan the QR directly on the Laptop QR Hub).
3. **iPhone / iPad**: Scan the Laptop QR code with the Camera app to open in Safari, then tap **Share → Add to Home Screen**.
4. **macOS**: Control a Windows PC directly from Safari/Chrome, or run the Python host agent (`docs/SETUP.md`).

## Documentation

- **Production Deployment (Windows Release, Firewall, Tailscale HTTPS, PWA)**: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **Local Development Setup**: [docs/SETUP.md](docs/SETUP.md)
- **Architecture, Security & API**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SECURITY.md](docs/SECURITY.md), and [docs/API.md](docs/API.md)
