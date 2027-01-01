# ControlX Architecture

## Overview

ControlX is a split-architecture wireless remote-control system consisting of two primary components communicating over a versioned JSON WebSocket protocol (`v1.0.0`) and optional WebRTC media transport:

1. **Windows Laptop Agent (`apps/agent`)**: A lightweight Python 3.13 / FastAPI asynchronous daemon running silently in the background (with a Windows system tray interface and zero required open terminals).
2. **Android Mobile Controller (`apps/mobile`)**: A mobile-first React 19 + TypeScript + Tailwind CSS Progressive Web App (PWA) designed for Chrome on Android and installable directly to the home screen.

## High-Level Topology

```
┌─────────────────────────────────┐        WebSocket (Control v1.0.0)       ┌──────────────────────────────────┐
│     Android Smartphone (PWA)    │ ◄─────────────────────────────────────► │      Windows Laptop Agent        │
│                                 │        WebRTC (Optional Screen)         │                                  │
│  - Touchpad / Keyboard / Media  │ ◄═════════════════════════════════════► │  - FastAPI + Uvicorn (Async)     │
│  - System / Presentation / View │                                         │  - Win32 SendInput / System APIs │
│  - Local Wi-Fi OR Tailscale/WG  │                                         │  - aiortc + mss Screen Capture   │
└─────────────────────────────────┘                                         └──────────────────────────────────┘
```

## Network Modes

### 1. Local Mode (LAN / Wi-Fi)
- The agent advertises itself via mDNS/Zeroconf (`_controlx._tcp.local.`) and responds to local UDP discovery broadcasts on port `8766`.
- Mobile clients connect directly to the laptop's private LAN IP (e.g., `192.168.x.x:8765`).
- Automatic exponential-backoff reconnection handles brief Wi-Fi drops.

### 2. Remote Mode (Tailscale / WireGuard)
- The agent automatically detects private overlay interfaces:
  - **Tailscale**: `100.64.0.0/10` (CGNAT) and `tailscale0` / `Tailscale` adapters.
  - **WireGuard**: `wg*` / `WireGuard` adapters.
- The agent is **never** intended to be exposed directly to the public internet. Instead, both the Android device and Windows laptop join the user's private Tailscale or WireGuard mesh, and the mobile app connects using the laptop's private overlay IP or MagicDNS hostname.
- The `/api/v1/diagnostics` endpoint exposes detected LAN, Tailscale, and WireGuard addresses and active connection classification (`local`, `tailscale`, `wireguard`).

## Agent Internal Modules

- `app/api/`: REST endpoints for pairing, device management, connection history, capabilities, and network diagnostics.
- `app/websocket/`: Authenticated WebSocket gateway, protocol validation, heartbeat, duplicate/replay guard, and command router.
- `app/controllers/`:
  - `input_controller.py`: Low-latency native Win32 `SendInput` mouse & keyboard injection (with safe cross-platform headless fallback for Linux CI/testing).
  - `media_controller.py`: Media transport keys, master volume/mute (`pycaw` on Windows), and display brightness (`screen_brightness_control`).
  - `system_controller.py`: Real telemetry via `psutil`, running process & window enumeration, strict allowlist app launching, and confirmation-gated power actions (`lock`, `sleep`, `restart`, `shutdown`).
  - `presentation_controller.py`: PowerPoint/presentation slide navigation, start/exit, blank screen, and live laser pointer coordinates.
- `app/streaming/`: Real `aiortc` WebRTC peer management and `mss` multi-monitor screen capture with dynamic quality/resolution adaptation and normalized remote-input mapping.
- `app/security/`: One-time pairing PIN manager, SHA-256 hashed bearer token store, token-bucket rate limiter, replay protection cache, and permission enforcement.
- `app/system/`: Windows startup registry integration (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`), network interface detector, and mDNS announcer.
- `app/tray.py`: Optional `pystray` background tray icon for silent terminal-free operation on Windows.

## Communication Protocol (`shared/protocol/`)

Every command envelope contains:
- `version`: `"1.0.0"`
- `request_id`: Unique ID per command (enforces duplicate & replay rejection)
- `type`: Namespaced command identifier
- `payload`: Strictly validated command parameters
- `timestamp`: Client UTC milliseconds (enforced within a ±30s freshness window)
- `auth`: `{ token_id, session_id }` matching the authenticated WebSocket session

## Platform Limitations & Mitigations

- **Windows UAC / Elevated Windows**: Standard user processes cannot inject input into elevated (Administrator) windows due to Windows UIPI. Running the agent at standard user privilege is recommended for security; elevated windows cannot be controlled unless the user explicitly runs the agent with elevated privileges.
- **Brightness Control on External Desktop Monitors**: DDC/CI brightness control depends on monitor hardware support; laptop built-in displays work reliably via WMI/`screen-brightness-control`. When unsupported, the agent returns a structured error rather than faking success.
- **Android Haptics**: `navigator.vibrate()` is supported in Chrome on Android and degrades silently on unsupported browsers.
