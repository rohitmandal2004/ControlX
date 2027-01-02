"""Windows (HKCU Run) and macOS (LaunchAgent) startup integration."""
from __future__ import annotations

import logging
import plistlib
import sys
from pathlib import Path

logger = logging.getLogger("controlx.startup")

RUN_KEY_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_VALUE_NAME = "ControlXAgent"
MAC_PLIST_PATH = Path.home() / "Library" / "LaunchAgents" / "com.clickit.agent.plist"


def is_windows() -> bool:
    return sys.platform == "win32"


def is_macos() -> bool:
    return sys.platform == "darwin"


def get_startup_command() -> str:
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}" --tray'
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    exe = str(pythonw if pythonw.exists() else sys.executable)
    return f'"{exe}" -m app.main --tray'


def is_startup_enabled() -> bool:
    if is_macos():
        return MAC_PLIST_PATH.is_file()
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
    if is_macos():
        try:
            if enabled:
                MAC_PLIST_PATH.parent.mkdir(parents=True, exist_ok=True)
                prog_args = (
                    [sys.executable, "--open-pair"]
                    if getattr(sys, "frozen", False)
                    else [sys.executable, "-m", "app.main"]
                )
                payload = {
                    "Label": "com.clickit.agent",
                    "ProgramArguments": prog_args,
                    "RunAtLoad": True,
                    "KeepAlive": False,
                }
                with MAC_PLIST_PATH.open("wb") as fh:
                    plistlib.dump(payload, fh)
                return True, "macOS Login Agent enabled."
            else:
                MAC_PLIST_PATH.unlink(missing_ok=True)
                return True, "macOS Login Agent disabled."
        except OSError as exc:
            return False, f"Failed to update macOS LaunchAgent: {exc}"

    if not is_windows():
        return False, "Automatic login startup is supported on Windows and macOS."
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
