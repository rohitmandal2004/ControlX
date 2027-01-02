"""FastAPI application factory for ControlX Agent."""
from __future__ import annotations

import asyncio
import logging
import socket
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Query, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app import __version__
from app.api.local_ui import local_ui_router
from app.api.routes import router as api_router
from app.controllers.clipboard_controller import ClipboardController
from app.controllers.input_controller import InputController
from app.controllers.media_controller import MediaController
from app.controllers.presentation_controller import PresentationController
from app.controllers.system_controller import SystemController
from app.security.manager import SecurityManager
from app.streaming.webrtc import ScreenStreamManager
from app.system.network import DiscoveryService
from app.system.tunnel import RemoteTunnelManager
from app.utils.config import AgentSettings
from app.utils.logging_setup import setup_logging
from app.websocket.manager import WebSocketManager

logger = logging.getLogger("controlx.server")


def _resolve_mobile_dist() -> Path | None:
    # Support PyInstaller 6 (_MEIPASS), frozen executable sibling, and monorepo dev layouts
    candidates: list[Path] = []
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.append(Path(meipass) / "mobile_dist")
    if getattr(sys, "frozen", False):
        candidates.append(Path(sys.executable).resolve().parent / "mobile_dist")
    candidates.extend(
        [
            Path(__file__).resolve().parents[1] / "mobile_dist",
            Path(__file__).resolve().parents[2] / "mobile" / "dist",
        ]
    )
    for path in candidates:
        if (path / "index.html").is_file():
            return path
    return None


def resolve_android_apk() -> Path | None:
    candidates: list[Path] = []
    if getattr(sys, "frozen", False):
        candidates.append(Path(sys.executable).resolve().parent / "downloads" / "ControlX.apk")
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.append(Path(meipass) / "downloads" / "ControlX.apk")
    candidates.extend(
        [
            Path(__file__).resolve().parents[1] / "downloads" / "ControlX.apk",
            Path(__file__).resolve().parents[3] / "release" / "ControlX.apk",
        ]
    )
    for path in candidates:
        if path.is_file():
            return path
    return None


def create_app(settings: AgentSettings | None = None) -> FastAPI:
    cfg = settings or AgentSettings.from_env()
    setup_logging(cfg.data_dir / "logs", level=cfg.log_level)

    security = SecurityManager(
        data_dir=cfg.data_dir,
        token_ttl_days=cfg.token_ttl_days,
        pin_ttl_seconds=cfg.pin_ttl_seconds,
    )
    input_ctrl = InputController()
    clipboard_ctrl = ClipboardController(input_ctrl)
    media_ctrl = MediaController(input_ctrl)
    system_ctrl = SystemController()
    presentation_ctrl = PresentationController(input_ctrl)
    stream_mgr = ScreenStreamManager()
    ws_manager = WebSocketManager(
        security=security,
        input_ctrl=input_ctrl,
        clipboard_ctrl=clipboard_ctrl,
        media_ctrl=media_ctrl,
        system_ctrl=system_ctrl,
        presentation_ctrl=presentation_ctrl,
        stream_mgr=stream_mgr,
    )
    use_tls = bool(cfg.tls_cert_path and cfg.tls_key_path)
    tunnel_mgr = RemoteTunnelManager(
        data_dir=cfg.data_dir,
        local_port=cfg.port,
        use_tls=use_tls,
        static_public_url=cfg.public_url,
    )
    discovery = DiscoveryService(
        hostname=socket.gethostname(),
        port=cfg.port,
        discovery_port=cfg.discovery_port,
        enable_mdns=cfg.enable_mdns,
        enable_udp=cfg.enable_udp_discovery,
        extra_info_provider=lambda: {
            "public_url": tunnel_mgr.get_public_url(),
            "use_tls": use_tls,
        },
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.loop = asyncio.get_running_loop()
        await discovery.start()
        if cfg.auto_tunnel:
            tunnel_mgr.start_async()
        pin, ttl = security.get_active_pin()
        logger.info("ControlX Agent v%s ready on %s:%d | Pairing PIN: %s (TTL %ds)", __version__, cfg.host, cfg.port, pin, ttl)
        try:
            yield
        finally:
            tunnel_mgr.stop()
            await ws_manager.emergency_disconnect_all(revoke_all=False, lock_workstation=False)
            await stream_mgr.stop_all()
            await discovery.stop()
            logger.info("ControlX Agent shut down cleanly.")

    app = FastAPI(
        title="ControlX Agent",
        version=__version__,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Filename"],
    )

    app.state.settings = cfg
    app.state.started_at = time.time()
    app.state.security = security
    app.state.input_ctrl = input_ctrl
    app.state.clipboard_ctrl = clipboard_ctrl
    app.state.media_ctrl = media_ctrl
    app.state.system_ctrl = system_ctrl
    app.state.presentation_ctrl = presentation_ctrl
    app.state.stream_mgr = stream_mgr
    app.state.ws_manager = ws_manager
    app.state.tunnel_mgr = tunnel_mgr
    app.state.discovery = discovery

    app.include_router(api_router)
    app.include_router(local_ui_router)

    @app.get("/download/ControlX.apk", include_in_schema=False)
    async def download_android_apk() -> FileResponse:
        apk = resolve_android_apk()
        if apk is None:
            from fastapi import HTTPException

            raise HTTPException(status_code=404, detail="ControlX.apk has not been built yet.")
        return FileResponse(
            str(apk),
            media_type="application/vnd.android.package-archive",
            filename="ControlX.apk",
        )

    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket, token: str | None = Query(default=None)) -> None:
        header_auth = websocket.headers.get("authorization")
        resolved_token = token
        if not resolved_token and header_auth and header_auth.lower().startswith("bearer "):
            resolved_token = header_auth.split(" ", 1)[1].strip()
        await ws_manager.handle_connection(websocket, resolved_token)

    # Optionally serve the built Android PWA directly from the agent
    mobile_dist = _resolve_mobile_dist()
    if mobile_dist is not None:
        assets_dir = mobile_dist / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_pwa(full_path: str) -> FileResponse:
            candidate = (mobile_dist / full_path).resolve()
            if full_path and candidate.is_file() and str(candidate).startswith(str(mobile_dist.resolve())):
                return FileResponse(str(candidate))
            return FileResponse(str(mobile_dist / "index.html"))

    return app
