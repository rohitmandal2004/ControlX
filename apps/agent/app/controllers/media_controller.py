"""Media playback, system audio volume, and display brightness controller."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import gc
import logging
import subprocess
import sys
from typing import Any, Callable, TypeVar

from app.controllers.input_controller import InputController

logger = logging.getLogger("controlx.media")

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"
T = TypeVar("T")


def _init_com_thread() -> None:
    if not IS_WINDOWS:
        return
    try:
        import comtypes

        comtypes.CoInitialize()
    except Exception:
        pass
    try:
        import pythoncom

        pythoncom.CoInitialize()
    except Exception:
        pass


class _WindowsComWorker:
    """Dedicated single-threaded STA worker so COM objects (pycaw/WMI) never cross threads."""

    def __init__(self) -> None:
        self._executor = ThreadPoolExecutor(
            max_workers=1,
            thread_name_prefix="controlx-com",
            initializer=_init_com_thread,
        )

    def run(self, fn: Callable[[], T]) -> T:
        def _wrapped() -> T:
            try:
                return fn()
            finally:
                # Release transient COM proxies on this STA thread before returning
                gc.collect(0)

        return self._executor.submit(_wrapped).result(timeout=5.0)


_COM_WORKER: _WindowsComWorker | None = _WindowsComWorker() if IS_WINDOWS else None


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

    def _run_com(self, fn: Callable[[], T]) -> T:
        if _COM_WORKER is not None:
            return _COM_WORKER.run(fn)
        return fn()

    def _mac_osascript(self, script: str) -> str:
        try:
            res = subprocess.run(
                ["osascript", "-e", script],
                capture_output=True,
                text=True,
                timeout=2.5,
                check=False,
            )
            return (res.stdout or "").strip()
        except Exception:
            return ""

    def _mac_read_volume(self) -> tuple[int | None, bool | None]:
        out = self._mac_osascript(
            'set s to get volume settings\nreturn (output volume of s as text) & "," & (output muted of s as text)'
        )
        if "," in out:
            parts = out.split(",", 1)
            try:
                return int(parts[0].strip()), parts[1].strip().lower() == "true"
            except Exception:
                pass
        return None, None

    def _probe_capabilities(self) -> None:
        if IS_MACOS:
            vol, muted = self._mac_read_volume()
            if vol is not None:
                self._volume_supported = True
                self._last_volume = vol
                self._last_muted = muted
            return
        if not IS_WINDOWS:
            return

        def _probe() -> tuple[bool, int | None, bool | None, bool, int | None]:
            vol_ok = False
            vol_val: int | None = None
            muted_val: bool | None = None
            bright_ok = False
            bright_val: int | None = None
            try:
                ep = self._get_win_volume_interface()
                vol_val = int(round(ep.GetMasterVolumeLevelScalar() * 100))
                muted_val = bool(ep.GetMute())
                vol_ok = True
                del ep
            except Exception as exc:
                logger.debug("pycaw volume probe failed: %s", exc)
            try:
                import screen_brightness_control as sbc

                levels = sbc.get_brightness()
                if levels:
                    bright_ok = True
                    bright_val = int(levels[0])
            except Exception as exc:
                logger.debug("Brightness probe failed: %s", exc)
            return vol_ok, vol_val, muted_val, bright_ok, bright_val

        try:
            vol_ok, vol_val, muted_val, bright_ok, bright_val = self._run_com(_probe)
            self._volume_supported = vol_ok
            self._last_volume = vol_val
            self._last_muted = muted_val
            self._brightness_supported = bright_ok
            self._last_brightness = bright_val
        except Exception as exc:
            logger.debug("COM capability probe failed: %s", exc)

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
        # pycaw >= 2025 exposes EndpointVolume directly on the AudioDevice wrapper
        if hasattr(devices, "EndpointVolume"):
            return devices.EndpointVolume
        interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
        return cast(interface, POINTER(IAudioEndpointVolume))

    def get_state(self) -> dict[str, Any]:
        vol = self._last_volume
        muted = self._last_muted
        brightness = self._last_brightness

        if IS_MACOS and self._volume_supported:
            v, m = self._mac_read_volume()
            if v is not None:
                vol, muted = v, m
                self._last_volume, self._last_muted = v, m

        if IS_WINDOWS and (self._volume_supported or self._brightness_supported):
            def _read() -> tuple[int | None, bool | None, int | None]:
                v, m, b = vol, muted, brightness
                if self._volume_supported:
                    try:
                        ep = self._get_win_volume_interface()
                        v = int(round(ep.GetMasterVolumeLevelScalar() * 100))
                        m = bool(ep.GetMute())
                        del ep
                    except Exception as exc:
                        logger.debug("Volume read failed: %s", exc)
                if self._brightness_supported:
                    try:
                        import screen_brightness_control as sbc

                        levels = sbc.get_brightness()
                        if levels:
                            b = int(levels[0])
                    except Exception as exc:
                        logger.debug("Brightness read failed: %s", exc)
                return v, m, b

            try:
                vol, muted, brightness = self._run_com(_read)
                self._last_volume = vol
                self._last_muted = muted
                self._last_brightness = brightness
            except Exception as exc:
                logger.debug("Media state COM read failed: %s", exc)

        return {
            "volume": vol,
            "muted": muted,
            "brightness": brightness,
            "capabilities": self.capabilities(),
        }

    async def get_now_playing(self) -> dict[str, Any] | None:
        """Query Windows SMTC or macOS Music/Spotify for currently playing media metadata."""
        if IS_MACOS:
            for app_name in ("Spotify", "Music"):
                script = (
                    f'if application "{app_name}" is running then\n'
                    f'  tell application "{app_name}"\n'
                    '    set st to player state as text\n'
                    '    if st is "playing" or st is "paused" then\n'
                    '      return st & "||" & (name of current track as text) & "||" & (artist of current track as text)\n'
                    '    end if\n'
                    '  end tell\n'
                    'end if'
                )
                out = self._mac_osascript(script)
                if "||" in out:
                    parts = out.split("||", 2)
                    if len(parts) == 3 and parts[1].strip():
                        return {
                            "title": parts[1].strip(),
                            "artist": parts[2].strip(),
                            "album": "",
                            "status": "playing" if parts[0].strip().lower() == "playing" else "paused",
                            "app": app_name,
                        }
            return None
        if not IS_WINDOWS:
            return None
        try:
            from winrt.windows.media.control import (
                GlobalSystemMediaTransportControlsSessionManager as MediaManager,
                GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
            )

            mgr = await MediaManager.request_async()
            session = mgr.get_current_session()
            if session is None:
                return None

            props = await session.try_get_media_properties_async()
            pb_info = session.get_playback_info()
            raw_status = pb_info.playback_status if pb_info else None
            if raw_status == PlaybackStatus.PLAYING:
                status_str = "playing"
            elif raw_status == PlaybackStatus.PAUSED:
                status_str = "paused"
            elif raw_status == PlaybackStatus.STOPPED:
                status_str = "stopped"
            else:
                status_str = "idle"

            app_id = str(session.source_app_user_model_id or "").strip()
            # Clean up Windows AUMID like "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"
            clean_app = app_id.split("!")[-1].replace(".exe", "") if app_id else ""
            if len(clean_app) > 28 or "_" in clean_app:
                clean_app = clean_app.split(".")[0].split("_")[0]

            title = str(props.title or "").strip() if props else ""
            artist = str(props.artist or "").strip() if props else ""
            album = str(props.album_title or "").strip() if props else ""

            if not title and not artist:
                return None

            return {
                "title": title or "Unknown Track",
                "artist": artist,
                "album": album,
                "status": status_str,
                "app": clean_app or "Windows Media",
            }
        except Exception as exc:
            logger.debug("SMTC now playing query unavailable: %s", exc)
            return None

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

        if IS_MACOS:
            if act == "mute":
                cur_v, cur_m = self._mac_read_volume()
                new_m = not bool(cur_m)
                self._mac_osascript(f"set volume output muted {'true' if new_m else 'false'}")
                self._last_muted = new_m
                return {"action": act, "muted": new_m}
            if act in ("volume_up", "volume_down"):
                cur_v, _ = self._mac_read_volume()
                base = cur_v if cur_v is not None else (self._last_volume or 50)
                nxt = max(0, min(100, base + (6 if act == "volume_up" else -6)))
                self._mac_osascript(f"set volume output volume {nxt}")
                self._last_volume = nxt
                return {"action": act, "volume": nxt}
            if act == "fullscreen":
                self.input_ctrl.press_shortcut(["ctrl", "win", "f"])
                return {"action": act}
            mac_cmd = {
                "play_pause": "playpause",
                "next": "next track",
                "previous": "previous track",
                "stop": "pause",
            }.get(act)
            if mac_cmd:
                for app_name in ("Spotify", "Music"):
                    res = self._mac_osascript(
                        f'if application "{app_name}" is running then tell application "{app_name}" to {mac_cmd} & return "ok"'
                    )
                    if res:
                        return {"action": act, "app": app_name}
                self.input_ctrl.press_key("space")
                return {"action": act}

        if act == "mute" and IS_WINDOWS and self._volume_supported:
            def _toggle_mute() -> bool:
                ep = self._get_win_volume_interface()
                new_mute = not bool(ep.GetMute())
                ep.SetMute(int(new_mute), None)
                del ep
                return new_mute

            try:
                new_mute = self._run_com(_toggle_mute)
                self._last_muted = new_mute
                return {"action": act, "muted": new_mute}
            except Exception as exc:
                logger.debug("WASAPI mute toggle fallback to key: %s", exc)

        self.input_ctrl.press_key(key_mapping[act])
        return {"action": act, "dispatched_key": key_mapping[act]}

    def set_volume(self, level: int) -> dict[str, Any]:
        clamped = max(0, min(100, int(level)))
        if IS_MACOS:
            self._mac_osascript(
                f"set volume output volume {clamped}" + (" without output muted" if clamped > 0 else "")
            )
            self._last_volume = clamped
            if clamped > 0:
                self._last_muted = False
            return {"volume": clamped, "applied": True}
        if IS_WINDOWS and self._volume_supported:
            def _apply_vol() -> None:
                ep = self._get_win_volume_interface()
                ep.SetMasterVolumeLevelScalar(clamped / 100.0, None)
                if clamped > 0 and bool(ep.GetMute()):
                    ep.SetMute(0, None)
                del ep

            try:
                self._run_com(_apply_vol)
                self._last_volume = clamped
                if clamped > 0:
                    self._last_muted = False
                return {"volume": clamped, "applied": True}
            except Exception as exc:
                logger.warning("Failed to set WASAPI volume: %s", exc)
        self._last_volume = clamped
        return {
            "volume": clamped,
            "applied": False,
            "note": "Exact master volume slider requires Windows WASAPI (pycaw). Use volume_up/volume_down keys on non-Windows hosts.",
        }

    def set_brightness(self, level: int) -> dict[str, Any]:
        clamped = max(0, min(100, int(level)))
        if IS_WINDOWS and self._brightness_supported:
            def _apply_bright() -> None:
                import screen_brightness_control as sbc

                sbc.set_brightness(clamped)

            try:
                self._run_com(_apply_bright)
                self._last_brightness = clamped
                return {"brightness": clamped, "applied": True}
            except Exception as exc:
                logger.warning("Failed to set display brightness: %s", exc)
        self._last_brightness = clamped
        return {
            "brightness": clamped,
            "applied": False,
            "note": "Display brightness control is unavailable on this display/platform.",
        }
