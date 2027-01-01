# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for ControlX Windows Agent (windowed, no terminal window)."""
from pathlib import Path

block_cipher = None
root = Path(SPECPATH)
datas = []

mobile_dist = root / "mobile_dist"
if mobile_dist.is_dir():
    datas.append((str(mobile_dist), "mobile_dist"))

downloads_dir = root / "downloads"
if downloads_dir.is_dir():
    datas.append((str(downloads_dir), "downloads"))

ico_path = root / "controlx.ico"
exe_icon = str(ico_path) if ico_path.is_file() else None

a = Analysis(
    ["app/main.py"],
    pathex=[str(root)],
    binaries=[],
    datas=datas,
    hiddenimports=[
        "uvicorn.logging",
        "uvicorn.loops",
        "uvicorn.loops.auto",
        "uvicorn.protocols",
        "uvicorn.protocols.http",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.websockets",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.lifespan",
        "uvicorn.lifespan.on",
        "pycaw",
        "comtypes",
        "pystray",
        "zeroconf",
        "aiortc",
        "mss",
        "qrcode",
        "dotenv",
        "screen_brightness_control",
        "winrt",
        "winrt.windows.media.control",
        "winrt.windows.foundation",
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="ControlXAgent",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,  # Runs silently in Windows system tray without opening a terminal
    icon=exe_icon,
    disable_windowed_traceback=False,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="ControlXAgent",
)
