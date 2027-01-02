"""Windows system tray integration for silent background operation without a terminal."""
from __future__ import annotations

import asyncio
import logging
import os
import threading
import webbrowser
from typing import Any, Callable

from PIL import Image, ImageDraw

from app.system.network import detect_network_interfaces
from app.system.startup import is_startup_enabled, set_startup_enabled

logger = logging.getLogger("controlx.tray")


def _create_tray_icon_image() -> Image.Image:
    # Prefer the high-resolution bundled controlx.ico for exact brand consistency
    from pathlib import Path
    import sys

    candidates = [
        Path(__file__).resolve().parents[1] / "controlx.ico",
        Path(getattr(sys, "_MEIPASS", "")) / "controlx.ico",
        Path(sys.executable).resolve().parent / "controlx.ico",
    ]
    for ico_path in candidates:
        if ico_path.is_file():
            try:
                with Image.open(ico_path) as ico:
                    return ico.convert("RGBA").resize((64, 64), Image.Resampling.LANCZOS)
            except Exception:
                pass

    # Fallback: 4x supersampled obsidian squircle + sapphire display + ripples + sculpted cursor
    s = 256
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([8, 8, s - 8, s - 8], radius=58, fill=(22, 22, 25, 255), outline=(64, 64, 70, 255), width=5)
    # Stand
    draw.polygon([(118, 162), (138, 162), (142, 187), (114, 187)], fill=(132, 132, 138, 255))
    draw.rounded_rectangle([92, 185, 164, 194], radius=5, fill=(161, 161, 166, 255))
    # Display bezel + sapphire screen
    draw.rounded_rectangle([38, 46, 218, 162], radius=22, fill=(209, 209, 214, 255))
    draw.rounded_rectangle([44, 52, 212, 156], radius=16, fill=(10, 132, 255, 255))
    # Concentric tap ripples
    cx, cy = 144, 108
    draw.ellipse([cx - 42, cy - 42, cx + 42, cy + 42], outline=(255, 255, 255, 95), width=5)
    draw.ellipse([cx - 23, cy - 23, cx + 23, cy + 23], outline=(255, 255, 255, 170), width=6)
    draw.ellipse([cx - 8, cy - 8, cx + 8, cy + 8], fill=(255, 255, 255, 230))
    # Sculpted pointer
    ptr = [(145, 110), (143, 176), (160, 160), (174, 193), (189, 186), (175, 154), (201, 150)]
    draw.polygon(ptr, fill=(255, 255, 255, 255), outline=(10, 18, 32, 210))
    return img.resize((64, 64), Image.Resampling.LANCZOS)


def get_local_pair_url(app: Any) -> str:
    cfg = app.state.settings
    scheme = "https" if (cfg.tls_cert_path and cfg.tls_key_path) else "http"
    return f"{scheme}://127.0.0.1:{cfg.port}/local/pair"


def run_tray(app: Any, shutdown_callback: Callable[[], None]) -> None:
    """Launch a pystray system tray icon on Windows. Falls back gracefully if pystray is unavailable."""
    try:
        import pystray
    except Exception as exc:
        logger.warning("System tray unavailable (%s); running headless.", exc)
        return

    def get_pin_label(_item: Any) -> str:
        pin, ttl = app.state.security.get_active_pin()
        return f"Pairing PIN: {pin} ({ttl}s)"

    def get_addr_label(_item: Any) -> str:
        net = detect_network_interfaces()
        port = app.state.settings.port
        lan = net.get("primary_lan_ip") or "127.0.0.1"
        ts = net.get("primary_tailscale_ip")
        if ts:
            return f"LAN {lan}:{port} | TS {ts}:{port}"
        return f"LAN {lan}:{port}"

    def get_status_label(_item: Any) -> str:
        count = app.state.ws_manager.active_session_count()
        return f"Status: {'Connected (' + str(count) + ')' if count else 'Waiting for device'}"

    def on_open_pairing(_icon: Any, _item: Any) -> None:
        try:
            webbrowser.open(get_local_pair_url(app))
        except Exception as exc:
            logger.warning("Could not open local pairing hub: %s", exc)

    def on_rotate_pin(icon: Any, _item: Any) -> None:
        pin, _ = app.state.security.rotate_pin()
        try:
            icon.notify(f"New pairing PIN: {pin}", "Click-It")
        except Exception:
            pass
        icon.update_menu()

    def on_toggle_startup(icon: Any, _item: Any) -> None:
        set_startup_enabled(not is_startup_enabled())
        icon.update_menu()

    def is_tunnel_active(_item: Any) -> bool:
        mgr = getattr(app.state, "tunnel_mgr", None)
        if not mgr:
            return False
        return mgr.status_dict().get("status") in ("downloading", "starting", "running")

    def on_toggle_tunnel(icon: Any, _item: Any) -> None:
        mgr = getattr(app.state, "tunnel_mgr", None)
        if not mgr:
            return
        cur = mgr.status_dict().get("status")
        if cur in ("downloading", "starting", "running"):
            mgr.stop()
            try:
                icon.notify("Mobile Data (4G/5G) tunnel stopped.", "Click-It")
            except Exception:
                pass
        else:
            mgr.start_async()
            try:
                icon.notify("Starting Mobile Data (4G/5G) tunnel...", "Click-It")
            except Exception:
                pass
        icon.update_menu()

    def on_open_logs(_icon: Any, _item: Any) -> None:
        log_dir = app.state.settings.data_dir / "logs"
        if os.name == "nt" and log_dir.exists():
            os.startfile(str(log_dir))  # type: ignore[attr-defined]

    def on_emergency_disconnect(icon: Any, _item: Any) -> None:
        loop = getattr(app.state, "loop", None)
        if loop and loop.is_running():
            asyncio.run_coroutine_threadsafe(app.state.ws_manager.emergency_disconnect_all(), loop)
        else:
            def _trigger() -> None:
                try:
                    asyncio.run(app.state.ws_manager.emergency_disconnect_all())
                except Exception:
                    pass

            threading.Thread(target=_trigger, daemon=True).start()
        try:
            icon.notify("All remote sessions disconnected.", "Click-It Emergency Stop")
        except Exception:
            pass

    def on_quit(icon: Any, _item: Any) -> None:
        icon.stop()
        shutdown_callback()

    menu = pystray.Menu(
        pystray.MenuItem("Pair Smartphone (Show QR Code)", on_open_pairing, default=True),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem(get_status_label, None, enabled=False),
        pystray.MenuItem(get_addr_label, None, enabled=False),
        pystray.MenuItem(get_pin_label, None, enabled=False),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Generate New Pairing PIN", on_rotate_pin),
        pystray.MenuItem(
            "Mobile Data (4G/5G) Tunnel",
            on_toggle_tunnel,
            checked=is_tunnel_active,
        ),
        pystray.MenuItem(
            "Start on Windows Login",
            on_toggle_startup,
            checked=lambda _item: is_startup_enabled(),
        ),
        pystray.MenuItem("Open Log Folder", on_open_logs),
        pystray.MenuItem("Emergency Disconnect All", on_emergency_disconnect),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Quit Click-It", on_quit),
    )

    icon = pystray.Icon("Click-It", _create_tray_icon_image(), "Click-It", menu)
    icon.run()
