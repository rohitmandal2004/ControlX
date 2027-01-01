"""Versioned JSON command protocol schemas and response builders."""
from __future__ import annotations

import time
from typing import Any

from pydantic import BaseModel, Field

PROTOCOL_VERSION = "1.0.0"


class AuthContext(BaseModel):
    token_id: str
    session_id: str


class CommandEnvelope(BaseModel):
    version: str = Field(default=PROTOCOL_VERSION)
    request_id: str = Field(min_length=8, max_length=128)
    type: str = Field(min_length=2, max_length=64)
    payload: dict[str, Any] = Field(default_factory=dict)
    timestamp: int
    auth: AuthContext


def now_ms() -> int:
    return int(time.time() * 1000)


def make_ack(request_id: str, data: Any = None) -> dict[str, Any]:
    return {
        "kind": "ack",
        "version": PROTOCOL_VERSION,
        "request_id": request_id,
        "status": "ok",
        "data": data,
        "server_time": now_ms(),
    }


def make_error(request_id: str | None, code: str, message: str, retryable: bool = False) -> dict[str, Any]:
    return {
        "kind": "error",
        "version": PROTOCOL_VERSION,
        "request_id": request_id,
        "code": code,
        "message": message,
        "retryable": retryable,
        "server_time": now_ms(),
    }


def make_pong(request_id: str, client_time: int) -> dict[str, Any]:
    return {
        "kind": "pong",
        "version": PROTOCOL_VERSION,
        "request_id": request_id,
        "client_time": client_time,
        "server_time": now_ms(),
    }


def make_event(event: str, data: Any) -> dict[str, Any]:
    return {
        "kind": "event",
        "version": PROTOCOL_VERSION,
        "event": event,
        "data": data,
        "server_time": now_ms(),
    }
