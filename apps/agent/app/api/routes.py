"""REST API routes for ControlX Agent."""
from __future__ import annotations

import socket
import time
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field

from app import __version__
from app.security.manager import DevicePermissions, StoredDevice
from app.system.network import classify_ip, detect_network_interfaces
from app.system.startup import is_startup_enabled, set_startup_enabled

router = APIRouter(prefix="/api/v1", tags=["controlx"])


class PairConfirmRequest(BaseModel):
    pin: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    device_name: str = Field(min_length=1, max_length=64)
    device_type: str = Field(default="android", max_length=32)


class EmergencyDisconnectRequest(BaseModel):
    revoke_all: bool = False
    lock_workstation: bool = False


class StartupToggleRequest(BaseModel):
    enabled: bool


def _require_local_client(request: Request) -> None:
    host = request.client.host if request.client else ""
    if host not in ("127.0.0.1", "::1", "localhost", "testclient"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This endpoint is restricted to local host management.",
        )


def _extract_bearer(authorization: str | None = Header(default=None)) -> str | None:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def require_auth(request: Request, token: str | None = Depends(_extract_bearer)) -> StoredDevice:
    client_ip = request.client.host if request.client else "unknown"
    device = request.app.state.security.authenticate_token(token, client_ip=client_ip)
    if device is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid, expired, or revoked authentication token.",
        )
    return device


@router.get("/health")
async def health(request: Request) -> dict[str, Any]:
    started_at: float = request.app.state.started_at
    return {
        "status": "ok",
        "service": "controlx-agent",
        "version": __version__,
        "hostname": socket.gethostname(),
        "uptime_seconds": int(max(0, time.time() - started_at)),
        "active_sessions": request.app.state.ws_manager.active_session_count(),
    }


@router.get("/diagnostics")
async def diagnostics(request: Request) -> dict[str, Any]:
    net = detect_network_interfaces()
    discovery = request.app.state.discovery
    client_ip = request.client.host if request.client else "unknown"
    return {
        "hostname": socket.gethostname(),
        "port": request.app.state.settings.port,
        "bind_mode": request.app.state.settings.bind_mode,
        "client_ip": client_ip,
        "client_network_mode": classify_ip(client_ip),
        "interfaces": net,
        "mdns_active": discovery.mdns_active,
        "udp_discovery_active": discovery.udp_active,
        "webrtc_available": request.app.state.stream_mgr.available,
        "active_sessions": request.app.state.ws_manager.active_session_count(),
        "startup_enabled": is_startup_enabled(),
    }


@router.get("/capabilities")
async def capabilities(request: Request) -> dict[str, Any]:
    return {
        "input_backend": request.app.state.input_ctrl.backend,
        "media": request.app.state.media_ctrl.capabilities(),
        "webrtc_available": request.app.state.stream_mgr.available,
        "monitors": request.app.state.stream_mgr.get_monitors(),
        "approved_apps": request.app.state.system_ctrl.list_approved_apps(),
    }


@router.get("/local/pairing-pin")
async def get_local_pin(request: Request) -> dict[str, Any]:
    _require_local_client(request)
    pin, ttl = request.app.state.security.get_active_pin()
    return {"pin": pin, "expires_in_seconds": ttl}


@router.post("/local/pairing-pin/rotate")
async def rotate_local_pin(request: Request) -> dict[str, Any]:
    _require_local_client(request)
    pin, ttl = request.app.state.security.rotate_pin()
    return {"pin": pin, "expires_in_seconds": ttl}


@router.post("/local/startup")
async def toggle_local_startup(body: StartupToggleRequest, request: Request) -> dict[str, Any]:
    _require_local_client(request)
    ok, msg = set_startup_enabled(body.enabled)
    return {"ok": ok, "enabled": is_startup_enabled(), "message": msg}


@router.post("/pair/confirm")
async def pair_confirm(body: PairConfirmRequest, request: Request) -> dict[str, Any]:
    client_ip = request.client.host if request.client else "unknown"
    token, result = request.app.state.security.confirm_pairing(
        pin=body.pin,
        device_name=body.device_name,
        device_type=body.device_type,
        client_ip=client_ip,
    )
    if token is None:
        code = str(result)
        status_code = status.HTTP_429_TOO_MANY_REQUESTS if code == "RATE_LIMITED" else status.HTTP_401_UNAUTHORIZED
        raise HTTPException(status_code=status_code, detail=code)

    device: StoredDevice = result  # type: ignore[assignment]
    return {
        "token": token,
        "token_id": device.token_id,
        "device_name": device.device_name,
        "expires_at": device.expires_at,
        "permissions": device.permissions.model_dump(),
        "laptop_name": socket.gethostname(),
        "network_mode": classify_ip(client_ip),
    }


@router.get("/devices")
async def list_devices(request: Request, _auth: StoredDevice = Depends(require_auth)) -> dict[str, Any]:
    return {"devices": request.app.state.security.list_devices()}


@router.patch("/devices/{token_id}/permissions")
async def update_device_permissions(
    token_id: str,
    permissions: DevicePermissions,
    request: Request,
    _auth: StoredDevice = Depends(require_auth),
) -> dict[str, Any]:
    updated = request.app.state.security.update_permissions(token_id, permissions)
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    return {"device": updated}


@router.delete("/devices/{token_id}")
async def revoke_device(
    token_id: str,
    request: Request,
    _auth: StoredDevice = Depends(require_auth),
) -> dict[str, Any]:
    ok = request.app.state.security.revoke_device(token_id)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    disconnected = await request.app.state.ws_manager.disconnect_token(token_id, reason="device_revoked")
    return {"revoked": True, "token_id": token_id, "disconnected_sessions": disconnected}


@router.get("/history")
async def get_history(request: Request, limit: int = 50, _auth: StoredDevice = Depends(require_auth)) -> dict[str, Any]:
    return {"history": request.app.state.security.get_history(limit=max(1, min(limit, 200)))}


@router.post("/security/emergency-disconnect")
async def emergency_disconnect(
    body: EmergencyDisconnectRequest,
    request: Request,
    _auth: StoredDevice = Depends(require_auth),
) -> dict[str, Any]:
    res = await request.app.state.ws_manager.emergency_disconnect_all(
        revoke_all=body.revoke_all,
        lock_workstation=body.lock_workstation,
    )
    return res
