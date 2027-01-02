"""WebRTC screen streaming using aiortc and mss with multi-monitor selection and adaptive quality."""
from __future__ import annotations

import asyncio
import ctypes
import fractions
import logging
import sys
import threading
import time
from typing import Any, Awaitable, Callable

import numpy as np
from PIL import Image, ImageDraw

logger = logging.getLogger("controlx.streaming")


class _WinPoint(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


def _get_os_cursor_pos() -> tuple[float, float] | None:
    """Return current OS mouse cursor coordinates (x, y) on Windows or macOS."""
    try:
        if sys.platform == "win32":
            pt = _WinPoint()
            if ctypes.windll.user32.GetCursorPos(ctypes.byref(pt)):
                return float(pt.x), float(pt.y)
        elif sys.platform == "darwin":
            import Quartz  # type: ignore

            ev = Quartz.CGEventCreate(None)
            loc = Quartz.CGEventGetLocation(ev)
            return float(loc.x), float(loc.y)
    except Exception:
        pass
    return None


def _draw_cursor_overlay(
    img: Image.Image,
    mon: dict[str, Any],
    target_w: int,
    target_h: int,
) -> None:
    """Draw a crisp outlined OS pointer arrow onto the captured display frame."""
    pos = _get_os_cursor_pos()
    if pos is None:
        return
    cx, cy = pos
    left = float(mon.get("left", 0))
    top = float(mon.get("top", 0))
    width = float(mon.get("width", target_w) or target_w)
    height = float(mon.get("height", target_h) or target_h)
    if cx < left or cy < top or cx > left + width or cy > top + height:
        return
    px = (cx - left) * (target_w / max(1.0, width))
    py = (cy - top) * (target_h / max(1.0, height))
    s = max(0.85, min(1.5, target_h / 720.0))
    pts = [
        (px, py),
        (px, py + 18 * s),
        (px + 4.5 * s, py + 13.8 * s),
        (px + 8.5 * s, py + 21 * s),
        (px + 11.2 * s, py + 19.6 * s),
        (px + 7.2 * s, py + 12.6 * s),
        (px + 13.2 * s, py + 12.6 * s),
    ]
    draw = ImageDraw.Draw(img)
    draw.polygon(pts, fill=(255, 255, 255), outline=(14, 16, 20))

try:
    from aiortc import RTCPeerConnection, RTCSessionDescription, VideoStreamTrack
    from aiortc.sdp import candidate_from_sdp
    from av import VideoFrame

    WEBRTC_AVAILABLE = True
except Exception as exc:  # pragma: no cover
    logger.warning("WebRTC (aiortc/av) unavailable: %s", exc)
    WEBRTC_AVAILABLE = False
    VideoStreamTrack = object  # type: ignore[misc,assignment]

RESOLUTION_PRESETS: dict[str, tuple[int, int]] = {
    "480p": (854, 480),
    "720p": (1280, 720),
    "1080p": (1920, 1080),
}


def _fit_even_dimensions(src_w: int, src_h: int, max_w: int, max_h: int) -> tuple[int, int]:
    """Scale (src_w, src_h) inside (max_w, max_h) preserving aspect ratio with even dimensions."""
    if src_w <= 0 or src_h <= 0:
        return max_w - (max_w % 2), max_h - (max_h % 2)
    scale = min(1.0, max_w / src_w, max_h / src_h)
    w = max(2, int(round(src_w * scale)) & ~1)
    h = max(2, int(round(src_h * scale)) & ~1)
    return w, h


def list_monitors() -> list[dict[str, Any]]:
    """Return physical display monitors via mss, or a virtual monitor entry when headless."""
    try:
        import mss

        with getattr(mss, "MSS", mss.mss)() as sct:
            monitors: list[dict[str, Any]] = []
            # sct.monitors[0] is the combined bounding box; 1..N are individual displays
            for idx, mon in enumerate(sct.monitors[1:], start=1):
                monitors.append(
                    {
                        "id": idx,
                        "name": f"Display {idx}" + (" (Primary)" if idx == 1 else ""),
                        "left": int(mon["left"]),
                        "top": int(mon["top"]),
                        "width": int(mon["width"]),
                        "height": int(mon["height"]),
                        "is_primary": idx == 1,
                    }
                )
            if monitors:
                return monitors
    except Exception as exc:
        logger.debug("mss monitor enumeration fallback (headless environment): %s", exc)

    return [
        {
            "id": 1,
            "name": "Headless Virtual Display",
            "left": 0,
            "top": 0,
            "width": 1280,
            "height": 720,
            "is_primary": True,
        }
    ]


class ScreenCaptureTrack(VideoStreamTrack):  # type: ignore[misc]
    """Captures a selected monitor via thread-local mss and yields AV VideoFrames for aiortc."""

    kind = "video"

    def __init__(
        self,
        monitor_id: int = 1,
        resolution: str = "720p",
        fps: int = 30,
        quality: str = "medium",
    ) -> None:
        super().__init__()
        self.monitor_id = max(1, int(monitor_id))
        self.resolution = resolution if resolution in RESOLUTION_PRESETS else "720p"
        self.fps = max(5, min(60, int(fps)))
        self.quality = quality if quality in ("low", "medium", "high") else "medium"
        self._start_time = time.time()
        self._frame_count = 0
        self._thread_local = threading.local()
        self._headless = False
        try:
            import mss

            with getattr(mss, "MSS", mss.mss)() as probe:
                if len(probe.monitors) <= 1:
                    self._headless = True
        except Exception:
            self._headless = True

    def update_settings(
        self,
        monitor_id: int | None = None,
        resolution: str | None = None,
        fps: int | None = None,
        quality: str | None = None,
    ) -> dict[str, Any]:
        if monitor_id is not None:
            self.monitor_id = max(1, int(monitor_id))
        if resolution in RESOLUTION_PRESETS:
            self.resolution = resolution
        if fps is not None:
            self.fps = max(5, min(60, int(fps)))
        if quality in ("low", "medium", "high"):
            self.quality = quality
        return {
            "monitor_id": self.monitor_id,
            "resolution": self.resolution,
            "fps": self.fps,
            "quality": self.quality,
        }

    def _get_thread_sct(self) -> Any:
        sct = getattr(self._thread_local, "sct", None)
        if sct is None:
            import mss

            sct = getattr(mss, "MSS", mss.mss)()
            self._thread_local.sct = sct
        return sct

    def _capture_rgb_array(self) -> np.ndarray:
        max_w, max_h = RESOLUTION_PRESETS.get(self.resolution, (1280, 720))
        if self.quality == "low":
            max_w = min(max_w, 854)
            max_h = min(max_h, 480)

        if not self._headless:
            try:
                sct = self._get_thread_sct()
                monitors = sct.monitors
                mon_idx = self.monitor_id if self.monitor_id < len(monitors) else 1
                mon = monitors[mon_idx]
                raw = sct.grab(mon)
                img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
                target_w, target_h = _fit_even_dimensions(img.width, img.height, max_w, max_h)
                if img.size != (target_w, target_h):
                    img = img.resize((target_w, target_h), Image.Resampling.BILINEAR)
                _draw_cursor_overlay(img, mon, target_w, target_h)
                return np.asarray(img)
            except Exception as exc:
                logger.warning("Screen capture failed, falling back to headless frame: %s", exc)
                self._headless = True

        # Headless diagnostic frame (clearly marked when no physical display is available)
        target_w, target_h = max_w - (max_w % 2), max_h - (max_h % 2)
        img = Image.new("RGB", (target_w, target_h), color=(14, 18, 16))
        draw = ImageDraw.Draw(img)
        draw.rectangle([24, 24, target_w - 24, target_h - 24], outline=(16, 185, 129), width=2)
        ts = time.strftime("%H:%M:%S")
        draw.text((48, 48), f"ControlX Headless Screen Stream | Display {self.monitor_id}", fill=(230, 240, 235))
        draw.text((48, 84), f"Resolution: {target_w}x{target_h} @ {self.fps}fps | Quality: {self.quality} | {ts}", fill=(16, 185, 129))
        return np.asarray(img)

    async def recv(self) -> Any:
        pts, time_base = await self.next_timestamp()
        arr = await asyncio.to_thread(self._capture_rgb_array)
        frame = VideoFrame.from_ndarray(arr, format="rgb24")
        frame.pts = pts
        frame.time_base = time_base
        self._frame_count += 1
        return frame

    async def next_timestamp(self) -> tuple[int, fractions.Fraction]:
        if self._frame_count == 0:
            self._start_time = time.time()
        target_time = self._start_time + (self._frame_count / self.fps)
        wait = target_time - time.time()
        if wait > 0:
            await asyncio.sleep(wait)
        pts = int((time.time() - self._start_time) * 90000)
        return pts, fractions.Fraction(1, 90000)

    def stop(self) -> None:
        sct = getattr(self._thread_local, "sct", None)
        if sct is not None:
            try:
                sct.close()
            except Exception:
                pass
            self._thread_local.sct = None
        super().stop()


class ScreenStreamManager:
    """Manages per-session WebRTC peer connections for remote screen streaming."""

    def __init__(self) -> None:
        self._peers: dict[str, RTCPeerConnection] = {}
        self._tracks: dict[str, ScreenCaptureTrack] = {}

    @property
    def available(self) -> bool:
        return WEBRTC_AVAILABLE

    def get_monitors(self) -> list[dict[str, Any]]:
        return list_monitors()

    async def handle_offer(
        self,
        session_id: str,
        sdp: str,
        sdp_type: str,
        monitor_id: int = 1,
        resolution: str = "720p",
        fps: int = 30,
        quality: str = "medium",
        on_ice_candidate: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
    ) -> dict[str, Any]:
        if not WEBRTC_AVAILABLE:
            raise RuntimeError("WebRTC streaming dependencies (aiortc/av) are not available on this host.")

        await self.stop_session(session_id)

        pc = RTCPeerConnection()
        track = ScreenCaptureTrack(
            monitor_id=monitor_id,
            resolution=resolution,
            fps=fps,
            quality=quality,
        )
        self._peers[session_id] = pc
        self._tracks[session_id] = track
        pc.addTrack(track)

        @pc.on("connectionstatechange")
        async def on_state_change() -> None:
            if pc.connectionState in ("failed", "closed", "disconnected"):
                await self.stop_session(session_id)

        await pc.setRemoteDescription(RTCSessionDescription(sdp=sdp, type=sdp_type))
        answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)

        return {
            "sdp": pc.localDescription.sdp,
            "type": pc.localDescription.type,
            "monitor_id": track.monitor_id,
            "resolution": track.resolution,
            "fps": track.fps,
            "quality": track.quality,
        }

    async def add_ice_candidate(self, session_id: str, candidate_data: dict[str, Any] | None) -> dict[str, Any]:
        pc = self._peers.get(session_id)
        if not pc:
            return {"accepted": False, "reason": "No active WebRTC peer for session."}
        if not candidate_data or not candidate_data.get("candidate"):
            return {"accepted": True}
        try:
            cand = candidate_from_sdp(candidate_data["candidate"].split(":", 1)[-1])
            cand.sdpMid = candidate_data.get("sdpMid")
            cand.sdpMLineIndex = candidate_data.get("sdpMLineIndex")
            await pc.addIceCandidate(cand)
            return {"accepted": True}
        except Exception as exc:
            logger.debug("ICE candidate parse skipped: %s", exc)
            return {"accepted": False, "reason": str(exc)}

    def update_quality(
        self,
        session_id: str,
        monitor_id: int | None = None,
        resolution: str | None = None,
        fps: int | None = None,
        quality: str | None = None,
    ) -> dict[str, Any]:
        track = self._tracks.get(session_id)
        if not track:
            raise ValueError("No active screen stream for this session.")
        return track.update_settings(
            monitor_id=monitor_id,
            resolution=resolution,
            fps=fps,
            quality=quality,
        )

    async def stop_session(self, session_id: str) -> dict[str, Any]:
        track = self._tracks.pop(session_id, None)
        if track is not None:
            try:
                track.stop()
            except Exception:
                pass
        pc = self._peers.pop(session_id, None)
        if pc is not None:
            try:
                await pc.close()
            except Exception:
                pass
        return {"stopped": True}

    async def stop_all(self) -> None:
        for sid in list(self._peers.keys()):
            await self.stop_session(sid)
