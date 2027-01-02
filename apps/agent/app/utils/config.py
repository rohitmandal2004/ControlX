"""Configuration management and secure local storage for ControlX Agent."""
from __future__ import annotations

import json
import os
import stat
import threading
import time
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field


def _normalize_public_url(raw: str | None) -> str | None:
    if not raw:
        return None
    val = raw.strip().rstrip("/")
    if not val:
        return None
    if not val.startswith(("http://", "https://")):
        val = f"https://{val}"
    return val


def default_data_dir() -> Path:
    env_dir = os.environ.get("CONTROLX_DATA_DIR")
    if env_dir:
        return Path(env_dir)
    if os.name == "nt":
        appdata = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA")
        if appdata:
            return Path(appdata) / "ControlX"
    return Path.home() / ".controlx"


class AgentSettings(BaseModel):
    host: str = Field(default="0.0.0.0")
    port: int = Field(default=8765, ge=1024, le=65535)
    discovery_port: int = Field(default=8766, ge=1024, le=65535)
    bind_mode: str = Field(default="private_all")  # local_only | tailscale_only | private_all
    token_ttl_days: int = Field(default=30, ge=1, le=365)
    pin_ttl_seconds: int = Field(default=300, ge=60, le=900)
    enable_mdns: bool = Field(default=True)
    enable_udp_discovery: bool = Field(default=True)
    auto_tunnel: bool = Field(default=False)
    public_url: str | None = Field(default=None)
    auto_start: bool = Field(default=False)
    log_level: str = Field(default="INFO")
    data_dir: Path = Field(default_factory=default_data_dir)
    tls_cert_path: str | None = Field(default=None)
    tls_key_path: str | None = Field(default=None)

    @classmethod
    def from_env(cls) -> "AgentSettings":
        try:
            from dotenv import load_dotenv

            for candidate in (default_data_dir() / "controlx.env", Path.cwd() / "controlx.env"):
                if candidate.is_file():
                    load_dotenv(candidate, override=False)
                    break
        except Exception:
            pass

        return cls(
            host=os.environ.get("CONTROLX_HOST", "0.0.0.0"),
            port=int(os.environ.get("CONTROLX_PORT", "8765")),
            discovery_port=int(os.environ.get("CONTROLX_DISCOVERY_PORT", "8766")),
            bind_mode=os.environ.get("CONTROLX_BIND_MODE", "private_all"),
            token_ttl_days=int(os.environ.get("CONTROLX_TOKEN_TTL_DAYS", "30")),
            pin_ttl_seconds=int(os.environ.get("CONTROLX_PIN_TTL_SECONDS", "300")),
            enable_mdns=os.environ.get("CONTROLX_ENABLE_MDNS", "true").lower() == "true",
            enable_udp_discovery=os.environ.get("CONTROLX_ENABLE_UDP_DISCOVERY", "true").lower() == "true",
            auto_tunnel=os.environ.get("CONTROLX_AUTO_TUNNEL", "false").lower() == "true",
            public_url=_normalize_public_url(
                os.environ.get("CONTROLX_PUBLIC_URL") or os.environ.get("CONTROLX_PUBLIC_HOST")
            ),
            log_level=os.environ.get("CONTROLX_LOG_LEVEL", "INFO"),
            data_dir=default_data_dir(),
            tls_cert_path=os.environ.get("CONTROLX_TLS_CERT") or None,
            tls_key_path=os.environ.get("CONTROLX_TLS_KEY") or None,
        )


class SecureJsonStore:
    """Atomic, permission-restricted JSON persistence for agent state."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def load(self, default: dict[str, Any]) -> dict[str, Any]:
        if not self.path.exists():
            return json.loads(json.dumps(default))
        try:
            with self.path.open("r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict):
                return data
        except (OSError, json.JSONDecodeError):
            pass
        return json.loads(json.dumps(default))

    def save(self, data: dict[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = self.path.with_name(f"{self.path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
        with tmp_path.open("w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2, sort_keys=True)
        if os.name != "nt":
            os.chmod(tmp_path, stat.S_IRUSR | stat.S_IWUSR)
        last_err: Exception | None = None
        for attempt in range(5):
            try:
                os.replace(tmp_path, self.path)
                return
            except PermissionError as exc:
                last_err = exc
                if attempt < 4:
                    time.sleep(0.025)
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        if last_err is not None:
            raise last_err
