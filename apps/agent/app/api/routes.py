"""REST API routes for ControlX Agent."""
from __future__ import annotations

import os
import re
import socket
import sys
import time
import urllib.parse
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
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


class ClipboardSetRequest(BaseModel):
    text: str = Field(max_length=50000)
    paste: bool = False


MAX_UPLOAD_BYTES = 500 * 1024 * 1024  # 500 MB per file


def _get_drop_dir(request: Request) -> Path:
    custom = os.environ.get("CONTROLX_DROP_DIR")
    if custom:
        drop_dir = Path(custom)
    else:
        drop_dir = Path.home() / "Downloads" / "ControlX"
    drop_dir.mkdir(parents=True, exist_ok=True)
    return drop_dir


def _resolve_allowed_folder(folder_key: str, request: Request) -> Path:
    key = (folder_key or "downloads").lower().strip()
    if key == "controlx":
        return _get_drop_dir(request)
    if key == "downloads":
        custom = os.environ.get("CONTROLX_DROP_DIR")
        if custom:
            p = Path(custom)
            p.mkdir(parents=True, exist_ok=True)
            return p
        p = Path.home() / "Downloads"
        p.mkdir(parents=True, exist_ok=True)
        return p
    if key == "desktop":
        p = Path.home() / "Desktop"
        if not p.exists():
            p = Path.home() / "OneDrive" / "Desktop"
        p.mkdir(parents=True, exist_ok=True)
        return p
    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported folder. Use downloads, desktop, or controlx.")


def _sanitize_filename(raw_name: str) -> str:
    decoded = urllib.parse.unquote(raw_name or "").strip()
    base = Path(decoded.replace("\\", "/")).name
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", base).strip(" .")
    if not cleaned:
        cleaned = f"file_{int(time.time())}.bin"
    return cleaned[:160]


def _unique_dest_path(folder: Path, filename: str) -> Path:
    candidate = folder / filename
    if not candidate.exists():
        return candidate
    stem = candidate.stem
    suffix = candidate.suffix
    for idx in range(1, 1000):
        alt = folder / f"{stem} ({idx}){suffix}"
        if not alt.exists():
            return alt
    return folder / f"{stem}_{int(time.time())}{suffix}"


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


def _build_endpoints(request: Request) -> dict[str, Any]:
    net = detect_network_interfaces()
    settings = request.app.state.settings
    tunnel_mgr = getattr(request.app.state, "tunnel_mgr", None)
    public_url = tunnel_mgr.get_public_url() if tunnel_mgr else None
    public_host = os.getenv("CONTROLX_PUBLIC_HOST", "").strip() or None
    use_tls = bool(settings.tls_cert_path and settings.tls_key_path)
    return {
        "lan_ip": net.get("primary_lan_ip"),
        "tailscale_ip": net.get("primary_tailscale_ip"),
        "wireguard_ip": net.get("primary_wireguard_ip"),
        "lan_ips": net.get("lan_ips", []),
        "public_url": public_url,
        "public_host": public_host,
        "port": settings.port,
        "use_tls": use_tls,
    }


@router.get("/diagnostics")
async def diagnostics(request: Request) -> dict[str, Any]:
    net = detect_network_interfaces()
    discovery = request.app.state.discovery
    tunnel_mgr = getattr(request.app.state, "tunnel_mgr", None)
    tunnel_status = tunnel_mgr.status_dict() if tunnel_mgr else None
    net["public_url"] = tunnel_mgr.get_public_url() if tunnel_mgr else None
    client_ip = request.client.host if request.client else "unknown"
    return {
        "hostname": socket.gethostname(),
        "port": request.app.state.settings.port,
        "bind_mode": request.app.state.settings.bind_mode,
        "client_ip": client_ip,
        "client_network_mode": classify_ip(client_ip),
        "interfaces": net,
        "tunnel": tunnel_status,
        "mdns_active": discovery.mdns_active,
        "udp_discovery_active": discovery.udp_active,
        "webrtc_available": request.app.state.stream_mgr.available,
        "active_sessions": request.app.state.ws_manager.active_session_count(),
        "startup_enabled": is_startup_enabled(),
    }


@router.get("/auth/verify")
async def auth_verify(request: Request, auth: StoredDevice = Depends(require_auth)) -> dict[str, Any]:
    return {
        "valid": True,
        "token_id": auth.token_id,
        "device_name": auth.device_name,
        "laptop_name": socket.gethostname(),
        "endpoints": _build_endpoints(request),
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
        "endpoints": _build_endpoints(request),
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


@router.get("/clipboard")
async def get_clipboard(request: Request, auth: StoredDevice = Depends(require_auth)) -> dict[str, Any]:
    if not auth.permissions.keyboard:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Keyboard/clipboard permission disabled.")
    return request.app.state.clipboard_ctrl.get_text()


@router.post("/clipboard")
async def set_clipboard(
    body: ClipboardSetRequest,
    request: Request,
    auth: StoredDevice = Depends(require_auth),
) -> dict[str, Any]:
    if not auth.permissions.keyboard:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Keyboard/clipboard permission disabled.")
    return request.app.state.clipboard_ctrl.set_text(body.text, paste=body.paste)


@router.post("/files/upload")
async def upload_file(
    request: Request,
    x_filename: str = Header(default="upload.bin", alias="X-Filename"),
    auth: StoredDevice = Depends(require_auth),
) -> dict[str, Any]:
    if not auth.permissions.system:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="File transfer permission disabled.")

    drop_dir = _get_drop_dir(request)
    safe_name = _sanitize_filename(x_filename)
    dest = _unique_dest_path(drop_dir, safe_name)

    total_bytes = 0
    try:
        with dest.open("wb") as fh:
            async for chunk in request.stream():
                if not chunk:
                    continue
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail="File exceeds 500 MB upload limit.",
                    )
                fh.write(chunk)
    except HTTPException:
        dest.unlink(missing_ok=True)
        raise
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(exc))

    return {
        "saved": True,
        "filename": dest.name,
        "size_bytes": total_bytes,
        "folder": str(drop_dir),
    }


@router.get("/files/recent")
async def list_recent_files(request: Request, auth: StoredDevice = Depends(require_auth)) -> dict[str, Any]:
    if not auth.permissions.system:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="File transfer permission disabled.")
    drop_dir = _get_drop_dir(request)
    items: list[dict[str, Any]] = []
    for p in sorted(drop_dir.iterdir(), key=lambda f: f.stat().st_mtime, reverse=True):
        if p.is_file():
            st = p.stat()
            items.append(
                {
                    "filename": p.name,
                    "size_bytes": st.st_size,
                    "modified_at": int(st.st_mtime * 1000),
                }
            )
            if len(items) >= 15:
                break
    return {"folder": str(drop_dir), "files": items}


@router.post("/files/open-folder")
async def open_drop_folder(request: Request, auth: StoredDevice = Depends(require_auth)) -> dict[str, Any]:
    if not auth.permissions.system:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="File transfer permission disabled.")
    drop_dir = _get_drop_dir(request)
    opened = False
    if os.environ.get("CONTROLX_INPUT_DRY_RUN", "false").lower() != "true":
        if os.name == "nt":
            try:
                os.startfile(str(drop_dir))  # type: ignore[attr-defined]
                opened = True
            except Exception:
                pass
        elif sys.platform == "darwin":
            try:
                import subprocess

                subprocess.Popen(["open", str(drop_dir)], shell=False)
                opened = True
            except Exception:
                pass
    return {"opened": opened, "folder": str(drop_dir)}


@router.get("/files/browse")
async def browse_laptop_files(
    request: Request,
    folder: str = Query(default="downloads"),
    auth: StoredDevice = Depends(require_auth),
) -> dict[str, Any]:
    if not auth.permissions.system:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="File transfer permission disabled.")
    target_dir = _resolve_allowed_folder(folder, request)
    items: list[dict[str, Any]] = []
    try:
        entries = sorted(
            (p for p in target_dir.iterdir() if p.is_file() and not p.name.startswith(".") and p.name.lower() != "desktop.ini"),
            key=lambda f: f.stat().st_mtime,
            reverse=True,
        )
        for p in entries[:30]:
            st = p.stat()
            items.append(
                {
                    "filename": p.name,
                    "size_bytes": st.st_size,
                    "modified_at": int(st.st_mtime * 1000),
                }
            )
    except OSError:
        pass
    return {"folder_key": folder.lower().strip(), "folder": str(target_dir), "files": items}


@router.get("/files/download")
async def download_laptop_file(
    request: Request,
    folder: str = Query(default="downloads"),
    filename: str = Query(...),
    token: str | None = Query(default=None),
    authorization: str | None = Header(default=None),
) -> FileResponse:
    resolved_token = _extract_bearer(authorization) or token
    client_ip = request.client.host if request.client else "unknown"
    auth = request.app.state.security.authenticate_token(resolved_token, client_ip=client_ip)
    if auth is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.")
    if not auth.permissions.system:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="File transfer permission disabled.")

    target_dir = _resolve_allowed_folder(folder, request).resolve()
    safe_name = Path(filename.replace("\\", "/")).name
    if not safe_name or safe_name != filename or safe_name in (".", ".."):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename.")

    candidate = (target_dir / safe_name).resolve()
    if candidate.parent != target_dir or not candidate.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")

    return FileResponse(str(candidate), filename=candidate.name)
