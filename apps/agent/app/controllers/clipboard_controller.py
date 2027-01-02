"""Native Windows & macOS Unicode clipboard controller (zero external dependencies)."""
from __future__ import annotations

import ctypes
import logging
import os
import subprocess
import sys
import time
from typing import Any

from app.controllers.input_controller import InputController

logger = logging.getLogger("controlx.clipboard")

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"
CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002
MAX_CLIPBOARD_CHARS = 50_000

if IS_WINDOWS:
    _user32 = ctypes.windll.user32
    _kernel32 = ctypes.windll.kernel32

    _user32.OpenClipboard.argtypes = [ctypes.c_void_p]
    _user32.OpenClipboard.restype = ctypes.c_bool
    _user32.CloseClipboard.argtypes = []
    _user32.CloseClipboard.restype = ctypes.c_bool
    _user32.EmptyClipboard.argtypes = []
    _user32.EmptyClipboard.restype = ctypes.c_bool
    _user32.IsClipboardFormatAvailable.argtypes = [ctypes.c_uint]
    _user32.IsClipboardFormatAvailable.restype = ctypes.c_bool
    _user32.GetClipboardData.argtypes = [ctypes.c_uint]
    _user32.GetClipboardData.restype = ctypes.c_void_p
    _user32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
    _user32.SetClipboardData.restype = ctypes.c_void_p

    _kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
    _kernel32.GlobalAlloc.restype = ctypes.c_void_p
    _kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    _kernel32.GlobalLock.restype = ctypes.c_void_p
    _kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    _kernel32.GlobalUnlock.restype = ctypes.c_bool
    _kernel32.GlobalFree.argtypes = [ctypes.c_void_p]
    _kernel32.GlobalFree.restype = ctypes.c_void_p


class ClipboardController:
    """Reads and writes text on the Windows clipboard with safe non-Windows/dry-run fallback."""

    def __init__(self, input_ctrl: InputController) -> None:
        self.input_ctrl = input_ctrl
        self._dry_run = os.environ.get("CONTROLX_INPUT_DRY_RUN", "false").lower() == "true"
        self._use_win32 = IS_WINDOWS and not self._dry_run
        self._use_macos = IS_MACOS and not self._dry_run
        self._virtual_text = ""

    def _open_clipboard_retry(self) -> bool:
        for _ in range(5):
            if _user32.OpenClipboard(None):
                return True
            time.sleep(0.015)
        return False

    def get_text(self) -> dict[str, Any]:
        if self._use_macos:
            try:
                res = subprocess.run(["pbpaste"], capture_output=True, text=True, timeout=2.0, check=False)
                text = (res.stdout or "")[:MAX_CLIPBOARD_CHARS]
                return {"text": text, "length": len(text)}
            except Exception as exc:
                logger.debug("macOS pbpaste failed: %s", exc)
                return {"text": "", "length": 0}
        if not self._use_win32:
            return {"text": self._virtual_text, "length": len(self._virtual_text)}

        if not self._open_clipboard_retry():
            return {"text": "", "length": 0, "error": "Clipboard busy"}

        try:
            if not _user32.IsClipboardFormatAvailable(CF_UNICODETEXT):
                return {"text": "", "length": 0}
            handle = _user32.GetClipboardData(CF_UNICODETEXT)
            if not handle:
                return {"text": "", "length": 0}
            ptr = _kernel32.GlobalLock(handle)
            if not ptr:
                return {"text": "", "length": 0}
            try:
                text = ctypes.wstring_at(ptr)
            finally:
                _kernel32.GlobalUnlock(handle)
            if len(text) > MAX_CLIPBOARD_CHARS:
                text = text[:MAX_CLIPBOARD_CHARS]
            return {"text": text, "length": len(text)}
        except Exception as exc:
            logger.debug("Clipboard read failed: %s", exc)
            return {"text": "", "length": 0}
        finally:
            _user32.CloseClipboard()

    def set_text(self, text: str, paste: bool = False) -> dict[str, Any]:
        if len(text) > MAX_CLIPBOARD_CHARS:
            raise ValueError(f"Clipboard text exceeds maximum of {MAX_CLIPBOARD_CHARS} characters.")

        if self._use_macos:
            subprocess.run(["pbcopy"], input=text, text=True, timeout=2.0, check=False)
            if paste:
                time.sleep(0.03)
                self.input_ctrl.press_shortcut(["win", "v"])
            return {"length": len(text), "pasted": bool(paste)}

        if not self._use_win32:
            self._virtual_text = text
            if paste:
                self.input_ctrl.press_shortcut(["ctrl", "v"])
            return {"length": len(text), "pasted": bool(paste)}

        if not self._open_clipboard_retry():
            raise RuntimeError("Windows clipboard is currently locked by another app.")

        encoded = (text + "\x00").encode("utf-16-le")
        hglobal = _kernel32.GlobalAlloc(GMEM_MOVEABLE, len(encoded))
        if not hglobal:
            _user32.CloseClipboard()
            raise RuntimeError("Failed to allocate clipboard memory.")

        ptr = _kernel32.GlobalLock(hglobal)
        if not ptr:
            _kernel32.GlobalFree(hglobal)
            _user32.CloseClipboard()
            raise RuntimeError("Failed to lock clipboard memory.")

        try:
            ctypes.memmove(ptr, encoded, len(encoded))
        finally:
            _kernel32.GlobalUnlock(hglobal)

        try:
            _user32.EmptyClipboard()
            if not _user32.SetClipboardData(CF_UNICODETEXT, hglobal):
                _kernel32.GlobalFree(hglobal)
                raise RuntimeError("Failed to write clipboard data.")
        finally:
            _user32.CloseClipboard()

        if paste:
            time.sleep(0.03)
            self.input_ctrl.press_shortcut(["ctrl", "v"])

        return {"length": len(text), "pasted": bool(paste)}
