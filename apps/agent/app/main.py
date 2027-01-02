"""Entrypoint for ControlX Windows Agent (supports --tray silent background mode and CLI mode)."""
from __future__ import annotations

import argparse
import logging
import os
import sys
import threading
import time
import webbrowser

import uvicorn

from app.server import create_app
from app.tray import get_local_pair_url, run_tray
from app.utils.config import AgentSettings


def _ensure_safe_stdio() -> bool:
    """In PyInstaller windowed mode (console=False) or pythonw, sys.stdout/stderr are None."""
    windowed = sys.stdout is None or sys.stderr is None
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    return windowed


def _open_pairing_when_ready(app: object, delay: float = 1.2) -> None:
    def _worker() -> None:
        time.sleep(delay)
        try:
            webbrowser.open(get_local_pair_url(app))
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True).start()


def main() -> None:
    windowed = _ensure_safe_stdio()

    parser = argparse.ArgumentParser(description="ControlX Wireless Laptop Remote Control Agent")
    parser.add_argument("--host", default=None, help="Bind host (default from CONTROLX_HOST or 0.0.0.0)")
    parser.add_argument("--port", type=int, default=None, help="Bind port (default 8765)")
    parser.add_argument("--tray", action="store_true", help="Run with Windows system tray icon (no terminal needed)")
    parser.add_argument("--open-pair", action="store_true", help="Open local QR code pairing page in browser on startup")
    args = parser.parse_args()

    settings = AgentSettings.from_env()
    if args.host:
        settings.host = args.host
    if args.port:
        settings.port = args.port

    app = create_app(settings)
    logger = logging.getLogger("controlx.main")

    uv_kwargs: dict[str, object] = {
        "host": settings.host,
        "port": settings.port,
        "log_level": settings.log_level.lower(),
        "ssl_certfile": settings.tls_cert_path,
        "ssl_keyfile": settings.tls_key_path,
        "ws_ping_interval": 15.0,
        "ws_ping_timeout": 15.0,
    }
    if windowed or getattr(sys, "frozen", False):
        # Avoid Uvicorn default TTY formatter calling isatty() on None / devnull in windowed builds
        uv_kwargs["log_config"] = None

    uv_config = uvicorn.Config(app, **uv_kwargs)  # type: ignore[arg-type]
    server = uvicorn.Server(uv_config)

    if args.open_pair or (sys.platform == "darwin" and getattr(sys, "frozen", False)):
        _open_pairing_when_ready(app)

    try:
        if args.tray:
            server_thread = threading.Thread(target=server.run, daemon=True)
            server_thread.start()

            def shutdown() -> None:
                server.should_exit = True

            run_tray(app, shutdown)
            server.should_exit = True
            server_thread.join(timeout=5)
        else:
            server.run()
    except Exception:
        logger.exception("ControlX Agent terminated with an unhandled error")
        raise


if __name__ == "__main__":
    main()
