"""Authenticated WebSocket session manager and command dispatcher."""
from __future__ import annotations

import asyncio
import logging
import secrets
import socket
from dataclasses import dataclass
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.controllers.clipboard_controller import ClipboardController
from app.controllers.input_controller import InputController
from app.controllers.media_controller import MediaController
from app.controllers.presentation_controller import PresentationController
from app.controllers.system_controller import SystemController
from app.security.manager import SecurityManager, StoredDevice
from app.streaming.webrtc import ScreenStreamManager
from app.system.network import classify_ip
from app.websocket.protocol import (
    PROTOCOL_VERSION,
    CommandEnvelope,
    make_ack,
    make_error,
    make_event,
    make_pong,
)

logger = logging.getLogger("controlx.ws")

HIGH_FREQ_COMMANDS = {"mouse.move", "mouse.scroll", "mouse.zoom", "mouse.drag", "presentation.laser", "screen.input"}
SENSITIVE_COMMANDS = {"system.power", "system.launch"}

PERMISSION_BY_PREFIX = {
    "mouse": "mouse",
    "keyboard": "keyboard",
    "clipboard": "keyboard",
    "media": "media",
    "system": "system",
    "presentation": "presentation",
    "screen": "screen",
}


@dataclass
class ActiveSession:
    session_id: str
    token_id: str
    device_name: str
    client_ip: str
    network_mode: str
    websocket: WebSocket
    clipboard_watch: bool = False


class WebSocketManager:
    """Handles WebSocket lifecycle, authentication, rate limiting, replay guard, and command routing."""

    def __init__(
        self,
        security: SecurityManager,
        input_ctrl: InputController,
        clipboard_ctrl: ClipboardController,
        media_ctrl: MediaController,
        system_ctrl: SystemController,
        presentation_ctrl: PresentationController,
        stream_mgr: ScreenStreamManager,
    ) -> None:
        self.security = security
        self.input_ctrl = input_ctrl
        self.clipboard_ctrl = clipboard_ctrl
        self.media_ctrl = media_ctrl
        self.system_ctrl = system_ctrl
        self.presentation_ctrl = presentation_ctrl
        self.stream_mgr = stream_mgr
        self.sessions: dict[str, ActiveSession] = {}
        self._clip_task: asyncio.Task[None] | None = None
        self._last_pushed_clip: str | None = None

    def _ensure_clipboard_watcher(self) -> None:
        any_watching = any(s.clipboard_watch for s in self.sessions.values())
        if any_watching and (self._clip_task is None or self._clip_task.done()):
            self._last_pushed_clip = self.clipboard_ctrl.get_text().get("text", "")
            self._clip_task = asyncio.create_task(self._clipboard_watch_loop())
        elif not any_watching and self._clip_task and not self._clip_task.done():
            self._clip_task.cancel()
            self._clip_task = None

    async def _clipboard_watch_loop(self) -> None:
        try:
            while any(s.clipboard_watch for s in self.sessions.values()):
                await asyncio.sleep(1.2)
                current = self.clipboard_ctrl.get_text().get("text", "")
                if current and current != self._last_pushed_clip:
                    self._last_pushed_clip = current
                    payload = make_event("clipboard.changed", {"text": current, "length": len(current)})
                    for sess in list(self.sessions.values()):
                        if sess.clipboard_watch:
                            try:
                                await sess.websocket.send_json(payload)
                            except Exception:
                                pass
        except asyncio.CancelledError:
            pass

    def active_session_count(self) -> int:
        return len(self.sessions)

    async def disconnect_token(self, token_id: str, reason: str = "device_revoked") -> int:
        closed = 0
        for sid, sess in list(self.sessions.items()):
            if sess.token_id == token_id:
                await self._close_session(sid, code=4003, reason=reason)
                closed += 1
        return closed

    async def emergency_disconnect_all(
        self, revoke_all: bool = False, lock_workstation: bool = False
    ) -> dict[str, Any]:
        disconnected = 0
        for sid in list(self.sessions.keys()):
            await self._close_session(sid, code=4009, reason="emergency_disconnect")
            disconnected += 1

        revoked = 0
        if revoke_all:
            revoked = self.security.revoke_all_devices()

        locked = False
        if lock_workstation:
            res = self.system_ctrl.power_action("lock", confirmed=True)
            locked = bool(res.get("executed", False))

        return {
            "disconnected_sessions": disconnected,
            "revoked_devices": revoked,
            "workstation_locked": locked,
        }

    async def _close_session(self, session_id: str, code: int = 1000, reason: str = "closed") -> None:
        sess = self.sessions.pop(session_id, None)
        await self.stream_mgr.stop_session(session_id)
        if sess:
            try:
                await sess.websocket.send_json(make_event("session.terminated", {"reason": reason}))
            except Exception:
                pass
            try:
                await sess.websocket.close(code=code, reason=reason)
            except Exception:
                pass
            self.security.record_disconnection(session_id, reason=reason)

    async def handle_connection(self, websocket: WebSocket, token: str | None) -> None:
        client_ip = websocket.client.host if websocket.client else "unknown"
        device = self.security.authenticate_token(token, client_ip=client_ip)
        if device is None:
            await websocket.close(code=4001, reason="Unauthorized")
            logger.warning("Rejected unauthenticated WebSocket connection from %s", client_ip)
            return

        await websocket.accept()
        session_id = f"sess_{secrets.token_hex(8)}"
        network_mode = classify_ip(client_ip)
        session = ActiveSession(
            session_id=session_id,
            token_id=device.token_id,
            device_name=device.device_name,
            client_ip=client_ip,
            network_mode=network_mode,
            websocket=websocket,
        )
        self.sessions[session_id] = session
        self.security.record_connection(
            session_id=session_id,
            token_id=device.token_id,
            device_name=device.device_name,
            client_ip=client_ip,
            network_mode=network_mode,
        )
        logger.info("Session %s connected: %s (%s, %s)", session_id, device.device_name, client_ip, network_mode)

        await websocket.send_json(
            make_event(
                "session.ready",
                {
                    "session_id": session_id,
                    "token_id": device.token_id,
                    "laptop_name": socket.gethostname(),
                    "network_mode": network_mode,
                    "permissions": device.permissions.model_dump(),
                    "webrtc_available": self.stream_mgr.available,
                },
            )
        )

        close_reason = "client_disconnected"
        try:
            while True:
                raw_data = await websocket.receive_json()
                response = await self._process_message(session, device, raw_data)
                if response is not None:
                    await websocket.send_json(response)
        except WebSocketDisconnect:
            close_reason = "client_disconnected"
        except Exception as exc:
            logger.debug("WebSocket error on %s: %s", session_id, exc)
            close_reason = f"error:{type(exc).__name__}"
        finally:
            if session_id in self.sessions:
                self.sessions.pop(session_id, None)
                self._ensure_clipboard_watcher()
                await self.stream_mgr.stop_session(session_id)
                self.security.record_disconnection(session_id, reason=close_reason)
                logger.info("Session %s closed (%s)", session_id, close_reason)

    async def _process_message(
        self, session: ActiveSession, device: StoredDevice, raw_data: Any
    ) -> dict[str, Any] | None:
        try:
            cmd = CommandEnvelope.model_validate(raw_data)
        except ValidationError as exc:
            req_id = raw_data.get("request_id") if isinstance(raw_data, dict) else None
            return make_error(req_id, "INVALID_ENVELOPE", f"Invalid protocol message: {exc.errors()[0]['msg']}")

        if cmd.version != PROTOCOL_VERSION:
            return make_error(cmd.request_id, "UNSUPPORTED_VERSION", f"Expected protocol {PROTOCOL_VERSION}")

        if cmd.auth.token_id != session.token_id or cmd.auth.session_id != session.session_id:
            return make_error(cmd.request_id, "AUTH_MISMATCH", "Command auth context does not match active session.")

        # Replay & duplicate check (allow clock skew for heartbeat pings so skewed phones don't loop)
        ok, replay_err = self.security.replay_guard.check_and_record(
            cmd.request_id,
            cmd.timestamp,
            allow_clock_skew=(cmd.type == "ping"),
        )
        if not ok:
            return make_error(cmd.request_id, replay_err or "REPLAY_REJECTED", "Duplicate or stale command rejected.")

        # Rate limiting
        if cmd.type in HIGH_FREQ_COMMANDS:
            if not self.security.ws_high_freq_limiter.allow(session.session_id):
                return make_error(cmd.request_id, "RATE_LIMITED", "High-frequency input rate limit exceeded.", retryable=True)
        elif cmd.type in SENSITIVE_COMMANDS:
            if not self.security.ws_sensitive_limiter.allow(session.session_id):
                return make_error(cmd.request_id, "RATE_LIMITED", "Sensitive command rate limit exceeded.", retryable=True)
        else:
            if not self.security.ws_general_limiter.allow(session.session_id):
                return make_error(cmd.request_id, "RATE_LIMITED", "Command rate limit exceeded.", retryable=True)

        # Refresh permissions from latest store
        live_devices = {d["token_id"]: d for d in self.security.list_devices()}
        live_dev = live_devices.get(session.token_id)
        if live_dev is None:
            await self._close_session(session.session_id, code=4003, reason="device_revoked")
            return None
        perms: dict[str, bool] = live_dev["permissions"]

        # Permission enforcement
        if cmd.type == "system.power" and not perms.get("power", False):
            return make_error(cmd.request_id, "PERMISSION_DENIED", "Power control permission is disabled for this device.")
        elif cmd.type == "screen.input" and (not perms.get("screen", False) or not perms.get("mouse", False)):
            return make_error(cmd.request_id, "PERMISSION_DENIED", "Screen & mouse permissions are required.")
        else:
            prefix = cmd.type.split(".", 1)[0]
            required_perm = PERMISSION_BY_PREFIX.get(prefix)
            if required_perm and not perms.get(required_perm, False):
                return make_error(cmd.request_id, "PERMISSION_DENIED", f"Permission '{required_perm}' is disabled.")

        try:
            return await self._dispatch(session, cmd)
        except PermissionError as exc:
            return make_error(cmd.request_id, "PERMISSION_DENIED", str(exc))
        except ValueError as exc:
            return make_error(cmd.request_id, "INVALID_PAYLOAD", str(exc))
        except Exception as exc:
            logger.exception("Command %s failed", cmd.type)
            return make_error(cmd.request_id, "EXECUTION_ERROR", str(exc))

    async def _dispatch(self, session: ActiveSession, cmd: CommandEnvelope) -> dict[str, Any] | None:
        p = cmd.payload
        t = cmd.type
        no_ack = bool(p.get("no_ack", False))

        if t == "ping":
            return make_pong(cmd.request_id, int(p.get("client_time", cmd.timestamp)))

        # Mouse
        if t == "mouse.move":
            res = self.input_ctrl.move_relative(float(p.get("dx", 0)), float(p.get("dy", 0)))
            return None if no_ack else make_ack(cmd.request_id, res)
        if t == "mouse.click":
            res = self.input_ctrl.click(str(p.get("button", "left")), bool(p.get("double", False)))
            return make_ack(cmd.request_id, res)
        if t == "mouse.scroll":
            res = self.input_ctrl.scroll(float(p.get("dx", 0)), float(p.get("dy", 0)))
            return None if no_ack else make_ack(cmd.request_id, res)
        if t == "mouse.zoom":
            res = self.input_ctrl.zoom(float(p.get("delta", 0)))
            return None if no_ack else make_ack(cmd.request_id, res)
        if t == "mouse.drag":
            state = str(p.get("state", "move"))
            res = self.input_ctrl.drag(
                state,
                float(p.get("dx", 0)),
                float(p.get("dy", 0)),
                str(p.get("button", "left")),
            )
            return None if (no_ack and state == "move") else make_ack(cmd.request_id, res)
        if t == "mouse.position":
            res = self.input_ctrl.set_absolute_position(int(p.get("x", 0)), int(p.get("y", 0)))
            return make_ack(cmd.request_id, res)

        # Keyboard
        if t == "keyboard.text":
            res = self.input_ctrl.type_text(str(p.get("text", "")))
            return make_ack(cmd.request_id, res)
        if t == "keyboard.key":
            mods = p.get("modifiers") if isinstance(p.get("modifiers"), list) else []
            res = self.input_ctrl.press_key(str(p.get("key", "")), [str(m) for m in mods])
            return make_ack(cmd.request_id, res)
        if t == "keyboard.shortcut":
            keys = p.get("keys") if isinstance(p.get("keys"), list) else []
            res = self.input_ctrl.press_shortcut([str(k) for k in keys])
            return make_ack(cmd.request_id, res)
        if t == "keyboard.macro":
            steps = p.get("steps") if isinstance(p.get("steps"), list) else []
            res = await self.input_ctrl.execute_macro(steps)
            return make_ack(cmd.request_id, res)

        # Clipboard
        if t == "clipboard.get":
            return make_ack(cmd.request_id, self.clipboard_ctrl.get_text())
        if t == "clipboard.set":
            txt = str(p.get("text", ""))
            self._last_pushed_clip = txt
            res = self.clipboard_ctrl.set_text(txt, paste=bool(p.get("paste", False)))
            return make_ack(cmd.request_id, res)
        if t == "clipboard.watch":
            enabled = bool(p.get("enabled", False))
            session.clipboard_watch = enabled
            self._ensure_clipboard_watcher()
            return make_ack(cmd.request_id, {"watching": enabled})

        # Media
        if t == "media.action":
            res = self.media_ctrl.perform_action(str(p.get("action", "")))
            return make_ack(cmd.request_id, res)
        if t == "media.volume":
            res = self.media_ctrl.set_volume(int(p.get("level", 50)))
            return make_ack(cmd.request_id, res)
        if t == "media.brightness":
            res = self.media_ctrl.set_brightness(int(p.get("level", 50)))
            return make_ack(cmd.request_id, res)
        if t == "media.state":
            state = self.media_ctrl.get_state()
            state["now_playing"] = await self.media_ctrl.get_now_playing()
            return make_ack(cmd.request_id, state)

        # System
        if t == "system.info":
            return make_ack(cmd.request_id, self.system_ctrl.get_system_info(network_mode=session.network_mode))
        if t == "system.apps":
            return make_ack(
                cmd.request_id,
                {
                    "running": self.system_ctrl.list_running_apps(),
                    "approved": self.system_ctrl.list_approved_apps(),
                },
            )
        if t == "system.windows":
            return make_ack(cmd.request_id, {"windows": self.system_ctrl.list_windows()})
        if t == "system.window.switch":
            return make_ack(cmd.request_id, self.system_ctrl.switch_window(int(p.get("handle", 0))))
        if t == "system.launch":
            return make_ack(cmd.request_id, self.system_ctrl.launch_approved_app(str(p.get("app_id", ""))))
        if t == "system.open_url":
            return make_ack(cmd.request_id, self.system_ctrl.open_url(str(p.get("url", ""))))
        if t == "system.power":
            res = self.system_ctrl.power_action(str(p.get("action", "")), confirmed=bool(p.get("confirmed", False)))
            return make_ack(cmd.request_id, res)

        # Presentation
        if t == "presentation.action":
            return make_ack(cmd.request_id, self.presentation_ctrl.perform_action(str(p.get("action", ""))))
        if t == "presentation.laser":
            monitors = self.stream_mgr.get_monitors()
            primary = monitors[0] if monitors else {"left": 0, "top": 0, "width": 1920, "height": 1080}
            res = self.presentation_ctrl.update_laser(
                float(p.get("x", 0.5)),
                float(p.get("y", 0.5)),
                bool(p.get("active", False)),
                screen_width=int(primary["width"]),
                screen_height=int(primary["height"]),
                screen_left=int(primary.get("left", 0)),
                screen_top=int(primary.get("top", 0)),
            )
            return make_ack(cmd.request_id, res)

        # Remote Screen (WebRTC)
        if t == "screen.monitors":
            return make_ack(cmd.request_id, {"monitors": self.stream_mgr.get_monitors(), "available": self.stream_mgr.available})
        if t == "screen.offer":
            res = await self.stream_mgr.handle_offer(
                session_id=session.session_id,
                sdp=str(p.get("sdp", "")),
                sdp_type=str(p.get("type", "offer")),
                monitor_id=int(p.get("monitor_id", 1)),
                resolution=str(p.get("resolution", "720p")),
                fps=int(p.get("fps", 30)),
                quality=str(p.get("quality", "medium")),
            )
            return make_ack(cmd.request_id, res)
        if t == "screen.ice":
            res = await self.stream_mgr.add_ice_candidate(session.session_id, p.get("candidate"))
            return make_ack(cmd.request_id, res)
        if t == "screen.quality":
            res = self.stream_mgr.update_quality(
                session_id=session.session_id,
                monitor_id=int(p["monitor_id"]) if "monitor_id" in p and p["monitor_id"] is not None else None,
                resolution=str(p["resolution"]) if "resolution" in p and p["resolution"] is not None else None,
                fps=int(p["fps"]) if "fps" in p and p["fps"] is not None else None,
                quality=str(p["quality"]) if "quality" in p and p["quality"] is not None else None,
            )
            return make_ack(cmd.request_id, res)
        if t == "screen.stop":
            return make_ack(cmd.request_id, await self.stream_mgr.stop_session(session.session_id))
        if t == "screen.input":
            monitors = self.stream_mgr.get_monitors()
            mon_id = int(p.get("monitor_id", 1))
            mon = next((m for m in monitors if m["id"] == mon_id), monitors[0])
            nx = max(0.0, min(1.0, float(p.get("x", 0.5))))
            ny = max(0.0, min(1.0, float(p.get("y", 0.5))))
            abs_x = int(round(mon["left"] + nx * max(1, mon["width"] - 1)))
            abs_y = int(round(mon["top"] + ny * max(1, mon["height"] - 1)))
            self.input_ctrl.set_absolute_position(abs_x, abs_y)
            action = str(p.get("action", "move"))
            if action == "click":
                self.input_ctrl.click("left", double=False)
            elif action == "right_click":
                self.input_ctrl.click("right", double=False)
            elif action == "double_click":
                self.input_ctrl.click("left", double=True)
            return make_ack(cmd.request_id, {"x": abs_x, "y": abs_y, "action": action})

        # Session emergency disconnect
        if t == "session.emergency_disconnect":
            res = await self.emergency_disconnect_all(
                revoke_all=bool(p.get("revoke_all", False)),
                lock_workstation=bool(p.get("lock_workstation", False)),
            )
            return make_ack(cmd.request_id, res)

        return make_error(cmd.request_id, "UNKNOWN_COMMAND", f"Unknown command type: {t}")
