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
            f'<path d="{path_d}" fill="#141311"/>'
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
  <meta name="theme-color" content="#f5f0e6" />
  <link rel="icon" type="image/png" href="/icon-192.png?v=3" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Playfair+Display:ital,wght@1,600;1,700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <title>Click-It — Connect Your Phone</title>
  <style>
    :root {
      --bg: #faf8f3;
      --surface: #f2eee6;
      --surface-2: #e8e2d7;
      --card-white: #fffdf9;
      --ink: #141311;
      --ink-2: #524d46;
      --ink-3: #7e786e;
      --border: rgba(20, 19, 17, 0.09);
      --border-strong: rgba(20, 19, 17, 0.17);
      --blue: #0a84ff;
      --green: #16a34a;
      --red: #dc2626;
      --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
    }

    *, *::before, *::after { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
      min-height: 100vh;
    }

    body {
      background:
        radial-gradient(64% 58% at 14% 12%, rgba(255, 251, 240, 0.96) 0%, rgba(246, 239, 226, 0) 68%),
        radial-gradient(56% 52% at 88% 20%, rgba(210, 217, 222, 0.56) 0%, rgba(246, 239, 226, 0) 68%),
        radial-gradient(52% 48% at 72% 84%, rgba(247, 232, 205, 0.58) 0%, rgba(250, 248, 243, 0) 70%),
        linear-gradient(180deg, #ede7dc 0%, #f5f0e7 46%, #f8f5ee 78%, #faf8f3 100%);
      color: var(--ink);
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      line-height: 1.5;
      display: flex;
      flex-direction: column;
    }

    h1, h2, h3, .qr-title, .tunnel-title {
      font-family: "Space Grotesk", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
    }

    .mono {
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }

    button {
      font: inherit;
      color: inherit;
      cursor: pointer;
    }

    /* Sticky Sunlit Translucent Top Bar (matches landing page) */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 40;
      background: rgba(250, 247, 240, 0.84);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border-bottom: 1px solid rgba(20, 19, 17, 0.06);
    }

    .topbar-inner {
      max-width: 980px;
      margin: 0 auto;
      padding: 13px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }

    .brand-logo {
      width: 44px;
      height: 44px;
      border-radius: 11px;
      display: block;
      flex-shrink: 0;
      filter: drop-shadow(0 4px 12px rgba(20, 18, 14, 0.13));
    }

    .brand-copy {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      min-width: 0;
    }

    .brand-name {
      font-family: "Playfair Display", Georgia, "Times New Roman", serif;
      font-style: italic;
      font-weight: 700;
      font-size: 26px;
      line-height: 1;
      letter-spacing: -0.02em;
      color: var(--ink);
      padding-right: 3px;
    }

    .host-pill {
      display: inline-flex;
      align-items: center;
      padding: 4px 11px;
      border-radius: 999px;
      background: rgba(255, 253, 249, 0.78);
      border: 1px solid var(--border);
      font-size: 12px;
      font-weight: 500;
      color: var(--ink-2);
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 14px;
      border-radius: 999px;
      background: rgba(255, 253, 249, 0.90);
      border: 1px solid var(--border);
      box-shadow: 0 6px 18px rgba(34, 28, 18, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.9);
      font-size: 13px;
      font-weight: 600;
      color: var(--ink);
      white-space: nowrap;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--ink-3);
      flex-shrink: 0;
      transition: background-color 180ms ease, box-shadow 180ms ease;
    }

    .dot.live {
      background: var(--green);
      box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.18);
    }

    /* Main Container */
    .main {
      width: 100%;
      max-width: 980px;
      margin: 0 auto;
      padding: 34px 20px 28px;
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }

    .connected-banner {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
      padding: 13px 18px;
      border-radius: 16px;
      background: rgba(22, 163, 74, 0.09);
      border: 1px solid rgba(22, 163, 74, 0.24);
      color: #166534;
      font-size: 13.5px;
      box-shadow: 0 8px 20px rgba(22, 163, 74, 0.06);
    }

    .connected-banner.show { display: flex; }

    .grid {
      display: grid;
      grid-template-columns: minmax(0, 1.04fr) minmax(0, 0.96fr);
      gap: 20px;
      align-items: stretch;
    }

    @media (max-width: 820px) {
      .grid { grid-template-columns: minmax(0, 1fr); }
      .main { padding: 22px 16px 24px; }
    }

    .hub-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 26px;
      padding: 26px;
      box-shadow: 0 20px 52px rgba(34, 28, 18, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.65);
      display: flex;
      flex-direction: column;
    }

    /* Glassmorphism Pill Tracks (matches landing page .platform-tabs) */
    .step-bar, .tabs {
      display: grid;
      gap: 5px;
      padding: 5px;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(255, 254, 251, 0.78) 0%, rgba(240, 235, 225, 0.65) 100%);
      border: 1px solid rgba(255, 255, 255, 0.85);
      box-shadow: 0 6px 18px rgba(32, 26, 18, 0.06), 0 0 0 1px rgba(20, 19, 17, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.9);
      margin-bottom: 18px;
    }

    .step-bar { grid-template-columns: 1fr 1fr; }

    .tabs {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      border-radius: 18px;
      margin-bottom: 16px;
    }

    .step-btn, .tab {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 38px;
      padding: 0 14px;
      border-radius: 999px;
      border: 0;
      background: transparent;
      color: var(--ink-2);
      font-size: 13px;
      font-weight: 600;
      transition: background 140ms ease, color 140ms ease, box-shadow 140ms ease;
    }

    .tab {
      flex: 1 1 auto;
      min-height: 34px;
      font-size: 12.5px;
      padding: 0 12px;
      white-space: nowrap;
    }

    .step-btn:hover:not(.active), .tab:hover:not(.active) {
      color: var(--ink);
      background: rgba(255, 255, 255, 0.55);
    }

    .step-btn.active, .tab.active {
      background: linear-gradient(180deg, rgba(46, 43, 39, 0.90) 0%, rgba(18, 17, 15, 0.96) 100%);
      color: #fffdf9;
      box-shadow: 0 4px 12px rgba(20, 18, 14, 0.20), inset 0 1px 0 rgba(255, 255, 255, 0.24);
    }

    /* QR Stage */
    .qr-title {
      text-align: center;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.025em;
      color: var(--ink);
      margin: 4px 0 6px;
    }

    .qr-desc {
      text-align: center;
      font-size: 13.5px;
      color: var(--ink-2);
      margin: 0 auto 18px;
      max-width: 34ch;
      line-height: 1.5;
    }

    .qr-box {
      background: #ffffff;
      border: 1px solid rgba(20, 19, 17, 0.08);
      border-radius: 22px;
      padding: 16px;
      width: 236px;
      height: 236px;
      margin: 0 auto 18px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--ink);
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 18px 40px rgba(34, 28, 18, 0.09);
    }

    .qr-box svg {
      width: 100%;
      height: 100%;
      display: block;
    }

    /* Dark Code/URL Box (matches landing page .code-box) */
    .code-box {
      background: #111318;
      color: #e2e8f0;
      border-radius: 14px;
      padding: 11px 12px 11px 15px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      box-shadow: 0 8px 20px rgba(20, 18, 14, 0.12);
    }

    .code-box code {
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      color: #f1f5f9;
      word-break: break-all;
      line-height: 1.4;
      flex: 1;
      min-width: 0;
    }

    .copy-btn {
      padding: 6px 13px;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0.08) 100%);
      border: 1px solid rgba(255, 255, 255, 0.22);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
      color: #ffffff;
      font-size: 12px;
      font-weight: 600;
      flex-shrink: 0;
      transition: background 140ms ease;
    }

    .copy-btn:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0.12) 100%);
    }

    /* Liquid-Glass Pill Buttons (exact match to landing page) */
    .pill-dark {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 0 22px;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(46, 43, 39, 0.88) 0%, rgba(18, 17, 15, 0.95) 100%);
      backdrop-filter: blur(12px) saturate(140%);
      -webkit-backdrop-filter: blur(12px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.18);
      box-shadow:
        0 10px 24px rgba(20, 18, 14, 0.22),
        0 2px 6px rgba(20, 18, 14, 0.14),
        inset 0 1px 0 rgba(255, 255, 255, 0.28),
        inset 0 -1px 0 rgba(0, 0, 0, 0.42);
      color: #fffdf9;
      font-size: 14px;
      font-weight: 600;
      width: 100%;
      margin-top: 14px;
      transition: background 140ms ease, box-shadow 140ms ease, border-color 140ms ease;
    }

    .pill-dark:hover {
      background: linear-gradient(180deg, rgba(58, 54, 49, 0.92) 0%, rgba(24, 22, 19, 0.97) 100%);
      border-color: rgba(255, 255, 255, 0.28);
      box-shadow:
        0 12px 28px rgba(20, 18, 14, 0.28),
        0 2px 8px rgba(20, 18, 14, 0.18),
        inset 0 1px 0 rgba(255, 255, 255, 0.36),
        inset 0 -1px 0 rgba(0, 0, 0, 0.45);
    }

    .pill-outline {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      min-height: 36px;
      padding: 0 16px;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(255, 254, 251, 0.82) 0%, rgba(244, 239, 230, 0.62) 100%);
      border: 1px solid rgba(255, 255, 255, 0.92);
      box-shadow:
        0 4px 12px rgba(32, 26, 18, 0.07),
        0 0 0 1px rgba(20, 19, 17, 0.10),
        inset 0 1px 0 rgba(255, 255, 255, 0.96);
      font-size: 13px;
      font-weight: 600;
      color: var(--ink);
      white-space: nowrap;
      transition: background 140ms ease, box-shadow 140ms ease;
    }

    .pill-outline:hover {
      background: linear-gradient(180deg, rgba(255, 254, 253, 0.98) 0%, rgba(248, 244, 236, 0.84) 100%);
      box-shadow:
        0 6px 16px rgba(32, 26, 18, 0.10),
        0 0 0 1px rgba(20, 19, 17, 0.18),
        inset 0 1px 0 rgba(255, 255, 255, 1);
    }

    .pill-danger {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 34px;
      padding: 0 14px;
      border-radius: 999px;
      background: rgba(220, 38, 38, 0.08);
      border: 1px solid rgba(220, 38, 38, 0.22);
      color: var(--red);
      font-size: 12.5px;
      font-weight: 600;
      white-space: nowrap;
      transition: background 140ms ease, border-color 140ms ease;
    }

    .pill-danger:hover {
      background: rgba(220, 38, 38, 0.14);
      border-color: rgba(220, 38, 38, 0.34);
    }

    /* Manual Pairing PIN Card */
    .pin-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: var(--card-white);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 14px 16px;
      margin-top: 14px;
      box-shadow: 0 4px 14px rgba(34, 28, 18, 0.04);
    }

    .pin-kicker {
      font-size: 10.5px;
      font-weight: 700;
      color: var(--ink-3);
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }

    .pin {
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      font-size: 26px;
      font-weight: 700;
      letter-spacing: 0.22em;
      color: var(--blue);
      line-height: 1.25;
      margin-top: 2px;
    }

    .ttl {
      font-size: 11.5px;
      color: var(--ink-3);
      margin-top: 1px;
    }

    /* Right Column Editorial Elements */
    .right-body {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .kicker {
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--blue);
      margin: 0 0 8px;
    }

    .kicker-muted {
      color: var(--ink-3);
      margin: 4px 0 8px;
    }

    /* 3-Step Editorial Card (exact match to landing page .plat-steps) */
    .plat-steps {
      list-style: none;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 14px;
      background: var(--card-white);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 20px;
      box-shadow: 0 4px 14px rgba(34, 28, 18, 0.04);
    }

    .plat-steps li {
      display: flex;
      gap: 12px;
      align-items: flex-start;
    }

    .step-circle {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: rgba(10, 132, 255, 0.11);
      color: var(--blue);
      font-size: 12px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }

    .plat-steps h3 {
      margin: 0 0 2px;
      font-size: 14px;
      font-weight: 600;
      color: var(--ink);
      letter-spacing: -0.015em;
    }

    .plat-steps p {
      margin: 0;
      font-size: 12.5px;
      color: var(--ink-2);
      line-height: 1.48;
    }

    /* Mobile Data (4G/5G) Access Card */
    .tunnel-card {
      padding: 15px 16px;
      border-radius: 18px;
      background: var(--card-white);
      border: 1px solid var(--border);
      box-shadow: 0 4px 14px rgba(34, 28, 18, 0.04);
      transition: border-color 160ms ease, background-color 160ms ease;
    }

    .tunnel-card.active {
      border-color: rgba(10, 132, 255, 0.30);
      background: linear-gradient(180deg, #fffdf9 0%, rgba(10, 132, 255, 0.04) 100%);
    }

    .tunnel-card.running {
      border-color: rgba(22, 163, 74, 0.32);
      background: linear-gradient(180deg, #fffdf9 0%, rgba(22, 163, 74, 0.04) 100%);
    }

    .tunnel-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .tunnel-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--ink);
      letter-spacing: -0.015em;
    }

    .tunnel-sub {
      font-size: 12px;
      color: var(--ink-2);
      margin-top: 2px;
      line-height: 1.42;
    }

    .tunnel-url {
      display: none;
      margin-top: 9px;
      padding: 7px 10px;
      border-radius: 10px;
      background: var(--surface);
      border: 1px solid var(--border);
      font-size: 11px;
      color: var(--blue);
      word-break: break-all;
    }

    /* FAQ-Style Troubleshooting Accordion (matches landing page details.faq) */
    details.faq {
      background: var(--card-white);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 14px 16px;
      font-size: 12.5px;
      color: var(--ink-2);
      line-height: 1.55;
    }

    details.faq summary {
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
      color: var(--ink);
      list-style: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    details.faq summary::-webkit-details-marker { display: none; }
    details.faq summary::after { content: "+"; font-size: 18px; color: var(--ink-2); font-weight: 400; line-height: 1; }
    details.faq[open] summary::after { content: "−"; }
    details.faq .faq-body { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }

    /* Paired Phones List */
    .empty-devs {
      font-size: 12.5px;
      color: var(--ink-3);
      padding: 11px 14px;
      border-radius: 14px;
      background: rgba(255, 253, 249, 0.55);
      border: 1px dashed var(--border-strong);
    }

    .device-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 14px;
      border-radius: 14px;
      background: var(--card-white);
      border: 1px solid var(--border);
      margin-bottom: 8px;
      font-size: 13px;
      color: var(--ink);
    }

    .device-item:last-child { margin-bottom: 0; }

    .device-meta {
      font-size: 11px;
      color: var(--ink-3);
      font-family: "JetBrains Mono", ui-monospace, Consolas, monospace;
      margin-top: 2px;
    }

    /* Footer Controls Row */
    .controls-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 18px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      flex-wrap: wrap;
    }

    .toggle-label {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      font-weight: 500;
      color: var(--ink);
      cursor: pointer;
    }

    .ios-toggle {
      appearance: none;
      -webkit-appearance: none;
      width: 44px;
      height: 26px;
      border-radius: 999px;
      background: var(--surface-2);
      border: 1px solid rgba(20, 19, 17, 0.12);
      position: relative;
      cursor: pointer;
      transition: background-color 180ms ease, border-color 180ms ease;
      outline: none;
      flex-shrink: 0;
    }

    .ios-toggle::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: #fffdf9;
      box-shadow: 0 2px 5px rgba(20, 18, 14, 0.20);
      transition: transform 200ms var(--ease-out);
    }

    .ios-toggle:checked {
      background: var(--green);
      border-color: var(--green);
    }

    .ios-toggle:checked::after {
      transform: translateX(18px);
    }

    .ios-toggle:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    /* Quiet Mini Footer */
    .hub-footer {
      max-width: 980px;
      width: 100%;
      margin: 0 auto;
      padding: 8px 20px 26px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 8px 12px;
      font-size: 12.5px;
      color: var(--ink-3);
    }

    .hub-footer-brand {
      font-family: "Playfair Display", Georgia, serif;
      font-style: italic;
      font-weight: 700;
      font-size: 16px;
      color: var(--ink);
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <img class="brand-logo" src="/icon-192.png?v=3" alt="Click-It" />
        <div class="brand-copy">
          <span class="brand-name">Click-It</span>
          <span class="host-pill" id="hostSub">__INITIAL_HOST__</span>
        </div>
      </div>
      <div class="status-pill">
        <span class="dot" id="statusDot"></span>
        <span id="statusText">Ready to connect</span>
      </div>
    </div>
  </header>

  <main class="main">
    <div class="connected-banner" id="connectedBanner">
      <span><strong>Phone Connected!</strong> You can now control this laptop from your phone and minimize this window.</span>
    </div>

    <div class="grid">
      <!-- Left: QR & Pairing Stage -->
      <section class="hub-card">
        <div class="step-bar" id="stepBar">
          <button type="button" class="step-btn" id="btnStepApk" onclick="setQrMode('apk')">1. Get Phone App</button>
          <button type="button" class="step-btn active" id="btnStepPair" onclick="setQrMode('pair')">2. Connect Phone</button>
        </div>

        <div class="tabs" id="netTabs" style="display:none">
          <button type="button" class="tab active" data-net="lan" onclick="switchNet('lan')">Same Wi-Fi</button>
          <button type="button" class="tab" data-net="tunnel" id="tunnelTab" onclick="switchNet('tunnel')" style="display:none">Mobile Data (4G/5G)</button>
          <button type="button" class="tab" data-net="tailscale" id="tsTab" onclick="switchNet('tailscale')" style="display:none"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" style="vertical-align:-2px;margin-right:4px;" aria-hidden="true"><circle cx="5" cy="5" r="2.2" opacity="0.35"/><circle cx="12" cy="5" r="2.2" opacity="0.35"/><circle cx="19" cy="5" r="2.2" opacity="0.35"/><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/><circle cx="5" cy="19" r="2.2" opacity="0.35"/><circle cx="12" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2" opacity="0.35"/></svg>Tailscale</button>
          <button type="button" class="tab" data-net="wireguard" id="wgTab" onclick="switchNet('wireguard')" style="display:none">WireGuard</button>
        </div>

        <div class="qr-title" id="qrHeading">Scan with the Click-It App</div>
        <p class="qr-desc" id="qrDesc">Open <strong>Click-It</strong> on your phone and tap <strong>Scan QR Code</strong>.</p>

        <div class="qr-box" id="qrBox">__INITIAL_QR_SVG__</div>

        <div class="code-box">
          <code id="baseUrl">__INITIAL_BASE_URL__</code>
          <button type="button" class="copy-btn" id="copyUrlBtn" onclick="copyUrl()">Copy</button>
        </div>

        <button type="button" class="pill-dark" id="nextStepBtn" onclick="setQrMode('pair')" style="display:none">
          App Installed? Continue to Connect &rarr;
        </button>

        <div class="pin-row" id="pinRow">
          <div>
            <div class="pin-kicker">Manual Pairing PIN</div>
            <div class="pin" id="pinVal">__INITIAL_PIN__</div>
            <div class="ttl" id="pinTtl">Refreshes in __INITIAL_TTL__s</div>
          </div>
          <button type="button" class="pill-outline" onclick="rotatePin()">New PIN</button>
        </div>
      </section>

      <!-- Right: Setup Guide, Mobile Data Access & Paired Phones -->
      <section class="hub-card">
        <div class="right-body">
          <div>
            <div class="kicker">Simple 3-Step Setup</div>
            <ul class="plat-steps">
              <li>
                <span class="step-circle">1</span>
                <div>
                  <h3>Join the same Wi-Fi</h3>
                  <p>Make sure both your phone and this laptop are connected to the same Wi-Fi network.</p>
                </div>
              </li>
              <li>
                <span class="step-circle">2</span>
                <div>
                  <h3>Install the phone app (first time only)</h3>
                  <p>Click <strong>1. Get Phone App</strong> on the left and scan the QR code with your normal phone camera to download and install <strong>Click-It</strong>.</p>
                </div>
              </li>
              <li>
                <span class="step-circle">3</span>
                <div>
                  <h3>Scan to connect</h3>
                  <p>Open <strong>Click-It</strong> on your phone, tap <strong>Scan QR Code</strong>, and point at the <strong>2. Connect Phone</strong> QR code.</p>
                </div>
              </li>
            </ul>
          </div>

          <div class="tunnel-card" id="tunnelCard">
            <div class="tunnel-row">
              <div>
                <div class="tunnel-title">Mobile Data (4G/5G) Access</div>
                <div id="tunnelStatusText" class="tunnel-sub">Turn on if your phone is on mobile data instead of this Wi-Fi.</div>
              </div>
              <input type="checkbox" class="ios-toggle" id="tunnelChk" onchange="toggleTunnel(this.checked)" />
            </div>
            <div id="tunnelUrlText" class="tunnel-url mono"></div>
          </div>

          <details class="faq">
            <summary>Phone can't connect? Tap here for help</summary>
            <div class="faq-body">
              1. Same Wi-Fi: confirm both devices are on the same router.<br/>
              2. <strong>Phone on mobile data (4G/5G)?</strong> Turn on <strong>Mobile Data (4G/5G) Access</strong> above and scan the updated QR code — it creates an encrypted HTTPS tunnel automatically.<br/>
              3. Or install free <strong>Tailscale</strong> on both laptop and phone — Click-It saves both routes and switches automatically.<br/>
              4. If Windows blocked it, re-run <strong>Click-It Setup</strong> and click <strong>Yes</strong> on the Firewall prompt.<br/>
              5. iPhone / iPad users: scan the <strong>2. Connect Phone</strong> QR with Camera to open in Safari, then tap Share &rarr; Add to Home Screen.
            </div>
          </details>

          <div>
            <div class="kicker kicker-muted">Paired Phones (<span id="devCount">0</span>)</div>
            <div id="devList"><div class="empty-devs">No phones paired yet.</div></div>
          </div>
        </div>

        <div class="controls-row">
          <label class="toggle-label">
            <input type="checkbox" class="ios-toggle" id="startupChk" onchange="toggleStartup(this.checked)" />
            <span>Start automatically with Windows</span>
          </label>
          <button type="button" class="pill-danger" onclick="emergencyDisconnect()">Disconnect</button>
        </div>
      </section>
    </div>
  </main>

  <footer class="hub-footer">
    <span class="hub-footer-brand">Click-It</span>
    <span class="mono">v__INITIAL_VERSION__</span>
    <span>&middot;</span>
    <span>Local-first &middot; End-to-end token auth</span>
  </footer>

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

    function copyUrl() {
      var el = document.getElementById('baseUrl');
      var btn = document.getElementById('copyUrlBtn');
      if (!el || !btn || !navigator.clipboard) return;
      var text = (el.textContent || '').trim();
      if (!text) return;
      navigator.clipboard.writeText(text).then(function () {
        btn.textContent = 'Copied';
        setTimeout(function () { btn.textContent = 'Copy'; }, 1600);
      }).catch(function () {});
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
        var tCard = document.getElementById('tunnelCard');
        var tChk = document.getElementById('tunnelChk');
        var tTxt = document.getElementById('tunnelStatusText');
        var tUrl = document.getElementById('tunnelUrlText');
        var tActive = tInfo.status === 'downloading' || tInfo.status === 'starting' || tInfo.status === 'running';
        if (tCard) {
          tCard.classList.toggle('active', tActive && tInfo.status !== 'running');
          tCard.classList.toggle('running', tInfo.status === 'running' && Boolean(d.public_url));
        }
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
            tUrl.style.display = 'block';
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
          list.innerHTML = '<div class="empty-devs">No phones paired yet.</div>';
        } else {
          list.innerHTML = devs.map(function (dev) {
            return (
              '<div class="device-item">' +
                '<div><strong>' + escapeHtml(dev.device_name) + '</strong>' +
                '<div class="device-meta">' + escapeHtml(dev.last_ip || 'Paired') + '</div></div>' +
                '<button type="button" class="pill-danger" data-revoke-id="' + escapeHtml(dev.token_id) + '">Remove</button>' +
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
        .replace("__INITIAL_VERSION__", str(initial["version"]))
    )
    return HTMLResponse(content=html)
