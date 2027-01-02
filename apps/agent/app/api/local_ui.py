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
    local_tls = bool(settings.tls_cert_path and settings.tls_key_path)
    local_scheme = "https" if local_tls else "http"

    tunnel_mgr = getattr(request.app.state, "tunnel_mgr", None)
    public_url = tunnel_mgr.get_public_url() if tunnel_mgr else None
    tunnel_status = tunnel_mgr.status_dict() if tunnel_mgr else {
        "status": "stopped",
        "public_url": None,
        "error": None,
        "provider": "cloudflare",
        "binary_installed": False,
    }

    lan_ip = net.get("primary_lan_ip")
    ts_ip = net.get("primary_tailscale_ip")
    wg_ip = net.get("primary_wireguard_ip")

    if network == "tunnel" and public_url:
        parsed = urllib.parse.urlparse(public_url)
        target_scheme = parsed.scheme or "https"
        target_tls = target_scheme == "https"
        target_host = parsed.hostname or ""
        target_port = parsed.port or (443 if target_tls else 80)
        active_net = "tunnel"
        base_url = public_url.rstrip("/")
        qr_mode_param = "remote"
    elif network == "tailscale" and ts_ip:
        target_scheme = local_scheme
        target_tls = local_tls
        target_host = ts_ip
        target_port = settings.port
        active_net = "tailscale"
        base_url = f"{target_scheme}://{target_host}:{target_port}"
        qr_mode_param = "remote"
    elif network == "wireguard" and wg_ip:
        target_scheme = local_scheme
        target_tls = local_tls
        target_host = wg_ip
        target_port = settings.port
        active_net = "wireguard"
        base_url = f"{target_scheme}://{target_host}:{target_port}"
        qr_mode_param = "remote"
    else:
        target_scheme = local_scheme
        target_tls = local_tls
        target_host = lan_ip or ts_ip or wg_ip or "127.0.0.1"
        target_port = settings.port
        active_net = "lan"
        base_url = f"{target_scheme}://{target_host}:{target_port}"
        qr_mode_param = "local"

    query_params: dict[str, str] = {
        "host": target_host,
        "port": str(target_port),
        "pin": pin,
        "tls": "1" if target_tls else "0",
        "mode": qr_mode_param,
    }
    if active_net == "tunnel":
        if lan_ip:
            query_params["lan"] = f"{local_scheme}://{lan_ip}:{settings.port}"
    else:
        remote_fallback = public_url or ts_ip or wg_ip
        if remote_fallback and remote_fallback != target_host:
            query_params["remote"] = remote_fallback
        if lan_ip and lan_ip != target_host:
            query_params["lan"] = f"{local_scheme}://{lan_ip}:{settings.port}"

    query = urllib.parse.urlencode(query_params)
    qr_url = f"{base_url}/?{query}"
    apk_url = f"{base_url}/download/ControlX.apk"

    from app.server import resolve_android_apk

    apk_available = resolve_android_apk() is not None

    return {
        "hostname": socket.gethostname(),
        "version": __version__,
        "port": target_port,
        "use_tls": target_tls,
        "active_network": active_net,
        "lan_ip": lan_ip,
        "tailscale_ip": ts_ip,
        "wireguard_ip": wg_ip,
        "public_url": public_url,
        "tunnel": tunnel_status,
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


@local_ui_router.post("/api/v1/local/tunnel/start")
async def local_tunnel_start(request: Request) -> dict[str, Any]:
    _require_local_client(request)
    return request.app.state.tunnel_mgr.start_async()


@local_ui_router.post("/api/v1/local/tunnel/stop")
async def local_tunnel_stop(request: Request) -> dict[str, Any]:
    _require_local_client(request)
    return request.app.state.tunnel_mgr.stop()


@local_ui_router.get("/api/v1/local/tunnel/status")
async def local_tunnel_status(request: Request) -> dict[str, Any]:
    _require_local_client(request)
    return request.app.state.tunnel_mgr.status_dict()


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
  <link rel="icon" type="image/png" href="/icon-192.png?v=3" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Playfair+Display:ital,wght@1,600;1,700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet" />
  <title>Click-It — Connect Your Phone</title>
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
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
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
      width: 74px; height: 74px; display: block; flex-shrink: 0;
      filter: drop-shadow(0 8px 20px rgba(0,0,0,0.58));
    }
    .logo img { width: 100%; height: 100%; display: block; border-radius: 17px; }
    h1 {
      margin: 0; font-family: "Playfair Display", Georgia, serif;
      font-style: italic; font-size: 34px; font-weight: 700; letter-spacing: -0.02em; line-height: 1;
    }
    .sub { color: var(--muted); font-size: 13px; margin-top: 4px; }
    .pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 9px 16px;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.04) 100%);
      border: 0.5px solid rgba(255,255,255,0.16);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.18), 0 6px 18px rgba(0,0,0,0.35);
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
      padding: 9px 16px; border-radius: 999px;
      border: 0.5px solid rgba(255,255,255,0.16);
      background: linear-gradient(180deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.05) 100%);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.18), 0 4px 12px rgba(0,0,0,0.3);
      color: var(--text); font-size: 13px; font-weight: 600;
      cursor: pointer; transition: background-color 120ms ease, border-color 120ms ease;
    }
    button.btn.primary {
      background: linear-gradient(180deg, #1E90FF 0%, #0A84FF 100%);
      border-color: rgba(255,255,255,0.24);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.34), 0 6px 18px rgba(10,132,255,0.32);
      color: #fff; width: 100%; padding: 12px 18px; margin-top: 12px;
    }
    button.btn.danger {
      background: linear-gradient(180deg, rgba(255,69,58,0.24) 0%, rgba(255,69,58,0.14) 100%);
      border-color: rgba(255,69,58,0.35);
      color: #FF6961;
    }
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
          <img src="/icon-192.png?v=3" alt="Click-It logo" />
        </div>
        <div>
          <h1>Click-It</h1>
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
          <button class="tab" data-net="tunnel" id="tunnelTab" onclick="switchNet('tunnel')" style="display:none">Mobile Data (4G/5G)</button>
          <button class="tab" data-net="tailscale" id="tsTab" onclick="switchNet('tailscale')" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" style="vertical-align:-2px;margin-right:4px;" aria-hidden="true"><circle cx="5" cy="5" r="2.2" opacity="0.35"/><circle cx="12" cy="5" r="2.2" opacity="0.35"/><circle cx="19" cy="5" r="2.2" opacity="0.35"/><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/><circle cx="5" cy="19" r="2.2" opacity="0.35"/><circle cx="12" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2" opacity="0.35"/></svg>Tailscale</button>
          <button class="tab" data-net="wireguard" id="wgTab" onclick="switchNet('wireguard')" style="display:none">WireGuard</button>
        </div>

        <div class="qr-title" id="qrHeading">Scan with the Click-It App</div>
        <p class="qr-desc" id="qrDesc">Open <strong>Click-It</strong> on your phone and tap <strong>Scan QR Code</strong>.</p>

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
              <p>Click <strong>1. Get Phone App</strong> on the left and scan the QR code with your normal phone camera to download and install <strong>Click-It</strong>.</p>
            </div>
          </div>

          <div class="guide-step">
            <div class="num">3</div>
            <div>
              <h3>Scan to connect</h3>
              <p>Open <strong>Click-It</strong> on your phone, tap <strong>Scan QR Code</strong>, and point at the <strong>2. Connect Phone</strong> QR code.</p>
            </div>
          </div>

          <div style="margin-bottom:14px;padding:13px 14px;border-radius:14px;background:rgba(10,132,255,0.10);border:1px solid rgba(10,132,255,0.28);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <div>
                <div style="font-size:13.5px;font-weight:700;color:#fff;">Mobile Data (4G/5G) Access</div>
                <div id="tunnelStatusText" style="font-size:12px;color:rgba(235,235,245,0.68);margin-top:2px;">Turn on if your phone is on mobile data instead of this Wi-Fi.</div>
              </div>
              <input type="checkbox" class="ios-toggle" id="tunnelChk" onchange="toggleTunnel(this.checked)" />
            </div>
            <div id="tunnelUrlText" style="display:none;margin-top:8px;font-size:11px;font-family:ui-monospace,Consolas,monospace;color:#64D2FF;word-break:break-all;"></div>
          </div>

          <details class="help">
            <summary>Phone can't connect? Tap here for help</summary>
            <div style="margin-top:8px;">
              1. Same Wi-Fi: confirm both devices are on the same router.<br/>
              2. <strong>Phone on mobile data (4G/5G)?</strong> Turn on <strong>Mobile Data (4G/5G) Access</strong> above and scan the updated QR code — it creates an encrypted HTTPS tunnel automatically.<br/>
              3. Or install free <strong>Tailscale</strong> on both laptop and phone — Click-It saves both routes and switches automatically.<br/>
              4. If Windows blocked it, re-run <strong>Click-It Setup</strong> and click <strong>Yes</strong> on the Firewall prompt.<br/>
              5. iPhone / iPad users: scan the <strong>2. Connect Phone</strong> QR with Camera to open in Safari, then tap Share &rarr; Add to Home Screen.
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
    let autoSwitchedToTunnel = false;

    function switchNet(net) {
      currentNet = net;
      lastQrKey = '';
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

        var tInfo = d.tunnel || { status: 'stopped', public_url: null, error: null };
        var tChk = document.getElementById('tunnelChk');
        var tTxt = document.getElementById('tunnelStatusText');
        var tUrl = document.getElementById('tunnelUrlText');
        var tActive = tInfo.status === 'downloading' || tInfo.status === 'starting' || tInfo.status === 'running';
        if (tChk) {
          tChk.checked = tActive;
          tChk.disabled = (tInfo.provider === 'custom');
        }
        if (tTxt) {
          if (tInfo.status === 'downloading') {
            tTxt.textContent = 'Downloading Cloudflare tunnel helper (one-time)...';
          } else if (tInfo.status === 'starting') {
            tTxt.textContent = 'Setting up encrypted tunnel...';
          } else if (tInfo.status === 'running' && d.public_url) {
            tTxt.textContent = 'Active — scan QR from 4G/5G or Wi-Fi';
            if (!autoSwitchedToTunnel && currentNet === 'lan') {
              autoSwitchedToTunnel = true;
              switchNet('tunnel');
              return;
            }
          } else if (tInfo.status === 'error') {
            tTxt.textContent = 'Tunnel error: ' + (tInfo.error || 'Could not start.');
          } else {
            tTxt.textContent = 'Turn on if your phone is on mobile data instead of this Wi-Fi.';
          }
        }
        if (tUrl) {
          if (d.public_url) {
            tUrl.style.display = '';
            tUrl.textContent = d.public_url;
          } else {
            tUrl.style.display = 'none';
            tUrl.textContent = '';
          }
        }

        var hasRemote = Boolean(d.public_url || d.tailscale_ip || d.wireguard_ip);
        document.getElementById('netTabs').style.display = hasRemote ? '' : 'none';
        document.getElementById('tunnelTab').style.display = d.public_url ? '' : 'none';
        document.getElementById('tsTab').style.display = d.tailscale_ip ? '' : 'none';
        document.getElementById('wgTab').style.display = d.wireguard_ip ? '' : 'none';
        if (currentNet === 'tunnel' && !d.public_url) {
          currentNet = 'lan';
          document.querySelectorAll('.tab').forEach(function (t) {
            t.classList.toggle('active', t.dataset.net === 'lan');
          });
        }

        document.getElementById('stepBar').style.display = d.apk_available ? '' : 'none';
        if (!d.apk_available) qrMode = 'pair';

        document.getElementById('btnStepApk').classList.toggle('active', qrMode === 'apk');
        document.getElementById('btnStepPair').classList.toggle('active', qrMode === 'pair');
        document.getElementById('nextStepBtn').style.display = qrMode === 'apk' ? '' : 'none';
        document.getElementById('pinRow').style.display = qrMode === 'apk' ? 'none' : '';

        var activeKey = qrMode === 'apk' ? ('apk:' + d.apk_url) : ('pair:' + d.qr_url);
        var activeSvg = qrMode === 'apk' ? d.apk_qr_svg : d.qr_svg;
        document.getElementById('qrHeading').textContent =
          qrMode === 'apk' ? 'Download Click-It for Android' : 'Scan with the Click-It App';
        document.getElementById('qrDesc').innerHTML =
          qrMode === 'apk'
            ? 'Point your normal <strong>phone camera</strong> here, open the link, and install.'
            : 'Open <strong>Click-It</strong> on your phone and tap <strong>Scan QR Code</strong>.';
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

    async function toggleTunnel(enabled) {
      if (enabled) {
        autoSwitchedToTunnel = false;
        await fetch('/api/v1/local/tunnel/start', { method: 'POST' });
      } else {
        autoSwitchedToTunnel = false;
        await fetch('/api/v1/local/tunnel/stop', { method: 'POST' });
        if (currentNet === 'tunnel') {
          currentNet = 'lan';
        }
      }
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
