"""Security manager: one-time pairing PIN, cryptographic bearer tokens, permissions, and connection history."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from app.utils.config import SecureJsonStore


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


class DevicePermissions(BaseModel):
    mouse: bool = True
    keyboard: bool = True
    media: bool = True
    system: bool = True
    power: bool = True
    presentation: bool = True
    screen: bool = True


class StoredDevice(BaseModel):
    token_id: str
    token_hash: str
    device_name: str
    device_type: str = "android"
    created_at: str
    expires_at: str
    last_seen_at: str | None = None
    last_ip: str | None = None
    revoked: bool = False
    permissions: DevicePermissions = Field(default_factory=DevicePermissions)

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "token_id": self.token_id,
            "device_name": self.device_name,
            "device_type": self.device_type,
            "created_at": self.created_at,
            "expires_at": self.expires_at,
            "last_seen_at": self.last_seen_at,
            "last_ip": self.last_ip,
            "revoked": self.revoked,
            "permissions": self.permissions.model_dump(),
        }


class ConnectionHistoryEntry(BaseModel):
    session_id: str
    token_id: str
    device_name: str
    client_ip: str
    network_mode: str
    connected_at: str
    disconnected_at: str | None = None
    reason: str | None = None


class TokenBucket:
    """Thread-safe token bucket rate limiter."""

    def __init__(self, rate_per_sec: float, capacity: float) -> None:
        self.rate = rate_per_sec
        self.capacity = capacity
        self._buckets: dict[str, tuple[float, float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, cost: float = 1.0) -> bool:
        now = time.monotonic()
        with self._lock:
            tokens, last = self._buckets.get(key, (self.capacity, now))
            elapsed = max(0.0, now - last)
            tokens = min(self.capacity, tokens + elapsed * self.rate)
            if tokens < cost:
                self._buckets[key] = (tokens, now)
                return False
            self._buckets[key] = (tokens - cost, now)
            return True


class ReplayGuard:
    """Sliding-window duplicate and replay protection for command request_ids."""

    def __init__(self, ttl_seconds: float = 60.0, max_skew_seconds: float = 30.0, max_entries: int = 10000) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_skew_seconds = max_skew_seconds
        self.max_entries = max_entries
        self._seen: OrderedDict[str, float] = OrderedDict()
        self._lock = threading.Lock()

    def check_and_record(
        self, request_id: str, client_timestamp_ms: int, allow_clock_skew: bool = False
    ) -> tuple[bool, str | None]:
        if not allow_clock_skew:
            now_ms = int(time.time() * 1000)
            if abs(now_ms - client_timestamp_ms) > int(self.max_skew_seconds * 1000):
                return False, "STALE_TIMESTAMP"

        now_mono = time.monotonic()
        with self._lock:
            # Evict expired entries from the front
            cutoff = now_mono - self.ttl_seconds
            while self._seen:
                oldest_key, oldest_ts = next(iter(self._seen.items()))
                if oldest_ts < cutoff or len(self._seen) >= self.max_entries:
                    self._seen.popitem(last=False)
                else:
                    break

            if request_id in self._seen:
                return False, "DUPLICATE_REQUEST"

            self._seen[request_id] = now_mono
            return True, None


class SecurityManager:
    """Manages pairing PINs, hashed tokens, device permissions, rate limits, and connection history."""

    def __init__(
        self,
        data_dir: Path,
        token_ttl_days: int = 30,
        pin_ttl_seconds: int = 300,
    ) -> None:
        self._store = SecureJsonStore(data_dir / "security_state.json")
        self.token_ttl_days = token_ttl_days
        self.pin_ttl_seconds = pin_ttl_seconds
        self._lock = threading.Lock()

        self._active_pin: str | None = None
        self._pin_expires_at: float = 0.0
        self._pin_failed_attempts: int = 0
        self._max_pin_attempts: int = 5

        self.pair_rate_limiter = TokenBucket(rate_per_sec=10 / 60.0, capacity=10.0)
        self.ws_high_freq_limiter = TokenBucket(rate_per_sec=180.0, capacity=240.0)
        self.ws_general_limiter = TokenBucket(rate_per_sec=30.0, capacity=60.0)
        self.ws_sensitive_limiter = TokenBucket(rate_per_sec=5 / 60.0, capacity=5.0)
        self.replay_guard = ReplayGuard()

        self._devices: dict[str, StoredDevice] = {}
        self._history: list[ConnectionHistoryEntry] = []
        self._load_state()
        self.rotate_pin()

    def _load_state(self) -> None:
        raw = self._store.load({"devices": {}, "history": []})
        for tid, d in raw.get("devices", {}).items():
            try:
                self._devices[tid] = StoredDevice.model_validate(d)
            except Exception:
                continue
        for entry in raw.get("history", [])[-200:]:
            try:
                self._history.append(ConnectionHistoryEntry.model_validate(entry))
            except Exception:
                continue

    def _save_state(self) -> None:
        self._store.save(
            {
                "devices": {tid: dev.model_dump() for tid, dev in self._devices.items()},
                "history": [h.model_dump() for h in self._history[-200:]],
            }
        )

    def rotate_pin(self) -> tuple[str, int]:
        with self._lock:
            pin = f"{secrets.randbelow(1_000_000):06d}"
            self._active_pin = pin
            self._pin_expires_at = time.time() + self.pin_ttl_seconds
            self._pin_failed_attempts = 0
            return pin, self.pin_ttl_seconds

    def get_active_pin(self) -> tuple[str, int]:
        with self._lock:
            remaining = int(self._pin_expires_at - time.time())
            if not self._active_pin or remaining <= 0:
                pin = f"{secrets.randbelow(1_000_000):06d}"
                self._active_pin = pin
                self._pin_expires_at = time.time() + self.pin_ttl_seconds
                self._pin_failed_attempts = 0
                return pin, self.pin_ttl_seconds
            return self._active_pin, remaining

    def confirm_pairing(
        self,
        pin: str,
        device_name: str,
        device_type: str = "android",
        client_ip: str = "unknown",
    ) -> tuple[str, StoredDevice] | tuple[None, str]:
        if not self.pair_rate_limiter.allow(client_ip):
            return None, "RATE_LIMITED"

        clean_pin = pin.strip()
        with self._lock:
            if not self._active_pin or time.time() > self._pin_expires_at:
                return None, "PIN_EXPIRED"

            if self._pin_failed_attempts >= self._max_pin_attempts:
                self._active_pin = None
                return None, "PIN_LOCKED"

            if not hmac.compare_digest(clean_pin, self._active_pin):
                self._pin_failed_attempts += 1
                if self._pin_failed_attempts >= self._max_pin_attempts:
                    self._active_pin = None
                    return None, "PIN_LOCKED"
                return None, "INVALID_PIN"

            # One-time use: immediately consume and rotate PIN
            self._active_pin = None
            self._pin_expires_at = 0.0
            self._pin_failed_attempts = 0

            raw_token = secrets.token_urlsafe(48)
            token_id = f"tok_{secrets.token_hex(8)}"
            now = _utc_now()
            expires = now + timedelta(days=self.token_ttl_days)

            device = StoredDevice(
                token_id=token_id,
                token_hash=_hash_token(raw_token),
                device_name=device_name.strip()[:64] or "Android Device",
                device_type=device_type.strip()[:32] or "android",
                created_at=now.isoformat(),
                expires_at=expires.isoformat(),
                last_seen_at=now.isoformat(),
                last_ip=client_ip,
                revoked=False,
                permissions=DevicePermissions(),
            )
            self._devices[token_id] = device
            self._save_state()
            return raw_token, device

    def authenticate_token(self, raw_token: str | None, client_ip: str | None = None) -> StoredDevice | None:
        if not raw_token or len(raw_token) < 24:
            return None
        candidate_hash = _hash_token(raw_token)
        now = _utc_now()
        with self._lock:
            for device in self._devices.values():
                if hmac.compare_digest(device.token_hash, candidate_hash):
                    if device.revoked:
                        return None
                    try:
                        if datetime.fromisoformat(device.expires_at) <= now:
                            return None
                    except ValueError:
                        return None
                    ip_changed = bool(client_ip and client_ip != device.last_ip)
                    should_persist = ip_changed
                    if not should_persist:
                        if not device.last_seen_at:
                            should_persist = True
                        else:
                            try:
                                last_dt = datetime.fromisoformat(device.last_seen_at)
                                if (now - last_dt).total_seconds() >= 60.0:
                                    should_persist = True
                            except ValueError:
                                should_persist = True
                    if should_persist:
                        device.last_seen_at = now.isoformat()
                        if client_ip:
                            device.last_ip = client_ip
                        self._save_state()
                    return device.model_copy(deep=True)
        return None

    def list_devices(self) -> list[dict[str, Any]]:
        with self._lock:
            return [d.to_public_dict() for d in self._devices.values() if not d.revoked]

    def revoke_device(self, token_id: str) -> bool:
        with self._lock:
            dev = self._devices.get(token_id)
            if not dev:
                return False
            dev.revoked = True
            self._save_state()
            return True

    def revoke_all_devices(self) -> int:
        with self._lock:
            count = 0
            for dev in self._devices.values():
                if not dev.revoked:
                    dev.revoked = True
                    count += 1
            self._save_state()
            return count

    def update_permissions(self, token_id: str, permissions: DevicePermissions) -> dict[str, Any] | None:
        with self._lock:
            dev = self._devices.get(token_id)
            if not dev or dev.revoked:
                return None
            dev.permissions = permissions
            self._save_state()
            return dev.to_public_dict()

    def record_connection(
        self, session_id: str, token_id: str, device_name: str, client_ip: str, network_mode: str
    ) -> ConnectionHistoryEntry:
        entry = ConnectionHistoryEntry(
            session_id=session_id,
            token_id=token_id,
            device_name=device_name,
            client_ip=client_ip,
            network_mode=network_mode,
            connected_at=_utc_now().isoformat(),
        )
        with self._lock:
            self._history.append(entry)
            self._history = self._history[-200:]
            self._save_state()
        return entry

    def record_disconnection(self, session_id: str, reason: str = "closed") -> None:
        with self._lock:
            for entry in reversed(self._history):
                if entry.session_id == session_id and entry.disconnected_at is None:
                    entry.disconnected_at = _utc_now().isoformat()
                    entry.reason = reason
                    break
            self._save_state()

    def get_history(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            return [h.model_dump() for h in reversed(self._history[-limit:])]
