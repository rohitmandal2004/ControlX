"""Media playback, system audio volume, and display brightness controller."""
from __future__ import annotations

import logging
import sys
from typing import Any

from app.controllers.input_controller import InputController

logger = logging.getLogger("controlx.media")

IS_WINDOWS = sys.platform == "win32"


class MediaController:
    """Controls media playback, master volume, mute, brightness, and fullscreen."""

    def __init__(self, input_ctrl: InputController) -> None:
        self.input_ctrl = input_ctrl
        self._volume_supported = False
        self._brightness_supported = False
        self._last_volume: int | None = None
        self._last_muted: bool | None = None
        self._last_brightness: int | None = None
        self._probe_capabilities()

    def _probe_capabilities(self) -> None:
        if IS_WINDOWS:
            try:
                import pycaw.pycaw  # noqa: F401
                self._volume_supported = True
            except Exception:
                self._volume_supported = False
            try:
                import screen_brightness_control as sbc
                levels = sbc.get_brightness()
                if levels:
                    self._brightness_supported = True
                    self._last_brightness = int(levels[0])
            except Exception:
                self._brightness_supported = False

    def capabilities(self) -> dict[str, bool]:
        return {
            "media_keys": True,
            "volume_exact": self._volume_supported,
            "brightness": self._brightness_supported,
        }

    def _get_win_volume_interface(self) -> Any:
        from ctypes import POINTER, cast
        from comtypes import CLSCTX_ALL
        from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume

        devices = AudioUtilities.GetSpeakers()
        interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
        return cast(interface, POINTER(IAudioEndpointVolume))

    def get_state(self) -> dict[str, Any]:
        vol = self._last_volume
        muted = self._last_muted
        brightness = self._last_brightness

        if IS_WINDOWS and self._volume_supported:
            try:
                ep = self._get_win_volume_interface()
                vol = int(round(ep.GetMasterVolumeLevelScalar() * 100))
                muted = bool(ep.GetMute())
                self._last_volume = vol
                self._last_muted = muted
            except Exception as exc:
                logger.debug("Volume read failed: %s", exc)

        if IS_WINDOWS and self._brightness_supported:
            try:
                import screen_brightness_control as sbc
                levels = sbc.get_brightness()
                if levels:
                    brightness = int(levels[0])
                    self._last_brightness = brightness
            except Exception as exc:
                logger.debug("Brightness read failed: %s", exc)

        return {
            "volume": vol,
            "muted": muted,
            "brightness": brightness,
            "capabilities": self.capabilities(),
        }

    def perform_action(self, action: str) -> dict[str, Any]:
        act = action.lower().strip()
        key_mapping = {
            "play_pause": "media_play_pause",
            "next": "media_next",
            "previous": "media_prev",
            "stop": "media_stop",
            "mute": "volume_mute",
            "volume_up": "volume_up",
            "volume_down": "volume_down",
            "fullscreen": "f11",
        }
        if act not in key_mapping:
            raise ValueError(f"Unsupported media action: {action}")

        if act == "mute" and IS_WINDOWS and self._volume_supported:
            try:
                ep = self._get_win_volume_interface()
                new_mute = not bool(ep.GetMute())
                ep.SetMute(int(new_mute), None)
                self._last_muted = new_mute
                return {"action": act, "muted": new_mute}
            except Exception:
                pass

        self.input_ctrl.press_key(key_mapping[act])
        return {"action": act, "dispatched_key": key_mapping[act]}

    def set_volume(self, level: int) -> dict[str, Any]:
        clamped = max(0, min(100, int(level)))
        if IS_WINDOWS and self._volume_supported:
            ep = self._get_win_volume_interface()
            ep.SetMasterVolumeLevelScalar(clamped / 100.0, None)
            self._last_volume = clamped
            return {"volume": clamped, "applied": True}
        self._last_volume = clamped
        return {
            "volume": clamped,
            "applied": False,
            "note": "Exact master volume slider requires Windows WASAPI (pycaw). Use volume_up/volume_down keys on non-Windows hosts.",
        }

    def set_brightness(self, level: int) -> dict[str, Any]:
        clamped = max(0, min(100, int(level)))
        if IS_WINDOWS and self._brightness_supported:
            import screen_brightness_control as sbc
            sbc.set_brightness(clamped)
            self._last_brightness = clamped
            return {"brightness": clamped, "applied": True}
        self._last_brightness = clamped
        return {
            "brightness": clamped,
            "applied": False,
            "note": "Display brightness control is unavailable on this display/platform.",
        }
