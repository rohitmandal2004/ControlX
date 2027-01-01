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
  <title>ControlX — Pair Your Smartphone</title>
  <style>
    :root {
      --bg: #000000;
      --surface: #1C1C1E;
      --elevated: #2C2C2E;
      --border: rgba(255, 255, 255, 0.09);
      --text: #FFFFFF;
      --muted: rgba(235, 235, 245, 0.6);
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
      padding: 28px 18px;
    }
    .wrap { width: 100%; max-width: 860px; }
    header {
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      margin-bottom: 22px; flex-wrap: wrap;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo {
      width: 42px; height: 42px; border-radius: 12px;
      background: var(--surface); border: 1px solid var(--border);
      display: grid; place-items: center;
    }
    .logo span { width: 12px; height: 12px; border-radius: 50%; background: var(--blue); }
    h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.025em; }
    .sub { color: var(--muted); font-size: 13px; margin-top: 2px; }
    .pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 7px 14px;
      border-radius: 999px; background: var(--surface); border: 1px solid var(--border);
      font-size: 13px; font-weight: 600;
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: rgba(255,255,255,0.3); }
    .dot.live { background: var(--green); }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
    @media (max-width: 740px) { .grid { grid-template-columns: 1fr; } }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 20px;
      padding: 22px;
    }
    .card h2 {
      margin: 0 0 14px 0; font-size: 11px; font-weight: 600; text-transform: uppercase;
      letter-spacing: 0.05em; color: var(--muted);
    }
    .qr-box {
      background: #ffffff; border-radius: 18px; padding: 14px; width: 236px; height: 236px;
      margin: 14px auto; display: flex; align-items: center; justify-content: center;
      color: #000; font-size: 13px; font-weight: 600;
    }
    .qr-box svg { width: 100%; height: 100%; display: block; }
    .pin-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      background: var(--elevated); border-radius: 14px; padding: 14px 16px; margin-top: 14px;
    }
    .pin {
      font-family: ui-monospace, "SF Mono", Consolas, monospace; font-variant-numeric: tabular-nums;
      font-size: 28px; font-weight: 700; letter-spacing: 0.24em; color: var(--blue);
    }
    .ttl { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .url-box {
      margin-top: 12px; padding: 10px 14px; border-radius: 12px; background: #121214;
      border: 1px solid var(--border); font-family: ui-monospace, "SF Mono", Consolas, monospace;
      font-size: 13px; color: #FFFFFF; word-break: break-all; text-align: center;
    }
    .tabs {
      display: flex; gap: 3px; margin-bottom: 12px; padding: 3px;
      border-radius: 10px; background: var(--elevated);
    }
    .tab {
      flex: 1; padding: 7px 12px; border-radius: 8px; border: none;
      background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .tab.active { background: #3A3A3C; color: #fff; }
    button.btn {
      padding: 9px 14px; border-radius: 10px; border: none;
      background: #3A3A3C; color: var(--text); font-size: 13px; font-weight: 600;
      cursor: pointer; transition: transform 110ms cubic-bezier(0.23,1,0.32,1), background-color 120ms ease;
    }
    button.btn:active { transform: scale(0.97); }
    button.btn:hover { background: #48484A; }
    button.btn.danger { background: rgba(255,69,58,0.18); color: #FF453A; }
    .steps { margin: 0; padding-left: 18px; color: var(--muted); font-size: 13px; line-height: 1.75; }
    .steps strong { color: var(--text); }
    .device-item {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 10px 12px; border-radius: 12px; background: var(--elevated);
      margin-bottom: 8px; font-size: 13px;
    }
    .device-meta { font-size: 11px; color: var(--muted); font-family: ui-monospace, Consolas, monospace; margin-top: 2px; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 14px; }
    .tip {
      margin-top: 14px; padding: 11px 13px; border-radius: 12px; font-size: 12px; line-height: 1.55;
      background: rgba(255,159,10,0.12); color: #FFD60A;
    }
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
        <div class="logo"><span></span></div>
        <div>
          <h1>ControlX Laptop Hub</h1>
          <div class="sub" id="hostSub">__INITIAL_HOST__</div>
        </div>
      </div>
      <div class="pill">
        <span class="dot" id="statusDot"></span>
        <span id="statusText">Waiting for smartphone</span>
      </div>
    </header>

    <div class="grid">
      <section class="card">
        <h2>1. Scan QR Code With Your Smartphone</h2>
        <div class="tabs" id="netTabs">
          <button class="tab active" data-net="lan" onclick="switchNet('lan')">Local Wi-Fi</button>
          <button class="tab" data-net="tailscale" id="tsTab" onclick="switchNet('tailscale')" style="display:none">Tailscale Remote</button>
          <button class="tab" data-net="wireguard" id="wgTab" onclick="switchNet('wireguard')" style="display:none">WireGuard VPN</button>
        </div>

        <div class="qr-box" id="qrBox">__INITIAL_QR_SVG__</div>
        <div class="url-box" id="baseUrl">__INITIAL_BASE_URL__</div>

        <div class="pin-row">
          <div>
            <div style="font-size:11px;color:rgba(235,235,245,0.6);text-transform:uppercase;letter-spacing:.07em;font-weight:600;">One-Time Pairing PIN</div>
            <div class="pin" id="pinVal">__INITIAL_PIN__</div>
            <div class="ttl" id="pinTtl">Rotates automatically in __INITIAL_TTL__s</div>
          </div>
          <button class="btn" onclick="rotatePin()">New PIN</button>
        </div>
      </section>

      <section class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <h2>2. Connect &amp; Control</h2>
          <ol class="steps">
            <li>Connect your smartphone to the <strong>same Wi-Fi</strong> (or Tailscale VPN) as this laptop.</li>
            <li>Scan the QR code with your phone camera (or open the URL shown on the left in Safari / Chrome).</li>
            <li>Tap <strong>Pair &amp; Connect</strong> — the 6-digit PIN is pre-filled automatically.</li>
            <li>Optional: tap <strong>Share &rarr; Add to Home Screen</strong> for a full-screen iOS-style remote app.</li>
          </ol>

          <div class="tip">
            <strong>Phone can't load the page?</strong> Run <code>Setup-Firewall-Admin.bat</code> once so Windows Firewall allows TCP port <span id="portSpan">__INITIAL_PORT__</span> on your home Wi-Fi.
          </div>

          <h2 style="margin-top:20px;">Paired Smartphones (<span id="devCount">0</span>)</h2>
          <div id="devList"><div class="sub">No smartphones paired yet.</div></div>
        </div>

        <div class="row" style="border-top:1px solid rgba(255,255,255,0.09); padding-top:14px;">
          <label style="display:flex;align-items:center;gap:10px;font-size:13px;cursor:pointer;">
            <input type="checkbox" class="ios-toggle" id="startupChk" onchange="toggleStartup(this.checked)" />
            <span>Start on Windows login</span>
          </label>
          <button class="btn danger" onclick="emergencyDisconnect()">Disconnect All</button>
        </div>
      </section>
    </div>
  </div>

  <script>
    let currentNet = 'lan';
    let lastQrUrl = '';

    function switchNet(net) {
      currentNet = net;
      document.querySelectorAll('.tab').forEach(function (t) {
        t.classList.toggle('active', t.dataset.net === net);
      });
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
        document.getElementById('hostSub').textContent = d.hostname + ' · ControlX Agent v' + d.version;
        document.getElementById('portSpan').textContent = d.port;
        document.getElementById('baseUrl').textContent = d.base_url;
        document.getElementById('pinVal').textContent = d.pin;
        document.getElementById('pinTtl').textContent = 'Rotates automatically in ' + d.expires_in_seconds + 's';
        document.getElementById('startupChk').checked = Boolean(d.startup_enabled);

        document.getElementById('tsTab').style.display = d.tailscale_ip ? '' : 'none';
        document.getElementById('wgTab').style.display = d.wireguard_ip ? '' : 'none';

        if (d.qr_url !== lastQrUrl && d.qr_svg) {
          lastQrUrl = d.qr_url;
          document.getElementById('qrBox').innerHTML = d.qr_svg;
        }

        var dot = document.getElementById('statusDot');
        var st = document.getElementById('statusText');
        if (d.active_sessions > 0) {
          dot.classList.add('live');
          st.textContent = d.active_sessions + ' smartphone connected';
        } else {
          dot.classList.remove('live');
          st.textContent = 'Waiting for smartphone';
        }

        var devs = d.devices || [];
        document.getElementById('devCount').textContent = devs.length;
        var list = document.getElementById('devList');
        if (!devs.length) {
          list.innerHTML = '<div class="sub">No smartphones paired yet.</div>';
        } else {
          list.innerHTML = devs.map(function (dev) {
            return (
              '<div class="device-item">' +
                '<div><strong>' + escapeHtml(dev.device_name) + '</strong>' +
                '<div class="device-meta">' + escapeHtml(dev.last_ip || 'Paired') + '</div></div>' +
                '<button class="btn danger" data-revoke-id="' + escapeHtml(dev.token_id) + '">Revoke</button>' +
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
      lastQrUrl = '';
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
        .replace("__INITIAL_HOST__", f"{initial['hostname']} · ControlX Agent v{initial['version']}")
        .replace("__INITIAL_QR_SVG__", initial["qr_svg"] or "QR unavailable")
        .replace("__INITIAL_BASE_URL__", str(initial["base_url"]))
        .replace("__INITIAL_PIN__", str(initial["pin"]))
        .replace("__INITIAL_TTL__", str(initial["expires_in_seconds"]))
        .replace("__INITIAL_PORT__", str(initial["port"]))
    )
    return HTMLResponse(content=html)
