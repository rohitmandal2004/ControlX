# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec to package Click-It as a native macOS Click-It.app bundle."""
from pathlib import Path

agent_root = Path(SPECPATH)
datas = []

mobile_dist = agent_root / "mobile_dist"
if mobile_dist.exists():
    datas.append((str(mobile_dist), "mobile_dist"))

downloads_dir = agent_root / "downloads"
if downloads_dir.exists():
    datas.append((str(downloads_dir), "downloads"))

a = Analysis(
    ["app/main.py"],
    pathex=[str(agent_root)],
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
        "zeroconf",
        "zeroconf._utils.ipaddress",
        "zeroconf._handlers.answers",
        "Quartz",
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="Click-It",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="Click-It",
)

icns_path = agent_root / "clickit.icns"

app = BUNDLE(
    coll,
    name="Click-It.app",
    icon=str(icns_path) if icns_path.exists() else None,
    bundle_identifier="com.clickit.agent",
    info_plist={
        "CFBundleName": "Click-It",
        "CFBundleDisplayName": "Click-It",
        "CFBundleShortVersionString": "1.2.9",
        "NSAccessibilityUsageDescription": "Click-It needs Accessibility permission so your smartphone can move the mouse and type on your Mac.",
        "NSScreenCaptureUsageDescription": "Click-It needs Screen Recording permission to stream your Mac display to your smartphone.",
        "NSLocalNetworkUsageDescription": "Click-It connects to your smartphone over local Wi-Fi.",
    },
)
