"""Localhost-only desktop pairing dashboard with offline SVG QR code generation."""
from __future__ import annotations

import socket
import urllib.parse
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse

from app import __version__
from app.api.routes import _require_local_client
from app.system.network import detect_network_interfaces
from app.system.startup import is_startup_enabled

local_ui_router = APIRouter(tags=["local-ui"])


def render_qr_svg(data: str) -> str:
    """Generate a crisp, self-contained inline SVG QR code without external calls."""
    try:
        import qrcode

        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=1,
            border=2,
        )
        qr.add_data(data)
        qr.make(fit=True)
        matrix = qr.get_matrix()
        size = len(matrix)
        rects = [
            f"M{x},{y}h1v1h-1z"
            for y, row in enumerate(matrix)
            for x, cell in enumerate(row)
            if cell
        ]
        path_d = "".join(rects)
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" '
            f'shape-rendering="crispEdges" role="img" aria-label="ControlX Pairing QR Code">'
            f'<rect width="{size}" height="{size}" fill="#ffffff"/>'
            f'<path d="{path_d}" fill="#0a0d0c"/>'
            f"</svg>"
        )
    except Exception:
        return ""


def build_pairing_payload(request: Request, network: str = "lan") -> dict[str, Any]:
    settings = request.app.state.settings
    net = detect_network_interfaces()
    pin, ttl = request.app.state.security.get_active_pin()
    use_tls = bool(settings.tls_cert_path and settings.tls_key_path)
    scheme = "https" if use_tls else "http"

    lan_ip = net.get("primary_lan_ip")
    ts_ip = net.get("primary_tailscale_ip")
    wg_ip = net.get("primary_wireguard_ip")

    if network == "tailscale" and ts_ip:
        target_host = ts_ip
        active_net = "tailscale"
    elif network == "wireguard" and wg_ip:
        target_host = wg_ip
        active_net = "wireguard"
    else:
        target_host = lan_ip or ts_ip or wg_ip or "127.0.0.1"
        active_net = "lan"

    base_url = f"{scheme}://{target_host}:{settings.port}"
    query = urllib.parse.urlencode(
        {
            "host": target_host,
            "port": str(settings.port),
            "pin": pin,
            "tls": "1" if use_tls else "0",
            "mode": "remote" if active_net in ("tailscale", "wireguard") else "local",
        }
    )
    qr_url = f"{base_url}/?{query}"
    apk_url = f"{base_url}/download/ControlX.apk"

    from app.server import resolve_android_apk

    apk_available = resolve_android_apk() is not None

    return {
        "hostname": socket.gethostname(),
        "version": __version__,
        "port": settings.port,
        "use_tls": use_tls,
        "active_network": active_net,
        "lan_ip": lan_ip,
        "tailscale_ip": ts_ip,
        "wireguard_ip": wg_ip,
        "base_url": base_url,
        "qr_url": qr_url,
        "qr_svg": render_qr_svg(qr_url),
        "apk_available": apk_available,
        "apk_url": apk_url,
        "apk_qr_svg": render_qr_svg(apk_url) if apk_available else "",
        "pin": pin,
        "expires_in_seconds": ttl,
        "active_sessions": request.app.state.ws_manager.active_session_count(),
        "devices": request.app.state.security.list_devices(),
        "startup_enabled": is_startup_enabled(),
    }


@local_ui_router.get("/api/v1/local/pairing-qr")
async def get_local_pairing_qr(request: Request, network: str = "lan") -> dict[str, Any]:
    _require_local_client(request)
    return build_pairing_payload(request, network=network)


@local_ui_router.delete("/api/v1/local/devices/{token_id}")
async def local_revoke_device(token_id: str, request: Request) -> dict[str, Any]:
    _require_local_client(request)
    ok = request.app.state.security.revoke_device(token_id)
    disconnected = await request.app.state.ws_manager.disconnect_token(token_id, reason="device_revoked")
    return {"revoked": ok, "disconnected_sessions": disconnected}


@local_ui_router.post("/api/v1/local/emergency-disconnect")
async def local_emergency_disconnect(request: Request) -> dict[str, Any]:
    _require_local_client(request)
    return await request.app.state.ws_manager.emergency_disconnect_all(revoke_all=False, lock_workstation=False)


PAIRING_PAGE_HTML = r"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="icon" type="image/svg+xml" href="/icon-192.svg" />
  <title>ControlX — Connect Your Phone</title>
  <style>
    :root {
      --bg: #000000;
      --surface: #1C1C1E;
      --elevated: #2C2C2E;
      --border: rgba(255, 255, 255, 0.09);
      --text: #FFFFFF;
      --muted: rgba(235, 235, 245, 0.62);
      --blue: #0A84FF;
      --green: #30D158;
      --red: #FF453A;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background-color: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 24px 16px;
    }
    .wrap { width: 100%; max-width: 840px; }
    header {
      display: flex; align-items: center; justify-content: space-between; gap: 14px;
      margin-bottom: 20px; flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .logo {
      width: 56px; height: 56px; display: block; flex-shrink: 0;
      filter: drop-shadow(0 6px 16px rgba(0,0,0,0.55));
    }
    .logo svg { width: 100%; height: 100%; display: block; }
    h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.03em; }
    .sub { color: var(--muted); font-size: 13px; margin-top: 2px; }
    .pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 9px 15px;
      border-radius: 999px; background: var(--surface);
      border: 0.5px solid rgba(255,255,255,0.1);
      box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.12);
      font-size: 13px; font-weight: 600;
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: rgba(255,255,255,0.3); }
    .dot.live { background: var(--green); }
    .connected-banner {
      display: none; align-items: center; justify-content: space-between; gap: 12px;
      margin-bottom: 18px; padding: 14px 18px; border-radius: 16px;
      background: rgba(48, 209, 88, 0.14); border: 1px solid rgba(48, 209, 88, 0.32);
      color: #D8FFE4; font-size: 14px;
    }
    .connected-banner.show { display: flex; }
    .grid { display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 18px; }
    @media (max-width: 740px) { .grid { grid-template-columns: 1fr; } }
    .card {
      background: linear-gradient(180deg, #202023 0%, #19191C 100%);
      border: 0.5px solid rgba(255,255,255,0.1);
      box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.12), 0 12px 32px rgba(0,0,0,0.45);
      border-radius: 22px;
      padding: 24px;
    }
    .step-bar {
      display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px;
      border-radius: 12px; background: rgba(118,118,128,0.24); margin-bottom: 16px;
    }
    .step-btn {
      padding: 10px 12px; border-radius: 9px; border: none; background: transparent;
      color: var(--muted); font-size: 13px; font-weight: 600; cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease;
    }
    .step-btn.active {
      background: var(--blue); color: #FFFFFF;
      box-shadow: inset 0 0.5px 0 rgba(255,255,255,0.28), 0 2px 8px rgba(10,132,255,0.28);
    }
    .qr-title { text-align: center; font-size: 17px; font-weight: 700; letter-spacing: -0.02em; margin: 4px 0 6px; }
    .qr-desc { text-align: center; font-size: 13px; color: var(--muted); margin: 0 0 14px; line-height: 1.45; }
    .qr-box {
      background: #ffffff; border-radius: 18px; padding: 14px; width: 236px; height: 236px;
      margin: 0 auto 14px; display: flex; align-items: center; justify-content: center;
      color: #000; font-size: 13px; font-weight: 600;
    }
    .qr-box svg { width: 100%; height: 100%; display: block; }
    .url-box {
      padding: 10px 14px; border-radius: 12px; background: #121214;
      border: 1px solid var(--border); font-family: ui-monospace, "SF Mono", Consolas, monospace;
      font-size: 12px; color: rgba(255,255,255,0.85); word-break: break-all; text-align: center;
    }
    .pin-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      background: var(--elevated); border-radius: 14px; padding: 12px 14px; margin-top: 12px;
    }
    .pin {
      font-family: ui-monospace, "SF Mono", Consolas, monospace; font-variant-numeric: tabular-nums;
      font-size: 26px; font-weight: 700; letter-spacing: 0.24em; color: var(--blue);
    }
    .ttl { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .tabs {
      display: flex; gap: 3px; margin-bottom: 12px; padding: 3px;
      border-radius: 10px; background: var(--elevated);
    }
    .tab {
      flex: 1; padding: 7px 10px; border-radius: 8px; border: none;
      background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .tab.active { background: #3A3A3C; color: #fff; }
    button.btn {
      padding: 9px 14px; border-radius: 10px; border: none;
      background: #3A3A3C; color: var(--text); font-size: 13px; font-weight: 600;
      cursor: pointer; transition: transform 110ms cubic-bezier(0.23,1,0.32,1), background-color 120ms ease;
    }
    button.btn:active { transform: scale(0.97); }
    button.btn.primary { background: var(--blue); color: #fff; width: 100%; padding: 12px 16px; margin-top: 12px; }
    button.btn.danger { background: rgba(255,69,58,0.18); color: #FF453A; }
    .guide-step {
      display: flex; gap: 12px; align-items: flex-start; padding: 12px;
      border-radius: 14px; background: var(--elevated); margin-bottom: 10px;
    }
    .num {
      width: 26px; height: 26px; border-radius: 50%; background: var(--blue); color: #fff;
      font-size: 13px; font-weight: 700; display: grid; place-items: center; flex-shrink: 0;
    }
    .guide-step h3 { margin: 0 0 3px; font-size: 14px; font-weight: 600; }
    .guide-step p { margin: 0; font-size: 12px; color: var(--muted); line-height: 1.45; }
    .section-h {
      margin: 18px 0 10px; font-size: 11px; font-weight: 600; text-transform: uppercase;
      letter-spacing: 0.05em; color: var(--muted);
    }
    .device-item {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 10px 12px; border-radius: 12px; background: var(--elevated);
      margin-bottom: 8px; font-size: 13px;
    }
    .device-meta { font-size: 11px; color: var(--muted); font-family: ui-monospace, Consolas, monospace; margin-top: 2px; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 14px; }
    details.help {
      margin-top: 12px; padding: 11px 13px; border-radius: 12px; background: #141416;
      border: 1px solid var(--border); font-size: 12px; color: var(--muted); line-height: 1.55;
    }
    details.help summary { cursor: pointer; font-weight: 600; color: var(--text); }
    .ios-toggle {
      appearance: none; -webkit-appearance: none; width: 46px; height: 28px; border-radius: 999px;
      background: rgba(120,120,128,0.36); position: relative; cursor: pointer;
      transition: background-color 180ms ease; outline: none; flex-shrink: 0;
    }
    .ios-toggle::after {
      content: ""; position: absolute; top: 2px; left: 2px; width: 24px; height: 24px;
      border-radius: 50%; background: #fff; box-shadow: 0 2px 5px rgba(0,0,0,0.32);
      transition: transform 200ms cubic-bezier(0.23,1,0.32,1);
    }
    .ios-toggle:checked { background: var(--green); }
    .ios-toggle:checked::after { transform: translateX(18px); }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <div class="logo">
          <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
              <linearGradient id="cx-bg" x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#26262A"/>
                <stop offset="50%" stop-color="#161619"/>
                <stop offset="100%" stop-color="#0C0C0E"/>
              </linearGradient>
              <linearGradient id="cx-rim" x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.26"/>
                <stop offset="30%" stop-color="#FFFFFF" stop-opacity="0.08"/>
                <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.03"/>
              </linearGradient>
              <linearGradient id="cx-frame" x1="32" y1="11" x2="32" y2="41" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#E5E5EA"/>
                <stop offset="50%" stop-color="#B8B8BE"/>
                <stop offset="100%" stop-color="#7C7C82"/>
              </linearGradient>
              <linearGradient id="cx-screen" x1="12" y1="12" x2="52" y2="40" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#42AEFF"/>
                <stop offset="48%" stop-color="#0A84FF"/>
                <stop offset="100%" stop-color="#0052CC"/>
              </linearGradient>
              <linearGradient id="cx-gloss" x1="11" y1="12" x2="35" y2="35" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/>
                <stop offset="52%" stop-color="#FFFFFF" stop-opacity="0.05"/>
                <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="cx-stand" x1="32" y1="41" x2="32" y2="49" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#98989D"/>
                <stop offset="100%" stop-color="#5A5A5F"/>
              </linearGradient>
              <linearGradient id="cx-cursor" x1="36" y1="26" x2="48" y2="51" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#FFFFFF"/>
                <stop offset="100%" stop-color="#E5E5EA"/>
              </linearGradient>
              <clipPath id="cx-sclip">
                <rect x="11.2" y="13.2" width="41.6" height="25.6" rx="3.8"/>
              </clipPath>
            </defs>
            <rect x="2" y="2" width="60" height="60" rx="14.5" fill="url(#cx-bg)"/>
            <rect x="2.6" y="2.6" width="58.8" height="58.8" rx="13.9" stroke="url(#cx-rim)" stroke-width="1.15"/>
            <path d="M29.4 40.5H34.6L35.4 46.8H28.6L29.4 40.5Z" fill="url(#cx-stand)"/>
            <rect x="23" y="46.4" width="18" height="2.2" rx="1.1" fill="#A1A1A6"/>
            <rect x="9.5" y="11.5" width="45" height="29" rx="5.4" fill="url(#cx-frame)"/>
            <rect x="10.6" y="12.6" width="42.8" height="26.8" rx="4.4" fill="#0B1320"/>
            <g clip-path="url(#cx-sclip)">
              <rect x="11.2" y="13.2" width="41.6" height="25.6" rx="3.8" fill="url(#cx-screen)"/>
              <path d="M11.2 13.2H37.5L22.5 38.8H11.2V13.2Z" fill="url(#cx-gloss)"/>
              <circle cx="36" cy="27" r="2.1" fill="#FFFFFF" fill-opacity="0.9"/>
              <circle cx="36" cy="27" r="5.8" stroke="#FFFFFF" stroke-opacity="0.62" stroke-width="1.35"/>
              <circle cx="36" cy="27" r="10.5" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="1.2"/>
              <circle cx="36" cy="27" r="15.5" stroke="#FFFFFF" stroke-opacity="0.11" stroke-width="1"/>
            </g>
            <path d="M36.3 27.6C36.3 26.85 37.18 26.44 37.76 26.92L50.4 37.4C51.02 37.92 50.73 38.94 49.93 39.04L44.2 39.78L47.25 46.05C47.54 46.64 47.3 47.36 46.7 47.65L44.65 48.65C44.06 48.94 43.34 48.7 43.05 48.1L40.02 41.9L37.3 44.62C36.76 45.16 35.84 44.78 35.84 44.02L36.3 27.6Z" fill="url(#cx-cursor)" stroke="#0A1220" stroke-opacity="0.72" stroke-width="0.85" stroke-linejoin="round"/>
          </svg>
        </div>
        <div>
          <h1>ControlX</h1>
          <div class="sub" id="hostSub">__INITIAL_HOST__</div>
        </div>
      </div>
      <div class="pill">
        <span class="dot" id="statusDot"></span>
        <span id="statusText">Ready to connect</span>
      </div>
    </header>

    <div class="connected-banner" id="connectedBanner">
      <span><strong>Phone Connected!</strong> You can now control this laptop from your phone and minimize this window.</span>
    </div>

    <div class="grid">
      <section class="card">
        <div class="step-bar" id="stepBar">
          <button class="step-btn" id="btnStepApk" onclick="setQrMode('apk')">1. Get Phone App</button>
          <button class="step-btn active" id="btnStepPair" onclick="setQrMode('pair')">2. Connect Phone</button>
        </div>

        <div class="tabs" id="netTabs" style="display:none">
          <button class="tab active" data-net="lan" onclick="switchNet('lan')">Same Wi-Fi</button>
          <button class="tab" data-net="tailscale" id="tsTab" onclick="switchNet('tailscale')" style="display:none">Tailscale</button>
          <button class="tab" data-net="wireguard" id="wgTab" onclick="switchNet('wireguard')" style="display:none">WireGuard</button>
        </div>

        <div class="qr-title" id="qrHeading">Scan with the ControlX App</div>
        <p class="qr-desc" id="qrDesc">Open <strong>ControlX</strong> on your phone and tap <strong>Scan QR Code</strong>.</p>

        <div class="qr-box" id="qrBox">__INITIAL_QR_SVG__</div>
        <div class="url-box" id="baseUrl">__INITIAL_BASE_URL__</div>

        <button class="btn primary" id="nextStepBtn" onclick="setQrMode('pair')" style="display:none">
          App Installed? Continue to Connect &rarr;
        </button>

        <div class="pin-row" id="pinRow">
          <div>
            <div style="font-size:11px;color:rgba(235,235,245,0.58);text-transform:uppercase;letter-spacing:.06em;font-weight:600;">Manual Pairing PIN</div>
            <div class="pin" id="pinVal">__INITIAL_PIN__</div>
            <div class="ttl" id="pinTtl">Refreshes in __INITIAL_TTL__s</div>
          </div>
          <button class="btn" onclick="rotatePin()">New PIN</button>
        </div>
      </section>

      <section class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <div class="section-h" style="margin-top:0;">Simple 3-Step Setup</div>

          <div class="guide-step">
            <div class="num">1</div>
            <div>
              <h3>Join the same Wi-Fi</h3>
              <p>Make sure both your phone and this laptop are connected to the same Wi-Fi network.</p>
            </div>
          </div>

          <div class="guide-step">
            <div class="num">2</div>
            <div>
              <h3>Install the phone app (first time only)</h3>
              <p>Click <strong>1. Get Phone App</strong> on the left and scan the QR code with your normal phone camera to download and install <strong>ControlX</strong>.</p>
            </div>
          </div>

          <div class="guide-step">
            <div class="num">3</div>
            <div>
              <h3>Scan to connect</h3>
              <p>Open <strong>ControlX</strong> on your phone, tap <strong>Scan QR Code</strong>, and point at the <strong>2. Connect Phone</strong> QR code.</p>
            </div>
          </div>

          <details class="help">
            <summary>Phone can't connect? Tap here for help</summary>
            <div style="margin-top:8px;">
              1. Confirm phone &amp; laptop are on the same Wi-Fi.<br/>
              2. If Windows blocked it, re-run <strong>Setup ControlX</strong> and click <strong>Yes</strong> on the Windows permission prompt.<br/>
              3. iPhone users: scan the <strong>2. Connect Phone</strong> QR with the iPhone Camera app to open in Safari, then tap Share &rarr; Add to Home Screen.
            </div>
          </details>

          <div class="section-h">Paired Phones (<span id="devCount">0</span>)</div>
          <div id="devList"><div class="sub">No phones paired yet.</div></div>
        </div>

        <div class="row" style="border-top:1px solid rgba(255,255,255,0.09); padding-top:14px;">
          <label style="display:flex;align-items:center;gap:10px;font-size:13px;cursor:pointer;">
            <input type="checkbox" class="ios-toggle" id="startupChk" onchange="toggleStartup(this.checked)" />
            <span>Start automatically with Windows</span>
          </label>
          <button class="btn danger" onclick="emergencyDisconnect()">Disconnect</button>
        </div>
      </section>
    </div>
  </div>

  <script>
    let currentNet = 'lan';
    let qrMode = 'pair';
    let lastQrKey = '';

    function switchNet(net) {
      currentNet = net;
      document.querySelectorAll('.tab').forEach(function (t) {
        t.classList.toggle('active', t.dataset.net === net);
      });
      refresh();
    }

    function setQrMode(mode) {
      qrMode = mode;
      lastQrKey = '';
      refresh();
    }

    function escapeHtml(s) {
      var map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
      return String(s).replace(/[&<>"']/g, function (c) { return map[c]; });
    }

    async function refresh() {
      try {
        var res = await fetch('/api/v1/local/pairing-qr?network=' + encodeURIComponent(currentNet));
        if (!res.ok) return;
        var d = await res.json();
        document.getElementById('hostSub').textContent = d.hostname + ' · Ready on your Wi-Fi';
        document.getElementById('pinVal').textContent = d.pin;
        document.getElementById('pinTtl').textContent = 'Refreshes in ' + d.expires_in_seconds + 's';
        document.getElementById('startupChk').checked = Boolean(d.startup_enabled);

        var hasRemote = Boolean(d.tailscale_ip || d.wireguard_ip);
        document.getElementById('netTabs').style.display = hasRemote ? '' : 'none';
        document.getElementById('tsTab').style.display = d.tailscale_ip ? '' : 'none';
        document.getElementById('wgTab').style.display = d.wireguard_ip ? '' : 'none';

        document.getElementById('stepBar').style.display = d.apk_available ? '' : 'none';
        if (!d.apk_available) qrMode = 'pair';

        document.getElementById('btnStepApk').classList.toggle('active', qrMode === 'apk');
        document.getElementById('btnStepPair').classList.toggle('active', qrMode === 'pair');
        document.getElementById('nextStepBtn').style.display = qrMode === 'apk' ? '' : 'none';
        document.getElementById('pinRow').style.display = qrMode === 'apk' ? 'none' : '';

        var activeKey = qrMode === 'apk' ? ('apk:' + d.apk_url) : ('pair:' + d.qr_url);
        var activeSvg = qrMode === 'apk' ? d.apk_qr_svg : d.qr_svg;
        document.getElementById('qrHeading').textContent =
          qrMode === 'apk' ? 'Download ControlX for Android' : 'Scan with the ControlX App';
        document.getElementById('qrDesc').innerHTML =
          qrMode === 'apk'
            ? 'Point your normal <strong>phone camera</strong> here, open the link, and install.'
            : 'Open <strong>ControlX</strong> on your phone and tap <strong>Scan QR Code</strong>.';
        document.getElementById('baseUrl').textContent = qrMode === 'apk' ? d.apk_url : d.base_url;

        if (activeKey !== lastQrKey && activeSvg) {
          lastQrKey = activeKey;
          document.getElementById('qrBox').innerHTML = activeSvg;
        }

        var dot = document.getElementById('statusDot');
        var st = document.getElementById('statusText');
        var banner = document.getElementById('connectedBanner');
        if (d.active_sessions > 0) {
          dot.classList.add('live');
          st.textContent = d.active_sessions + ' phone connected';
          banner.classList.add('show');
        } else {
          dot.classList.remove('live');
          st.textContent = 'Ready to connect';
          banner.classList.remove('show');
        }

        var devs = d.devices || [];
        document.getElementById('devCount').textContent = devs.length;
        var list = document.getElementById('devList');
        if (!devs.length) {
          list.innerHTML = '<div class="sub">No phones paired yet.</div>';
        } else {
          list.innerHTML = devs.map(function (dev) {
            return (
              '<div class="device-item">' +
                '<div><strong>' + escapeHtml(dev.device_name) + '</strong>' +
                '<div class="device-meta">' + escapeHtml(dev.last_ip || 'Paired') + '</div></div>' +
                '<button class="btn danger" data-revoke-id="' + escapeHtml(dev.token_id) + '">Remove</button>' +
              '</div>'
            );
          }).join('');
        }
      } catch (e) {}
    }

    document.getElementById('devList').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-revoke-id]');
      if (!btn) return;
      var tokenId = btn.getAttribute('data-revoke-id');
      if (tokenId) revokeDev(tokenId);
    });

    async function rotatePin() {
      await fetch('/api/v1/local/pairing-pin/rotate', { method: 'POST' });
      lastQrKey = '';
      refresh();
    }

    async function toggleStartup(enabled) {
      await fetch('/api/v1/local/startup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: enabled })
      });
      refresh();
    }

    async function revokeDev(tokenId) {
      await fetch('/api/v1/local/devices/' + encodeURIComponent(tokenId), { method: 'DELETE' });
      refresh();
    }

    async function emergencyDisconnect() {
      await fetch('/api/v1/local/emergency-disconnect', { method: 'POST' });
      refresh();
    }

    refresh();
    setInterval(refresh, 2000);
  </script>
</body>
</html>
"""


@local_ui_router.get("/local/pair", response_class=HTMLResponse, include_in_schema=False)
async def local_pairing_dashboard(request: Request) -> HTMLResponse:
    _require_local_client(request)
    initial = build_pairing_payload(request, network="lan")
    html = (
        PAIRING_PAGE_HTML
        .replace("__INITIAL_HOST__", f"{initial['hostname']} · Ready on your Wi-Fi")
        .replace("__INITIAL_QR_SVG__", initial["qr_svg"] or "QR unavailable")
        .replace("__INITIAL_BASE_URL__", str(initial["base_url"]))
        .replace("__INITIAL_PIN__", str(initial["pin"]))
        .replace("__INITIAL_TTL__", str(initial["expires_in_seconds"]))
        .replace("__INITIAL_PORT__", str(initial["port"]))
    )
    return HTMLResponse(content=html)
