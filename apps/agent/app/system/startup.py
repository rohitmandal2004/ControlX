"""Windows startup registry integration (HKCU Run) with safe non-Windows no-op."""
from __future__ import annotations

import logging
import sys
from pathlib import Path

logger = logging.getLogger("controlx.startup")

RUN_KEY_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_VALUE_NAME = "ControlXAgent"


def is_windows() -> bool:
    return sys.platform == "win32"


def get_startup_command() -> str:
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}" --tray'
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    exe = str(pythonw if pythonw.exists() else sys.executable)
    return f'"{exe}" -m app.main --tray'


def is_startup_enabled() -> bool:
    if not is_windows():
        return False
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH, 0, winreg.KEY_READ) as key:
            winreg.QueryValueEx(key, APP_VALUE_NAME)
            return True
    except OSError:
        return False


def set_startup_enabled(enabled: bool) -> tuple[bool, str]:
    if not is_windows():
        return False, "Automatic Windows startup is only supported on Windows 10/11."
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH, 0, winreg.KEY_SET_VALUE) as key:
            if enabled:
                winreg.SetValueEx(key, APP_VALUE_NAME, 0, winreg.REG_SZ, get_startup_command())
                logger.info("Enabled Windows startup registry entry.")
                return True, "Startup enabled."
            else:
                try:
                    winreg.DeleteValue(key, APP_VALUE_NAME)
                except FileNotFoundError:
                    pass
                logger.info("Disabled Windows startup registry entry.")
                return True, "Startup disabled."
    except OSError as exc:
        return False, f"Failed to update Windows startup entry: {exc}"
