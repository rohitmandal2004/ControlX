"""Entrypoint for ControlX Windows Agent (supports --tray silent background mode and CLI mode)."""
from __future__ import annotations

import argparse
import threading

import uvicorn

from app.server import create_app
from app.tray import run_tray
from app.utils.config import AgentSettings


def main() -> None:
    parser = argparse.ArgumentParser(description="ControlX Wireless Laptop Remote Control Agent")
    parser.add_argument("--host", default=None, help="Bind host (default from CONTROLX_HOST or 0.0.0.0)")
    parser.add_argument("--port", type=int, default=None, help="Bind port (default 8765)")
    parser.add_argument("--tray", action="store_true", help="Run with Windows system tray icon (no terminal needed)")
    args = parser.parse_args()

    settings = AgentSettings.from_env()
    if args.host:
        settings.host = args.host
    if args.port:
        settings.port = args.port

    app = create_app(settings)

    uv_config = uvicorn.Config(
        app,
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level.lower(),
        ssl_certfile=settings.tls_cert_path,
        ssl_keyfile=settings.tls_key_path,
    )
    server = uvicorn.Server(uv_config)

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


if __name__ == "__main__":
    main()
