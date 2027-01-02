"""Low-latency mouse and keyboard input controller using Win32 SendInput on Windows,
CoreGraphics Quartz on macOS, and a safe virtual driver on headless/dry-run platforms.
"""
from __future__ import annotations

import asyncio
import ctypes
import logging
import os
import sys
import time
from typing import Any

logger = logging.getLogger("controlx.input")

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"

_Quartz: Any = None
if IS_MACOS:
    try:
        import Quartz as _Quartz  # type: ignore[import-not-found]
    except Exception as exc:
        logger.warning("macOS Quartz unavailable (%s); falling back to virtual input.", exc)
        _Quartz = None

# macOS Hardware Virtual Keycodes (Carbon/HIToolbox Events.h)
MAC_VK_MAP: dict[str, int] = {
    "a": 0x00, "s": 0x01, "d": 0x02, "f": 0x03, "h": 0x04, "g": 0x05, "z": 0x06, "x": 0x07,
    "c": 0x08, "v": 0x09, "b": 0x0B, "q": 0x0C, "w": 0x0D, "e": 0x0E, "r": 0x0F, "y": 0x10,
    "t": 0x11, "1": 0x12, "2": 0x13, "3": 0x14, "4": 0x15, "6": 0x16, "5": 0x17, "=": 0x18,
    "9": 0x19, "7": 0x1A, "-": 0x1B, "8": 0x1C, "0": 0x1D, "o": 0x1F, "u": 0x20, "i": 0x22,
    "p": 0x23, "enter": 0x24, "return": 0x24, "l": 0x25, "j": 0x26, "k": 0x28, "n": 0x2D,
    "m": 0x2E, "tab": 0x30, "space": 0x31, "backspace": 0x33, "escape": 0x35, "esc": 0x35,
    "win": 0x37, "meta": 0x37, "super": 0x37, "cmd": 0x37, "command": 0x37,
    "shift": 0x38, "capslock": 0x39, "alt": 0x3A, "option": 0x3A, "ctrl": 0x3B, "control": 0x3B,
    "f5": 0x60, "f6": 0x61, "f7": 0x62, "f3": 0x63, "f8": 0x64, "f9": 0x65, "f11": 0x67,
    "f10": 0x6D, "f12": 0x6F, "home": 0x73, "pageup": 0x74, "delete": 0x75, "f4": 0x76,
    "end": 0x77, "f2": 0x78, "pagedown": 0x79, "f1": 0x7A,
    "left": 0x7B, "right": 0x7C, "down": 0x7D, "up": 0x7E,
}

# Windows Virtual-Key Codes
VK_MAP: dict[str, int] = {
    "backspace": 0x08,
    "tab": 0x09,
    "enter": 0x0D,
    "return": 0x0D,
    "shift": 0x10,
    "ctrl": 0x11,
    "control": 0x11,
    "alt": 0x12,
    "pause": 0x13,
    "capslock": 0x14,
    "escape": 0x1B,
    "esc": 0x1B,
    "space": 0x20,
    "pageup": 0x21,
    "pagedown": 0x22,
    "end": 0x23,
    "home": 0x24,
    "left": 0x25,
    "up": 0x26,
    "right": 0x27,
    "down": 0x28,
    "printscreen": 0x2C,
    "insert": 0x2D,
    "delete": 0x2E,
    "win": 0x5B,
    "meta": 0x5B,
    "super": 0x5B,
    "volume_mute": 0xAD,
    "volume_down": 0xAE,
    "volume_up": 0xAF,
    "media_next": 0xB0,
    "media_prev": 0xB1,
    "media_stop": 0xB2,
    "media_play_pause": 0xB3,
}

for _i in range(1, 13):
    VK_MAP[f"f{_i}"] = 0x6F + _i
for _ch in "abcdefghijklmnopqrstuvwxyz":
    VK_MAP[_ch] = ord(_ch.upper())
for _d in "0123456789":
    VK_MAP[_d] = ord(_d)

# Win32 SendInput structures (only instantiated on Windows)
if IS_WINDOWS:
    ULONG_PTR = ctypes.POINTER(ctypes.c_ulong)

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", ctypes.c_long),
            ("dy", ctypes.c_long),
            ("mouseData", ctypes.c_ulong),
            ("dwFlags", ctypes.c_ulong),
            ("time", ctypes.c_ulong),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", ctypes.c_ushort),
            ("wScan", ctypes.c_ushort),
            ("dwFlags", ctypes.c_ulong),
            ("time", ctypes.c_ulong),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", ctypes.c_ulong),
            ("wParamL", ctypes.c_ushort),
            ("wParamH", ctypes.c_ushort),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [
            ("mi", MOUSEINPUT),
            ("ki", KEYBDINPUT),
            ("hi", HARDWAREINPUT),
        ]

    class INPUT(ctypes.Structure):
        _anonymous_ = ("u",)
        _fields_ = [("type", ctypes.c_ulong), ("u", _INPUT_UNION)]

    INPUT_MOUSE = 0
    INPUT_KEYBOARD = 1

    MOUSEEVENTF_MOVE = 0x0001
    MOUSEEVENTF_LEFTDOWN = 0x0002
    MOUSEEVENTF_LEFTUP = 0x0004
    MOUSEEVENTF_RIGHTDOWN = 0x0008
    MOUSEEVENTF_RIGHTUP = 0x0010
    MOUSEEVENTF_MIDDLEDOWN = 0x0020
    MOUSEEVENTF_MIDDLEUP = 0x0040
    MOUSEEVENTF_WHEEL = 0x0800
    MOUSEEVENTF_HWHEEL = 0x01000

    KEYEVENTF_KEYUP = 0x0002
    KEYEVENTF_UNICODE = 0x0004


def _enable_windows_dpi_awareness() -> None:
    """Ensure Win32 SetCursorPos matches physical monitor coordinates reported by mss."""
    if not IS_WINDOWS:
        return
    try:
        # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


class InputController:
    """Executes mouse and keyboard input safely without any shell invocation."""

    def __init__(self) -> None:
        self._dry_run = os.environ.get("CONTROLX_INPUT_DRY_RUN", "false").lower() == "true"
        if not self._dry_run:
            _enable_windows_dpi_awareness()
        self._use_win32 = IS_WINDOWS and not self._dry_run
        self._use_macos = IS_MACOS and _Quartz is not None and not self._dry_run
        if self._use_win32:
            self.backend = "win32_sendinput"
        elif self._use_macos:
            self.backend = "macos_quartz"
        else:
            self.backend = "headless_virtual"
        self._dragging = False
        self._drag_button = "left"
        self._rem_x = 0.0
        self._rem_y = 0.0
        self._scroll_rem_x = 0.0
        self._scroll_rem_y = 0.0
        # Virtual state for headless testing / diagnostics
        self._virtual_x = 960.0
        self._virtual_y = 540.0
        self._event_log: list[dict[str, Any]] = []

    def _mac_cursor_pos(self) -> tuple[float, float]:
        ev = _Quartz.CGEventCreate(None)
        loc = _Quartz.CGEventGetLocation(ev)
        return float(loc.x), float(loc.y)

    def _mac_clamp_pos(self, x: float, y: float) -> tuple[float, float]:
        try:
            bounds = _Quartz.CGDisplayBounds(_Quartz.CGMainDisplayID())
            max_x = max(1.0, float(bounds.size.width) - 1.0)
            max_y = max(1.0, float(bounds.size.height) - 1.0)
            return max(0.0, min(max_x, x)), max(0.0, min(max_y, y))
        except Exception:
            return max(0.0, x), max(0.0, y)

    def _mac_post_mouse(self, ev_type: int, x: float, y: float, btn: int, click_count: int = 1) -> None:
        ev = _Quartz.CGEventCreateMouseEvent(None, ev_type, (x, y), btn)
        if click_count > 1:
            _Quartz.CGEventSetIntegerValueField(ev, _Quartz.kCGMouseEventClickState, click_count)
        _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev)

    def _mac_modifier_flags(self, mods: list[str]) -> int:
        flags = 0
        for m in mods:
            if m in ("win", "meta", "super", "cmd", "command"):
                flags |= _Quartz.kCGEventFlagMaskCommand
            elif m in ("ctrl", "control"):
                flags |= _Quartz.kCGEventFlagMaskControl
            elif m in ("alt", "option"):
                flags |= _Quartz.kCGEventFlagMaskAlternate
            elif m == "shift":
                flags |= _Quartz.kCGEventFlagMaskShift
        return flags

    def _record_virtual(self, event: str, **kwargs: Any) -> None:
        self._event_log.append({"event": event, "ts": time.time(), **kwargs})
        if len(self._event_log) > 200:
            self._event_log = self._event_log[-200:]

    def _send_win32_inputs(self, *inputs: Any) -> None:
        arr = (INPUT * len(inputs))(*inputs)
        ctypes.windll.user32.SendInput(len(inputs), ctypes.byref(arr), ctypes.sizeof(INPUT))

    def move_relative(self, dx: float, dy: float) -> dict[str, Any]:
        total_x = dx + self._rem_x
        total_y = dy + self._rem_y
        ix = int(round(total_x))
        iy = int(round(total_y))
        self._rem_x = total_x - ix
        self._rem_y = total_y - iy
        if self._use_win32:
            if ix != 0 or iy != 0:
                inp = INPUT(
                    type=INPUT_MOUSE,
                    mi=MOUSEINPUT(dx=ix, dy=iy, mouseData=0, dwFlags=MOUSEEVENTF_MOVE, time=0, dwExtraInfo=None),
                )
                self._send_win32_inputs(inp)
        elif self._use_macos:
            if ix != 0 or iy != 0:
                cx, cy = self._mac_cursor_pos()
                nx, ny = self._mac_clamp_pos(cx + ix, cy + iy)
                if self._dragging:
                    ev_type = (
                        _Quartz.kCGEventLeftMouseDragged
                        if self._drag_button == "left"
                        else _Quartz.kCGEventRightMouseDragged
                    )
                    btn = _Quartz.kCGMouseButtonLeft if self._drag_button == "left" else _Quartz.kCGMouseButtonRight
                else:
                    ev_type = _Quartz.kCGEventMouseMoved
                    btn = _Quartz.kCGMouseButtonLeft
                self._mac_post_mouse(ev_type, nx, ny, btn)
        else:
            self._virtual_x = max(0.0, self._virtual_x + dx)
            self._virtual_y = max(0.0, self._virtual_y + dy)
            self._record_virtual("mouse.move", dx=ix, dy=iy, x=self._virtual_x, y=self._virtual_y)
        return {"dx": ix, "dy": iy}

    def set_absolute_position(self, x: int, y: int) -> dict[str, Any]:
        if self._use_win32:
            ctypes.windll.user32.SetCursorPos(int(x), int(y))
        elif self._use_macos:
            nx, ny = self._mac_clamp_pos(float(x), float(y))
            self._mac_post_mouse(_Quartz.kCGEventMouseMoved, nx, ny, _Quartz.kCGMouseButtonLeft)
        else:
            self._virtual_x = float(x)
            self._virtual_y = float(y)
            self._record_virtual("mouse.position", x=x, y=y)
        return {"x": int(x), "y": int(y)}

    def click(self, button: str = "left", double: bool = False) -> dict[str, Any]:
        btn = button.lower()
        if btn not in ("left", "right", "middle"):
            raise ValueError(f"Unsupported mouse button: {button}")

        repeats = 2 if double else 1
        if self._use_win32:
            down_flag, up_flag = {
                "left": (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
                "right": (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
                "middle": (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
            }[btn]
            for idx in range(repeats):
                self._send_win32_inputs(
                    INPUT(type=INPUT_MOUSE, mi=MOUSEINPUT(0, 0, 0, down_flag, 0, None)),
                    INPUT(type=INPUT_MOUSE, mi=MOUSEINPUT(0, 0, 0, up_flag, 0, None)),
                )
                if idx == 0 and double:
                    time.sleep(0.04)
        elif self._use_macos:
            cx, cy = self._mac_cursor_pos()
            down_ev, up_ev, qbtn = {
                "left": (_Quartz.kCGEventLeftMouseDown, _Quartz.kCGEventLeftMouseUp, _Quartz.kCGMouseButtonLeft),
                "right": (_Quartz.kCGEventRightMouseDown, _Quartz.kCGEventRightMouseUp, _Quartz.kCGMouseButtonRight),
                "middle": (_Quartz.kCGEventOtherMouseDown, _Quartz.kCGEventOtherMouseUp, _Quartz.kCGMouseButtonCenter),
            }[btn]
            for idx in range(repeats):
                cstate = idx + 1
                self._mac_post_mouse(down_ev, cx, cy, qbtn, click_count=cstate)
                self._mac_post_mouse(up_ev, cx, cy, qbtn, click_count=cstate)
                if idx == 0 and double:
                    time.sleep(0.04)
        else:
            self._record_virtual("mouse.click", button=btn, double=double)
        return {"button": btn, "double": double}

    def scroll(self, dx: float = 0.0, dy: float = 0.0) -> dict[str, Any]:
        # Carry sub-pixel scroll remainder so slow precision scrolling never drops fractional deltas
        total_x = dx * 12.0 + self._scroll_rem_x
        total_y = dy * 12.0 + self._scroll_rem_y
        wx = int(round(total_x))
        wy = int(round(total_y))
        self._scroll_rem_x = total_x - wx
        self._scroll_rem_y = total_y - wy
        if abs(dx) < 0.01 and abs(self._scroll_rem_x) < 0.25:
            self._scroll_rem_x = 0.0
        if abs(dy) < 0.01 and abs(self._scroll_rem_y) < 0.25:
            self._scroll_rem_y = 0.0

        ix = int(round(dx))
        iy = int(round(dy))
        if self._use_win32:
            events: list[Any] = []
            if wy != 0:
                # Positive wy scrolls up in Win32 (WHEEL_DELTA = 120)
                wheel_delta = max(-1200, min(1200, wy))
                events.append(
                    INPUT(
                        type=INPUT_MOUSE,
                        mi=MOUSEINPUT(0, 0, wheel_delta & 0xFFFFFFFF, MOUSEEVENTF_WHEEL, 0, None),
                    )
                )
            if wx != 0:
                hwheel_delta = max(-1200, min(1200, wx))
                events.append(
                    INPUT(
                        type=INPUT_MOUSE,
                        mi=MOUSEINPUT(0, 0, hwheel_delta & 0xFFFFFFFF, MOUSEEVENTF_HWHEEL, 0, None),
                    )
                )
            if events:
                self._send_win32_inputs(*events)
        elif self._use_macos:
            mac_x = int(round(wx * 0.5))
            mac_y = int(round(wy * 0.5))
            if mac_x != 0 or mac_y != 0:
                ev = _Quartz.CGEventCreateScrollWheelEvent(
                    None,
                    _Quartz.kCGScrollEventUnitPixel,
                    2,
                    max(-300, min(300, mac_y)),
                    max(-300, min(300, mac_x)),
                )
                _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev)
        else:
            self._record_virtual("mouse.scroll", dx=ix, dy=iy)
        return {"dx": ix, "dy": iy}

    def zoom(self, delta: float) -> dict[str, Any]:
        step = int(round(delta))
        if step == 0:
            return {"delta": 0}
        if self._use_win32:
            wheel_delta = max(-600, min(600, step * 24))
            self._send_win32_inputs(
                INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(VK_MAP["ctrl"], 0, 0, 0, None)),
                INPUT(type=INPUT_MOUSE, mi=MOUSEINPUT(0, 0, wheel_delta & 0xFFFFFFFF, MOUSEEVENTF_WHEEL, 0, None)),
                INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(VK_MAP["ctrl"], 0, KEYEVENTF_KEYUP, 0, None)),
            )
        elif self._use_macos:
            # Cmd + (=) / Cmd + (-) works universally across Safari, Chrome, Preview, and macOS apps
            keycode = MAC_VK_MAP["="] if step > 0 else MAC_VK_MAP["-"]
            ev_down = _Quartz.CGEventCreateKeyboardEvent(None, keycode, True)
            _Quartz.CGEventSetFlags(ev_down, _Quartz.kCGEventFlagMaskCommand)
            ev_up = _Quartz.CGEventCreateKeyboardEvent(None, keycode, False)
            _Quartz.CGEventSetFlags(ev_up, _Quartz.kCGEventFlagMaskCommand)
            _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev_down)
            _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev_up)
        else:
            self._record_virtual("mouse.zoom", delta=step)
        return {"delta": step}

    def drag(self, state: str, dx: float = 0.0, dy: float = 0.0, button: str = "left") -> dict[str, Any]:
        btn = button.lower()
        if btn not in ("left", "right"):
            raise ValueError(f"Unsupported drag button: {button}")
        if state not in ("start", "move", "end"):
            raise ValueError(f"Invalid drag state: {state}")

        if self._use_win32:
            down_flag = MOUSEEVENTF_LEFTDOWN if btn == "left" else MOUSEEVENTF_RIGHTDOWN
            up_flag = MOUSEEVENTF_LEFTUP if btn == "left" else MOUSEEVENTF_RIGHTUP
            if state == "start":
                self._dragging = True
                self._drag_button = btn
                self._send_win32_inputs(INPUT(type=INPUT_MOUSE, mi=MOUSEINPUT(0, 0, 0, down_flag, 0, None)))
            elif state == "move":
                self.move_relative(dx, dy)
            elif state == "end":
                if dx or dy:
                    self.move_relative(dx, dy)
                self._send_win32_inputs(INPUT(type=INPUT_MOUSE, mi=MOUSEINPUT(0, 0, 0, up_flag, 0, None)))
                self._dragging = False
        elif self._use_macos:
            down_ev = _Quartz.kCGEventLeftMouseDown if btn == "left" else _Quartz.kCGEventRightMouseDown
            up_ev = _Quartz.kCGEventLeftMouseUp if btn == "left" else _Quartz.kCGEventRightMouseUp
            qbtn = _Quartz.kCGMouseButtonLeft if btn == "left" else _Quartz.kCGMouseButtonRight
            if state == "start":
                self._dragging = True
                self._drag_button = btn
                cx, cy = self._mac_cursor_pos()
                self._mac_post_mouse(down_ev, cx, cy, qbtn)
            elif state == "move":
                self.move_relative(dx, dy)
            elif state == "end":
                if dx or dy:
                    self.move_relative(dx, dy)
                cx, cy = self._mac_cursor_pos()
                self._mac_post_mouse(up_ev, cx, cy, qbtn)
                self._dragging = False
        else:
            if state == "start":
                self._dragging = True
                self._drag_button = btn
            elif state == "move":
                self._virtual_x = max(0.0, self._virtual_x + dx)
                self._virtual_y = max(0.0, self._virtual_y + dy)
            elif state == "end":
                self._dragging = False
            self._record_virtual("mouse.drag", state=state, dx=dx, dy=dy, button=btn)
        return {"state": state, "dragging": self._dragging}

    def type_text(self, text: str) -> dict[str, Any]:
        if len(text) > 1000:
            raise ValueError("Text payload exceeds maximum length of 1000 characters.")
        if self._use_win32:
            inputs: list[Any] = []
            for ch in text:
                if ch == "\n":
                    inputs.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(VK_MAP["enter"], 0, 0, 0, None)))
                    inputs.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(VK_MAP["enter"], 0, KEYEVENTF_KEYUP, 0, None)))
                elif ch == "\t":
                    inputs.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(VK_MAP["tab"], 0, 0, 0, None)))
                    inputs.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(VK_MAP["tab"], 0, KEYEVENTF_KEYUP, 0, None)))
                else:
                    code = ord(ch)
                    inputs.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(0, code, KEYEVENTF_UNICODE, 0, None)))
                    inputs.append(
                        INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(0, code, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, 0, None))
                    )
            if inputs:
                self._send_win32_inputs(*inputs)
        elif self._use_macos:
            for ch in text:
                if ch == "\n":
                    self.press_key("enter")
                elif ch == "\t":
                    self.press_key("tab")
                else:
                    ev_down = _Quartz.CGEventCreateKeyboardEvent(None, 0, True)
                    _Quartz.CGEventKeyboardSetUnicodeString(ev_down, len(ch), ch)
                    ev_up = _Quartz.CGEventCreateKeyboardEvent(None, 0, False)
                    _Quartz.CGEventKeyboardSetUnicodeString(ev_up, len(ch), ch)
                    _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev_down)
                    _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev_up)
        else:
            self._record_virtual("keyboard.text", text=text)
        return {"length": len(text)}

    def press_key(self, key: str, modifiers: list[str] | None = None) -> dict[str, Any]:
        norm_key = key.lower().strip()
        mods = [m.lower().strip() for m in (modifiers or [])]

        if len(norm_key) == 1 and norm_key not in VK_MAP and not mods:
            return self.type_text(key)

        vk = VK_MAP.get(norm_key)
        if vk is None:
            raise ValueError(f"Unsupported key: {key}")

        mod_vks: list[int] = []
        for m in mods:
            mvk = VK_MAP.get(m)
            if mvk is None:
                raise ValueError(f"Unsupported modifier: {m}")
            mod_vks.append(mvk)

        if self._use_win32:
            events: list[Any] = []
            for mvk in mod_vks:
                events.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(mvk, 0, 0, 0, None)))
            events.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(vk, 0, 0, 0, None)))
            events.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(vk, 0, KEYEVENTF_KEYUP, 0, None)))
            for mvk in reversed(mod_vks):
                events.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(mvk, 0, KEYEVENTF_KEYUP, 0, None)))
            self._send_win32_inputs(*events)
        elif self._use_macos:
            mac_code = MAC_VK_MAP.get(norm_key)
            if mac_code is not None:
                flags = self._mac_modifier_flags(mods)
                ev_down = _Quartz.CGEventCreateKeyboardEvent(None, mac_code, True)
                ev_up = _Quartz.CGEventCreateKeyboardEvent(None, mac_code, False)
                if flags:
                    _Quartz.CGEventSetFlags(ev_down, flags)
                    _Quartz.CGEventSetFlags(ev_up, flags)
                _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev_down)
                _Quartz.CGEventPost(_Quartz.kCGHIDEventTap, ev_up)
        else:
            self._record_virtual("keyboard.key", key=norm_key, modifiers=mods)
        return {"key": norm_key, "modifiers": mods}

    def press_shortcut(self, keys: list[str]) -> dict[str, Any]:
        if not keys or len(keys) > 5:
            raise ValueError("Shortcut must contain between 1 and 5 keys.")
        norm_keys = [k.lower().strip() for k in keys]
        vks: list[int] = []
        for k in norm_keys:
            vk = VK_MAP.get(k)
            if vk is None:
                raise ValueError(f"Unsupported shortcut key: {k}")
            vks.append(vk)

        if self._use_win32:
            events: list[Any] = []
            for vk in vks:
                events.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(vk, 0, 0, 0, None)))
            for vk in reversed(vks):
                events.append(INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(vk, 0, KEYEVENTF_KEYUP, 0, None)))
            self._send_win32_inputs(*events)
        elif self._use_macos:
            # Map common Windows desktop gestures cleanly to macOS equivalents
            if norm_keys == ["win", "tab"]:
                self.press_key("up", ["ctrl"])  # Mission Control on macOS
            elif norm_keys == ["win", "d"]:
                self.press_key("f11", [])  # Show Desktop on macOS
            elif norm_keys == ["ctrl", "win", "right"]:
                self.press_key("right", ["ctrl"])  # Next Space on macOS
            elif norm_keys == ["ctrl", "win", "left"]:
                self.press_key("left", ["ctrl"])  # Previous Space on macOS
            else:
                mod_names = {"ctrl", "control", "alt", "option", "shift", "win", "meta", "super", "cmd", "command"}
                mods = [k for k in norm_keys if k in mod_names]
                non_mods = [k for k in norm_keys if k not in mod_names]
                primary = non_mods[-1] if non_mods else norm_keys[-1]
                self.press_key(primary, mods)
        else:
            self._record_virtual("keyboard.shortcut", keys=norm_keys)
        return {"keys": norm_keys}

    async def execute_macro(self, steps: list[dict[str, Any]]) -> dict[str, Any]:
        if not steps or len(steps) > 20:
            raise ValueError("Macro must contain between 1 and 20 steps.")
        executed = 0
        for step in steps:
            if "text" in step and step["text"]:
                self.type_text(str(step["text"]))
                executed += 1
            elif "key" in step and step["key"]:
                self.press_key(str(step["key"]), step.get("modifiers"))
                executed += 1
            delay_ms = int(step.get("delay_ms", 0))
            if delay_ms > 0:
                await asyncio.sleep(min(delay_ms, 2000) / 1000.0)
        return {"executed_steps": executed}
