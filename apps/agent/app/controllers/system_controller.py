"""System telemetry, window switching, allowlisted app launcher, and confirmation-gated power controls."""
from __future__ import annotations

import ctypes
import logging
import os
import platform
import shutil
import socket
import subprocess
import sys
import time
import urllib.parse
import webbrowser
from typing import Any

import psutil

logger = logging.getLogger("controlx.system")

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"

# Strict server-side allowlist of approved applications (no arbitrary shell execution ever!)
APPROVED_APPS: dict[str, dict[str, Any]] = {
    "notepad": {
        "name": "Notepad / TextEdit",
        "category": "Productivity",
        "win_cmd": ["notepad.exe"],
        "mac_cmd": ["open", "-a", "TextEdit"],
        "linux_cmd": ["gedit"],
    },
    "calc": {
        "name": "Calculator",
        "category": "Utilities",
        "win_cmd": ["calc.exe"],
        "mac_cmd": ["open", "-a", "Calculator"],
        "linux_cmd": ["gnome-calculator"],
    },
    "explorer": {
        "name": "Files / Finder",
        "category": "System",
        "win_cmd": ["explorer.exe"],
        "mac_cmd": ["open", "-a", "Finder"],
        "linux_cmd": ["xdg-open", "."],
    },
    "chrome": {
        "name": "Google Chrome",
        "category": "Browser",
        "win_cmd": ["chrome.exe"],
        "win_paths": [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ],
        "mac_cmd": ["open", "-a", "Google Chrome"],
        "linux_cmd": ["google-chrome"],
    },
    "edge": {
        "name": "Edge / Safari",
        "category": "Browser",
        "win_cmd": ["msedge.exe"],
        "win_paths": [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ],
        "mac_cmd": ["open", "-a", "Safari"],
        "linux_cmd": ["microsoft-edge"],
    },
    "firefox": {
        "name": "Firefox",
        "category": "Browser",
        "win_cmd": ["firefox.exe"],
        "win_paths": [r"C:\Program Files\Mozilla Firefox\firefox.exe"],
        "mac_cmd": ["open", "-a", "Firefox"],
        "linux_cmd": ["firefox"],
    },
    "powerpoint": {
        "name": "PowerPoint / Keynote",
        "category": "Presentation",
        "win_cmd": ["powerpnt.exe"],
        "win_paths": [
            r"C:\Program Files\Microsoft Office\root\Office16\POWERPNT.EXE",
            r"C:\Program Files (x86)\Microsoft Office\root\Office16\POWERPNT.EXE",
        ],
        "mac_cmd": ["open", "-a", "Keynote"],
        "linux_cmd": ["libreoffice", "--impress"],
    },
    "vscode": {
        "name": "Visual Studio Code",
        "category": "Development",
        "win_cmd": ["code.cmd"],
        "win_paths": [
            r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe",
            r"C:\Program Files\Microsoft VS Code\Code.exe",
        ],
        "mac_cmd": ["open", "-a", "Visual Studio Code"],
        "linux_cmd": ["code"],
    },
    "spotify": {
        "name": "Spotify",
        "category": "Media",
        "win_cmd": ["spotify.exe"],
        "win_paths": [
            r"%APPDATA%\Spotify\Spotify.exe",
        ],
        "mac_cmd": ["open", "-a", "Spotify"],
        "linux_cmd": ["spotify"],
    },
    "vlc": {
        "name": "VLC Media Player",
        "category": "Media",
        "win_cmd": ["vlc.exe"],
        "win_paths": [r"C:\Program Files\VideoLAN\VLC\vlc.exe"],
        "mac_cmd": ["open", "-a", "VLC"],
        "linux_cmd": ["vlc"],
    },
    "taskmgr": {
        "name": "Task Manager / Activity Monitor",
        "category": "System",
        "win_cmd": ["taskmgr.exe"],
        "mac_cmd": ["open", "-a", "Activity Monitor"],
        "linux_cmd": ["gnome-system-monitor"],
    },
}


class SystemController:
    """Provides real system telemetry, window management, allowlisted app launch, and gated power ops."""

    def __init__(self) -> None:
        self.power_dry_run = os.environ.get("CONTROLX_POWER_DRY_RUN", "false").lower() == "true"
        # Prime psutil cpu_percent non-blocking measurement
        psutil.cpu_percent(interval=None)

    def get_system_info(self, network_mode: str = "local") -> dict[str, Any]:
        vm = psutil.virtual_memory()
        batt = psutil.sensors_battery()
        boot_time = psutil.boot_time()

        battery_percent: int | None = None
        battery_plugged: bool | None = None
        battery_secs_left: int | None = None
        if batt is not None:
            battery_percent = int(round(batt.percent))
            battery_plugged = bool(batt.power_plugged)
            if batt.secsleft not in (psutil.POWER_TIME_UNLIMITED, psutil.POWER_TIME_UNKNOWN, -1, -2):
                battery_secs_left = int(batt.secsleft)

        return {
            "hostname": socket.gethostname(),
            "os": platform.system(),
            "os_release": platform.release(),
            "cpu_percent": round(psutil.cpu_percent(interval=None), 1),
            "memory_percent": round(vm.percent, 1),
            "memory_used_gb": round(vm.used / (1024**3), 2),
            "memory_total_gb": round(vm.total / (1024**3), 2),
            "battery_percent": battery_percent,
            "battery_plugged": battery_plugged,
            "battery_secs_left": battery_secs_left,
            "uptime_seconds": int(max(0, time.time() - boot_time)),
            "network_mode": network_mode,
        }

    def list_approved_apps(self) -> list[dict[str, str]]:
        return [
            {"id": app_id, "name": meta["name"], "category": meta["category"]}
            for app_id, meta in APPROVED_APPS.items()
        ]

    def list_running_apps(self, limit: int = 20) -> list[dict[str, Any]]:
        procs: list[dict[str, Any]] = []
        for proc in psutil.process_iter(["pid", "name", "cpu_percent", "memory_info"]):
            try:
                info = proc.info
                mem_mb = round((info["memory_info"].rss if info["memory_info"] else 0) / (1024**2), 1)
                procs.append(
                    {
                        "pid": int(info["pid"]),
                        "name": str(info["name"] or "unknown"),
                        "cpu_percent": round(float(info["cpu_percent"] or 0.0), 1),
                        "memory_mb": mem_mb,
                    }
                )
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue
        procs.sort(key=lambda item: item["memory_mb"], reverse=True)
        return procs[:limit]

    def list_windows(self) -> list[dict[str, Any]]:
        if IS_MACOS:
            try:
                import Quartz  # type: ignore

                opts = Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements
                raw = Quartz.CGWindowListCopyWindowInfo(opts, Quartz.kCGNullWindowID) or []
                seen_pids: set[int] = set()
                mac_windows: list[dict[str, Any]] = []
                for idx, win in enumerate(raw):
                    layer = int(win.get("kCGWindowLayer", 0) or 0)
                    if layer != 0:
                        continue
                    owner = str(win.get("kCGWindowOwnerName") or "").strip()
                    title = str(win.get("kCGWindowName") or "").strip() or owner
                    pid = int(win.get("kCGWindowOwnerPID", 0) or 0)
                    if not owner or pid <= 0 or pid in seen_pids:
                        continue
                    seen_pids.add(pid)
                    mac_windows.append(
                        {
                            "handle": pid,
                            "title": title,
                            "process_name": owner,
                            "is_active": idx == 0,
                        }
                    )
                    if len(mac_windows) >= 24:
                        break
                return mac_windows
            except Exception:
                return []

        if not IS_WINDOWS:
            return []

        windows: list[dict[str, Any]] = []
        user32 = ctypes.windll.user32
        foreground = user32.GetForegroundWindow()

        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def enum_cb(hwnd: int, _lparam: int) -> bool:
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value.strip()
            if not title:
                return True
            pid = ctypes.c_ulong()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            proc_name = ""
            try:
                proc_name = psutil.Process(pid.value).name()
            except Exception:
                pass
            windows.append(
                {
                    "handle": int(hwnd),
                    "title": title,
                    "process_name": proc_name,
                    "is_active": int(hwnd) == int(foreground),
                }
            )
            return True

        user32.EnumWindows(WNDENUMPROC(enum_cb), 0)
        return windows[:30]

    def switch_window(self, handle: int) -> dict[str, Any]:
        if IS_MACOS:
            pid = int(handle)
            if pid <= 0:
                raise ValueError("Invalid macOS process handle.")
            try:
                script = f'tell application "System Events" to set frontmost of (first process whose unix id is {pid}) to true'
                subprocess.run(["osascript", "-e", script], check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3)
                return {"switched": True, "handle": pid}
            except Exception as exc:
                return {"switched": False, "reason": str(exc)}

        if not IS_WINDOWS:
            return {"switched": False, "reason": "Window switching is only supported on Windows 10/11 and macOS."}
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        hwnd = int(handle)
        if not user32.IsWindow(hwnd):
            raise ValueError("Invalid window handle.")
        SW_RESTORE = 9
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)
        fg_hwnd = user32.GetForegroundWindow()
        fg_thread = user32.GetWindowThreadProcessId(fg_hwnd, None) if fg_hwnd else 0
        cur_thread = kernel32.GetCurrentThreadId()
        attached = False
        try:
            if fg_thread and fg_thread != cur_thread:
                attached = bool(user32.AttachThreadInput(cur_thread, fg_thread, True))
            user32.BringWindowToTop(hwnd)
            ok = bool(user32.SetForegroundWindow(hwnd))
        finally:
            if attached:
                user32.AttachThreadInput(cur_thread, fg_thread, False)
        return {"switched": ok, "handle": hwnd}

    def launch_approved_app(self, app_id: str) -> dict[str, Any]:
        key = app_id.lower().strip()
        if key not in APPROVED_APPS:
            raise PermissionError(f"Application '{app_id}' is not in the approved allowlist.")

        meta = APPROVED_APPS[key]
        cmd: list[str] | None = None

        if IS_WINDOWS:
            for raw_candidate in meta.get("win_paths", []):
                candidate = os.path.expandvars(raw_candidate)
                if os.path.exists(candidate):
                    cmd = [candidate]
                    break
            if cmd is None:
                exe = shutil.which(meta["win_cmd"][0])
                if exe:
                    cmd = [exe] + meta["win_cmd"][1:]
                else:
                    cmd = meta["win_cmd"]
        elif IS_MACOS and "mac_cmd" in meta:
            cmd = list(meta["mac_cmd"])
        else:
            exe = shutil.which(meta["linux_cmd"][0])
            if not exe:
                return {
                    "app_id": key,
                    "name": meta["name"],
                    "launched": False,
                    "reason": f"Executable '{meta['linux_cmd'][0]}' not installed on this host.",
                }
            cmd = [exe] + meta["linux_cmd"][1:]

        try:
            subprocess.Popen(
                cmd,
                shell=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
            )
            return {"app_id": key, "name": meta["name"], "launched": True}
        except OSError as exc:
            return {"app_id": key, "name": meta["name"], "launched": False, "reason": str(exc)}

    def open_url(self, raw_url: str) -> dict[str, Any]:
        candidate = (raw_url or "").strip()
        if not candidate:
            raise ValueError("URL cannot be empty.")
        if not candidate.startswith(("http://", "https://")):
            if "://" in candidate:
                raise PermissionError("Only http:// and https:// URLs are allowed.")
            candidate = "https://" + candidate
        parsed = urllib.parse.urlparse(candidate)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or "." not in parsed.netloc:
            raise ValueError("Please provide a valid http:// or https:// web URL.")
        opened = bool(webbrowser.open(candidate, new=2))
        return {"opened": opened, "url": candidate}

    def power_action(self, action: str, confirmed: bool = False) -> dict[str, Any]:
        act = action.lower().strip()
        if act not in ("lock", "sleep", "restart", "shutdown"):
            raise ValueError(f"Unsupported power action: {action}")
        if not confirmed:
            raise PermissionError("Explicit user confirmation is required for power operations.")

        if self.power_dry_run or (not IS_WINDOWS and not IS_MACOS):
            logger.info("Power action '%s' acknowledged (dry_run=%s, platform=%s)", act, self.power_dry_run, sys.platform)
            return {
                "action": act,
                "executed": False,
                "dry_run": True,
                "message": f"Power action '{act}' validated (not executed on dry-run/unsupported host).",
            }

        if IS_MACOS:
            if act == "lock":
                subprocess.Popen(["pmset", "displaysleepnow"], shell=False)
            elif act == "sleep":
                subprocess.Popen(["pmset", "sleepnow"], shell=False)
            elif act == "restart":
                subprocess.Popen(["osascript", "-e", 'tell application "System Events" to restart'], shell=False)
            elif act == "shutdown":
                subprocess.Popen(["osascript", "-e", 'tell application "System Events" to shut down'], shell=False)
            return {"action": act, "executed": True}

        if act == "lock":
            ctypes.windll.user32.LockWorkStation()
        elif act == "sleep":
            ctypes.windll.powrprof.SetSuspendState(False, True, False)
        elif act == "restart":
            subprocess.Popen(["shutdown.exe", "/r", "/t", "2"], shell=False)
        elif act == "shutdown":
            subprocess.Popen(["shutdown.exe", "/s", "/t", "2"], shell=False)

        return {"action": act, "executed": True}
