"""Opt-in encrypted remote tunnel manager (Cloudflare Quick Tunnel) for mobile data (4G/5G) access."""
from __future__ import annotations

import logging
import os
import platform
import re
import shutil
import stat
import subprocess
import sys
import threading
import urllib.request
from pathlib import Path
from typing import Any

logger = logging.getLogger("controlx.tunnel")

_TRYCLOUDFLARE_RE = re.compile(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com")


def _normalize_url(raw: str | None) -> str | None:
    if not raw:
        return None
    val = raw.strip().rstrip("/")
    if not val:
        return None
    if not val.startswith(("http://", "https://")):
        val = f"https://{val}"
    return val


def _cloudflared_download_url() -> tuple[str, str]:
    """Return (download_url, local_filename) for the current OS and architecture."""
    machine = platform.machine().lower()
    is_arm = machine in ("arm64", "aarch64")
    if sys.platform == "win32":
        if is_arm:
            return (
                "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe",
                "cloudflared.exe",
            )
        return (
            "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe",
            "cloudflared.exe",
        )
    if sys.platform == "darwin":
        asset = "cloudflared-darwin-arm64.tgz" if is_arm else "cloudflared-darwin-amd64.tgz"
        return (
            f"https://github.com/cloudflare/cloudflared/releases/latest/download/{asset}",
            "cloudflared",
        )
    asset = "cloudflared-linux-arm64" if is_arm else "cloudflared-linux-amd64"
    return (
        f"https://github.com/cloudflare/cloudflared/releases/latest/download/{asset}",
        "cloudflared",
    )


class RemoteTunnelManager:
    """Manages an optional Cloudflare Quick Tunnel so phones on 4G/5G can reach this laptop securely."""

    def __init__(
        self,
        data_dir: Path,
        local_port: int,
        use_tls: bool = False,
        static_public_url: str | None = None,
    ) -> None:
        self.data_dir = Path(data_dir)
        self.local_port = local_port
        self.use_tls = use_tls
        self.static_public_url = _normalize_url(static_public_url)

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._proc: subprocess.Popen[str] | None = None
        self._thread: threading.Thread | None = None

        if self.static_public_url:
            self._status = "running"
            self._public_url: str | None = self.static_public_url
            self._provider = "custom"
        else:
            self._status = "stopped"
            self._public_url = None
            self._provider = "cloudflare"
        self._error: str | None = None

    def _bin_path(self) -> Path:
        filename = "cloudflared.exe" if os.name == "nt" else "cloudflared"
        return self.data_dir / "bin" / filename

    def find_cloudflared(self) -> Path | None:
        found = shutil.which("cloudflared")
        if found:
            return Path(found)
        local_bin = self._bin_path()
        if local_bin.is_file():
            return local_bin
        return None

    def download_cloudflared(self) -> Path:
        url, _filename = _cloudflared_download_url()
        target = self._bin_path()
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = target.with_suffix(target.suffix + ".tmp")

        logger.info("Downloading cloudflared from %s", url)
        req = urllib.request.Request(url, headers={"User-Agent": "Click-It-Agent"})
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                if url.endswith(".tgz"):
                    import io
                    import tarfile

                    raw = resp.read()
                    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tf:
                        member = next(
                            (m for m in tf.getmembers() if m.isfile() and Path(m.name).name == "cloudflared"),
                            None,
                        )
                        if member is None:
                            raise RuntimeError("cloudflared binary not found in downloaded archive.")
                        extracted = tf.extractfile(member)
                        if extracted is None:
                            raise RuntimeError("Failed to extract cloudflared from archive.")
                        with tmp_path.open("wb") as out:
                            shutil.copyfileobj(extracted, out)
                else:
                    with tmp_path.open("wb") as out:
                        shutil.copyfileobj(resp, out)

            if os.name != "nt":
                mode = tmp_path.stat().st_mode
                tmp_path.chmod(mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
            os.replace(tmp_path, target)
            logger.info("cloudflared installed to %s", target)
            return target
        except Exception:
            try:
                tmp_path.unlink(missing_ok=True)
            except OSError:
                pass
            raise

    def get_public_url(self) -> str | None:
        with self._lock:
            return self.static_public_url or self._public_url

    def status_dict(self) -> dict[str, Any]:
        with self._lock:
            if self.static_public_url:
                return {
                    "status": "running",
                    "public_url": self.static_public_url,
                    "error": None,
                    "provider": "custom",
                    "binary_installed": self.find_cloudflared() is not None,
                }
            return {
                "status": self._status,
                "public_url": self._public_url,
                "error": self._error,
                "provider": self._provider,
                "binary_installed": self.find_cloudflared() is not None,
            }

    def start_async(self) -> dict[str, Any]:
        with self._lock:
            if self.static_public_url:
                return {
                    "status": "running",
                    "public_url": self.static_public_url,
                    "error": None,
                    "provider": "custom",
                    "binary_installed": self.find_cloudflared() is not None,
                }
            if self._status in ("downloading", "starting", "running"):
                return {
                    "status": self._status,
                    "public_url": self._public_url,
                    "error": self._error,
                    "provider": self._provider,
                    "binary_installed": self.find_cloudflared() is not None,
                }
            self._stop_event.clear()
            self._error = None
            self._public_url = None
            self._status = "starting"
            thread = threading.Thread(target=self._run_worker, daemon=True, name="controlx-tunnel")
            self._thread = thread
            thread.start()
            return {
                "status": self._status,
                "public_url": self._public_url,
                "error": self._error,
                "provider": self._provider,
                "binary_installed": self.find_cloudflared() is not None,
            }

    def _run_worker(self) -> None:
        proc: subprocess.Popen[str] | None = None
        try:
            binary = self.find_cloudflared()
            if binary is None:
                with self._lock:
                    if self._stop_event.is_set():
                        self._status = "stopped"
                        return
                    self._status = "downloading"
                binary = self.download_cloudflared()

            if self._stop_event.is_set():
                with self._lock:
                    self._status = "stopped"
                return

            with self._lock:
                self._status = "starting"

            scheme = "https" if self.use_tls else "http"
            cmd = [
                str(binary),
                "tunnel",
                "--no-autoupdate",
                "--url",
                f"{scheme}://127.0.0.1:{self.local_port}",
            ]
            if self.use_tls:
                cmd.append("--no-tls-verify")

            popen_kwargs: dict[str, Any] = {
                "stdout": subprocess.PIPE,
                "stderr": subprocess.STDOUT,
                "text": True,
                "encoding": "utf-8",
                "errors": "replace",
                "shell": False,
                "bufsize": 1,
            }
            if os.name == "nt":
                popen_kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)

            proc = subprocess.Popen(cmd, **popen_kwargs)
            with self._lock:
                if self._stop_event.is_set():
                    self._terminate_proc(proc)
                    self._status = "stopped"
                    return
                self._proc = proc

            last_line = ""
            if proc.stdout is not None:
                for raw_line in proc.stdout:
                    if self._stop_event.is_set():
                        break
                    line = raw_line.strip()
                    if line:
                        last_line = line
                    match = _TRYCLOUDFLARE_RE.search(line)
                    if match:
                        found_url = match.group(0).rstrip("/")
                        with self._lock:
                            if not self._stop_event.is_set():
                                self._public_url = found_url
                                self._status = "running"
                                self._error = None
                        logger.info("Remote mobile-data tunnel active: %s", found_url)

            ret = proc.wait(timeout=5) if proc.poll() is None else proc.returncode
            with self._lock:
                self._proc = None
                if self._stop_event.is_set():
                    self._status = "stopped"
                    self._public_url = None
                else:
                    self._public_url = None
                    self._status = "error"
                    self._error = last_line[:240] or f"Tunnel exited unexpectedly (code {ret})."
                    logger.warning("Remote tunnel stopped unexpectedly: %s", self._error)
        except Exception as exc:
            logger.warning("Remote tunnel failed: %s", exc)
            with self._lock:
                self._proc = None
                if self._stop_event.is_set():
                    self._status = "stopped"
                    self._public_url = None
                else:
                    self._status = "error"
                    self._public_url = None
                    self._error = str(exc)[:240]
        finally:
            if proc is not None and proc.poll() is None:
                self._terminate_proc(proc)

    @staticmethod
    def _terminate_proc(proc: subprocess.Popen[str]) -> None:
        try:
            proc.terminate()
            proc.wait(timeout=4)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass

    def stop(self) -> dict[str, Any]:
        with self._lock:
            if self.static_public_url:
                return {
                    "status": "running",
                    "public_url": self.static_public_url,
                    "error": None,
                    "provider": "custom",
                    "binary_installed": self.find_cloudflared() is not None,
                }
            self._stop_event.set()
            proc = self._proc
            self._proc = None
            self._public_url = None
            self._error = None
            self._status = "stopped"
        if proc is not None:
            self._terminate_proc(proc)
        return self.status_dict()
