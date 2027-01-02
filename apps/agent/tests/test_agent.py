"""Comprehensive automated test suite for ControlX Agent."""
from __future__ import annotations

import json
import os
import time
import uuid
from pathlib import Path

import pytest
from aiortc import RTCPeerConnection
from fastapi.testclient import TestClient

from app.server import create_app
from app.system.network import classify_ip
from app.utils.config import AgentSettings
from app.websocket.protocol import PROTOCOL_VERSION


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("CONTROLX_POWER_DRY_RUN", "true")
    monkeypatch.setenv("CONTROLX_INPUT_DRY_RUN", "true")
    monkeypatch.setenv("CONTROLX_DROP_DIR", str(tmp_path / "drops"))
    settings = AgentSettings(
        host="127.0.0.1",
        port=18765,
        discovery_port=18766,
        enable_mdns=False,
        enable_udp_discovery=False,
        data_dir=tmp_path / "controlx_data",
    )
    app = create_app(settings)
    with TestClient(app) as tc:
        yield tc


def _pair_device(client: TestClient, name: str = "Pixel 9 Pro") -> dict:
    pin_resp = client.get("/api/v1/local/pairing-pin")
    assert pin_resp.status_code == 200
    pin = pin_resp.json()["pin"]
    assert len(pin) == 6

    pair_resp = client.post(
        "/api/v1/pair/confirm",
        json={"pin": pin, "device_name": name, "device_type": "android"},
    )
    assert pair_resp.status_code == 200
    return pair_resp.json()


def _cmd(session_id: str, token_id: str, cmd_type: str, payload: dict | None = None, req_id: str | None = None, ts: int | None = None) -> dict:
    return {
        "version": PROTOCOL_VERSION,
        "request_id": req_id or str(uuid.uuid4()),
        "type": cmd_type,
        "payload": payload or {},
        "timestamp": ts if ts is not None else int(time.time() * 1000),
        "auth": {"token_id": token_id, "session_id": session_id},
    }


def test_health_diagnostics_and_network_classification(client: TestClient) -> None:
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    diag = client.get("/api/v1/diagnostics")
    assert diag.status_code == 200
    assert "interfaces" in diag.json()
    assert "webrtc_available" in diag.json()

    caps = client.get("/api/v1/capabilities")
    assert caps.status_code == 200
    assert len(caps.json()["approved_apps"]) >= 5

    # Verify Local vs Tailscale vs Remote classification
    assert classify_ip("192.168.1.42") == "local"
    assert classify_ip("127.0.0.1") == "local"
    assert classify_ip("100.88.12.34") == "tailscale"
    assert classify_ip("8.8.8.8") == "remote"


def test_unauthorized_access_rejected(client: TestClient) -> None:
    assert client.get("/api/v1/devices").status_code == 401
    assert client.get("/api/v1/history").status_code == 401
    assert client.post("/api/v1/security/emergency-disconnect", json={}).status_code == 401

    with pytest.raises(Exception):
        with client.websocket_connect("/ws?token=invalid_token_value_1234567890"):
            pass


def test_pairing_security_one_time_pin_and_hashed_storage(client: TestClient) -> None:
    pin_resp = client.get("/api/v1/local/pairing-pin")
    pin = pin_resp.json()["pin"]

    # Wrong PIN fails
    bad = client.post("/api/v1/pair/confirm", json={"pin": "000000" if pin != "000000" else "999999", "device_name": "Bad"})
    assert bad.status_code == 401

    # Valid PIN succeeds
    ok = client.post("/api/v1/pair/confirm", json={"pin": pin, "device_name": "Galaxy S25"})
    assert ok.status_code == 200
    paired = ok.json()
    raw_token = paired["token"]
    assert len(raw_token) >= 40

    # One-time PIN cannot be reused
    reuse = client.post("/api/v1/pair/confirm", json={"pin": pin, "device_name": "Attacker"})
    assert reuse.status_code == 401

    # Verify raw token is NEVER stored in plaintext on disk
    state_file = client.app.state.settings.data_dir / "security_state.json"
    content = state_file.read_text(encoding="utf-8")
    assert raw_token not in content
    assert paired["token_id"] in content


def test_websocket_core_controls_and_replay_protection(client: TestClient) -> None:
    paired = _pair_device(client)
    token = paired["token"]
    token_id = paired["token_id"]

    with client.websocket_connect(f"/ws?token={token}") as ws:
        ready = ws.receive_json()
        assert ready["kind"] == "event"
        assert ready["event"] == "session.ready"
        sid = ready["data"]["session_id"]

        # Heartbeat
        ws.send_json(_cmd(sid, token_id, "ping", {"client_time": int(time.time() * 1000)}))
        pong = ws.receive_json()
        assert pong["kind"] == "pong"

        # Touchpad mouse move, click, scroll, drag
        ws.send_json(_cmd(sid, token_id, "mouse.move", {"dx": 15.5, "dy": -8.2}))
        assert ws.receive_json()["kind"] == "ack"

        ws.send_json(_cmd(sid, token_id, "mouse.click", {"button": "left", "double": True}))
        assert ws.receive_json()["kind"] == "ack"

        ws.send_json(_cmd(sid, token_id, "mouse.scroll", {"dx": 0, "dy": -5}))
        assert ws.receive_json()["kind"] == "ack"

        ws.send_json(_cmd(sid, token_id, "mouse.drag", {"state": "start", "button": "left"}))
        assert ws.receive_json()["data"]["dragging"] is True
        ws.send_json(_cmd(sid, token_id, "mouse.drag", {"state": "end"}))
        assert ws.receive_json()["data"]["dragging"] is False

        # Keyboard text, key, shortcut, macro
        ws.send_json(_cmd(sid, token_id, "keyboard.text", {"text": "Hello ControlX!"}))
        assert ws.receive_json()["data"]["length"] == 15

        ws.send_json(_cmd(sid, token_id, "keyboard.key", {"key": "enter", "modifiers": ["ctrl"]}))
        assert ws.receive_json()["kind"] == "ack"

        ws.send_json(_cmd(sid, token_id, "keyboard.shortcut", {"keys": ["ctrl", "c"]}))
        assert ws.receive_json()["kind"] == "ack"

        ws.send_json(_cmd(sid, token_id, "keyboard.macro", {"steps": [{"text": "abc"}, {"key": "tab"}]}))
        assert ws.receive_json()["data"]["executed_steps"] == 2

        # Media controls
        ws.send_json(_cmd(sid, token_id, "media.action", {"action": "play_pause"}))
        assert ws.receive_json()["kind"] == "ack"

        ws.send_json(_cmd(sid, token_id, "media.volume", {"level": 65}))
        assert ws.receive_json()["data"]["volume"] == 65

        ws.send_json(_cmd(sid, token_id, "media.brightness", {"level": 80}))
        assert ws.receive_json()["data"]["brightness"] == 80

        # System telemetry & allowlist security
        ws.send_json(_cmd(sid, token_id, "system.info"))
        sys_ack = ws.receive_json()
        assert sys_ack["kind"] == "ack"
        assert sys_ack["data"]["memory_total_gb"] > 0

        # Disallowed shell / arbitrary app launch MUST be blocked
        ws.send_json(_cmd(sid, token_id, "system.launch", {"app_id": "powershell.exe -c whoami"}))
        err_launch = ws.receive_json()
        assert err_launch["kind"] == "error"
        assert err_launch["code"] == "PERMISSION_DENIED"

        # Unconfirmed power action MUST be blocked
        ws.send_json(_cmd(sid, token_id, "system.power", {"action": "shutdown", "confirmed": False}))
        err_power = ws.receive_json()
        assert err_power["kind"] == "error"
        assert err_power["code"] == "PERMISSION_DENIED"

        # Confirmed power action succeeds in dry-run test mode
        ws.send_json(_cmd(sid, token_id, "system.power", {"action": "lock", "confirmed": True}))
        ok_power = ws.receive_json()
        assert ok_power["kind"] == "ack"
        assert ok_power["data"]["action"] == "lock"

        # Presentation controls & laser
        ws.send_json(_cmd(sid, token_id, "presentation.action", {"action": "next"}))
        assert ws.receive_json()["kind"] == "ack"

        ws.send_json(_cmd(sid, token_id, "presentation.laser", {"x": 0.4, "y": 0.6, "active": True}))
        laser_ack = ws.receive_json()
        assert laser_ack["data"]["active"] is True

        # Replay / duplicate request_id protection
        fixed_id = str(uuid.uuid4())
        ws.send_json(_cmd(sid, token_id, "mouse.move", {"dx": 1, "dy": 1}, req_id=fixed_id))
        assert ws.receive_json()["kind"] == "ack"
        ws.send_json(_cmd(sid, token_id, "mouse.move", {"dx": 1, "dy": 1}, req_id=fixed_id))
        dup_err = ws.receive_json()
        assert dup_err["kind"] == "error"
        assert dup_err["code"] == "DUPLICATE_REQUEST"

        # Stale timestamp protection
        stale_ts = int(time.time() * 1000) - 120_000
        ws.send_json(_cmd(sid, token_id, "mouse.move", {"dx": 1, "dy": 1}, ts=stale_ts))
        stale_err = ws.receive_json()
        assert stale_err["kind"] == "error"
        assert stale_err["code"] == "STALE_TIMESTAMP"


def test_device_permissions_history_and_revocation(client: TestClient) -> None:
    paired = _pair_device(client, "OnePlus 13")
    headers = {"Authorization": f"Bearer {paired['token']}"}
    token_id = paired["token_id"]

    # Disable power permission
    patch = client.patch(
        f"/api/v1/devices/{token_id}/permissions",
        headers=headers,
        json={
            "mouse": True,
            "keyboard": True,
            "media": True,
            "system": True,
            "power": False,
            "presentation": True,
            "screen": True,
        },
    )
    assert patch.status_code == 200
    assert patch.json()["device"]["permissions"]["power"] is False

    with client.websocket_connect(f"/ws?token={paired['token']}") as ws:
        ready = ws.receive_json()
        sid = ready["data"]["session_id"]

        # Power action now denied even when confirmed=True
        ws.send_json(_cmd(sid, token_id, "system.power", {"action": "lock", "confirmed": True}))
        denied = ws.receive_json()
        assert denied["kind"] == "error"
        assert denied["code"] == "PERMISSION_DENIED"

    # Connection history recorded
    hist = client.get("/api/v1/history", headers=headers)
    assert hist.status_code == 200
    assert len(hist.json()["history"]) >= 1

    # Revoke device
    rev = client.delete(f"/api/v1/devices/{token_id}", headers=headers)
    assert rev.status_code == 200
    assert rev.json()["revoked"] is True

    # Subsequent auth with revoked token fails
    assert client.get("/api/v1/devices", headers=headers).status_code == 401


@pytest.mark.asyncio
async def test_webrtc_screen_streaming_handshake(client: TestClient) -> None:
    paired = _pair_device(client, "Pixel Tablet")
    token = paired["token"]
    token_id = paired["token_id"]

    pc = RTCPeerConnection()
    pc.addTransceiver("video", direction="recvonly")
    offer = await pc.createOffer()
    await pc.setLocalDescription(offer)

    try:
        with client.websocket_connect(f"/ws?token={token}") as ws:
            ready = ws.receive_json()
            sid = ready["data"]["session_id"]

            ws.send_json(_cmd(sid, token_id, "screen.monitors"))
            mon_ack = ws.receive_json()
            assert mon_ack["kind"] == "ack"
            assert len(mon_ack["data"]["monitors"]) >= 1

            ws.send_json(
                _cmd(
                    sid,
                    token_id,
                    "screen.offer",
                    {
                        "sdp": pc.localDescription.sdp,
                        "type": pc.localDescription.type,
                        "monitor_id": 1,
                        "resolution": "480p",
                        "fps": 15,
                        "quality": "low",
                    },
                )
            )
            ans_ack = ws.receive_json()
            assert ans_ack["kind"] == "ack"
            assert ans_ack["data"]["type"] == "answer"
            assert "v=0" in ans_ack["data"]["sdp"]

            ws.send_json(_cmd(sid, token_id, "screen.quality", {"resolution": "720p", "quality": "high"}))
            qual_ack = ws.receive_json()
            assert qual_ack["data"]["resolution"] == "720p"
            assert qual_ack["data"]["quality"] == "high"

            ws.send_json(_cmd(sid, token_id, "screen.input", {"action": "click", "x": 0.5, "y": 0.5, "monitor_id": 1}))
            inp_ack = ws.receive_json()
            assert inp_ack["kind"] == "ack"

            ws.send_json(_cmd(sid, token_id, "screen.stop"))
            stop_ack = ws.receive_json()
            assert stop_ack["data"]["stopped"] is True
    finally:
        await pc.close()


def test_pin_lockout_and_emergency_disconnect_and_pwa_serving(client: TestClient) -> None:
    # Verify built mobile PWA is served directly by the agent
    index = client.get("/")
    assert index.status_code == 200
    assert "Click-It" in index.text

    manifest = client.get("/manifest.webmanifest")
    assert manifest.status_code == 200
    assert "Click-It Remote" in manifest.text

    # Verify PIN lockout after 5 wrong attempts
    for _ in range(5):
        resp = client.post("/api/v1/pair/confirm", json={"pin": "000000", "device_name": "BruteForce"})
        assert resp.status_code == 401
    assert resp.json()["detail"] == "PIN_LOCKED"

    # Rotate PIN and pair cleanly
    rot = client.post("/api/v1/local/pairing-pin/rotate")
    assert rot.status_code == 200
    paired = _pair_device(client, "Emergency Test Phone")
    headers = {"Authorization": f"Bearer {paired['token']}"}

    em = client.post(
        "/api/v1/security/emergency-disconnect",
        headers=headers,
        json={"revoke_all": True, "lock_workstation": False},
    )
    assert em.status_code == 200
    assert em.json()["revoked_devices"] >= 1
    assert client.get("/api/v1/devices", headers=headers).status_code == 401


def test_local_qr_pairing_hub_and_endpoints(client: TestClient) -> None:
    # Local HTML QR pairing page renders cleanly
    page = client.get("/local/pair")
    assert page.status_code == 200
    assert "Click-It" in page.text
    assert "Scan with the Click-It App" in page.text

    # Local pairing QR JSON returns valid PIN, URL, and SVG QR code
    qr_resp = client.get("/api/v1/local/pairing-qr")
    assert qr_resp.status_code == 200
    data = qr_resp.json()
    assert len(data["pin"]) == 6
    assert "<svg" in data["qr_svg"]
    assert f"pin={data['pin']}" in data["qr_url"]


def test_clipboard_sync_and_wifi_file_drop(client: TestClient) -> None:
    paired = _pair_device(client, "Share Test Phone")
    headers = {"Authorization": f"Bearer {paired['token']}"}
    token_id = paired["token_id"]

    # WebSocket clipboard set & get
    with client.websocket_connect(f"/ws?token={paired['token']}") as ws:
        ready = ws.receive_json()
        sid = ready["data"]["session_id"]

        ws.send_json(_cmd(sid, token_id, "clipboard.set", {"text": "OTP-482910", "paste": True}))
        set_ack = ws.receive_json()
        assert set_ack["kind"] == "ack"
        assert set_ack["data"]["length"] == 10
        assert set_ack["data"]["pasted"] is True

        ws.send_json(_cmd(sid, token_id, "clipboard.get"))
        get_ack = ws.receive_json()
        assert get_ack["kind"] == "ack"
        assert get_ack["data"]["text"] == "OTP-482910"

        # media.state includes now_playing key
        ws.send_json(_cmd(sid, token_id, "media.state"))
        media_ack = ws.receive_json()
        assert media_ack["kind"] == "ack"
        assert "now_playing" in media_ack["data"]

    # REST Wi-Fi File Drop with path-traversal protection + deduplication
    up1 = client.post(
        "/api/v1/files/upload",
        headers={**headers, "X-Filename": "../../secret/photo.jpg"},
        content=b"fake-jpeg-bytes-12345",
    )
    assert up1.status_code == 200
    assert up1.json()["filename"] == "photo.jpg"
    assert up1.json()["size_bytes"] == 21

    up2 = client.post(
        "/api/v1/files/upload",
        headers={**headers, "X-Filename": "photo.jpg"},
        content=b"second-photo",
    )
    assert up2.status_code == 200
    assert up2.json()["filename"] == "photo (1).jpg"

    recent = client.get("/api/v1/files/recent", headers=headers)
    assert recent.status_code == 200
    names = [f["filename"] for f in recent.json()["files"]]
    assert "photo.jpg" in names and "photo (1).jpg" in names

    # Browse and download file back from laptop to phone (with traversal protection)
    browsed = client.get("/api/v1/files/browse?folder=controlx", headers=headers)
    assert browsed.status_code == 200
    assert any(f["filename"] == "photo.jpg" for f in browsed.json()["files"])

    dl = client.get("/api/v1/files/download?folder=controlx&filename=photo.jpg", headers=headers)
    assert dl.status_code == 200
    assert dl.content == b"fake-jpeg-bytes-12345"

    bad_dl = client.get("/api/v1/files/download?folder=controlx&filename=../secret.txt", headers=headers)
    assert bad_dl.status_code == 400

    # Pinch zoom command over WebSocket
    with client.websocket_connect(f"/ws?token={paired['token']}") as ws:
        ready = ws.receive_json()
        sid = ready["data"]["session_id"]
        ws.send_json(_cmd(sid, token_id, "mouse.zoom", {"delta": 3}))
        zoom_ack = ws.receive_json()
        assert zoom_ack["kind"] == "ack"
        assert zoom_ack["data"]["delta"] == 3

        # Open URL blocks unsafe schemes
        ws.send_json(_cmd(sid, token_id, "system.open_url", {"url": "file:///C:/Windows/win.ini"}))
        bad_url = ws.receive_json()
        assert bad_url["kind"] == "error"
        assert bad_url["code"] == "PERMISSION_DENIED"

        # Clipboard watch toggle succeeds cleanly
        ws.send_json(_cmd(sid, token_id, "clipboard.watch", {"enabled": True}))
        watch_on = ws.receive_json()
        assert watch_on["kind"] == "ack"
        assert watch_on["data"]["watching"] is True
        ws.send_json(_cmd(sid, token_id, "clipboard.watch", {"enabled": False}))
        watch_off = ws.receive_json()
        assert watch_off["kind"] == "ack"
        assert watch_off["data"]["watching"] is False


def test_auth_verify_and_ping_clock_skew_tolerance(client: TestClient) -> None:
    # Unauthenticated / invalid tokens must return 401
    assert client.get("/api/v1/auth/verify").status_code == 401
    assert client.get("/api/v1/auth/verify", headers={"Authorization": "Bearer invalid_token_1234567890123456"}).status_code == 401

    paired = _pair_device(client, "Skew Test Phone")
    token = paired["token"]
    token_id = paired["token_id"]
    headers = {"Authorization": f"Bearer {token}"}

    verify = client.get("/api/v1/auth/verify", headers=headers)
    assert verify.status_code == 200
    body = verify.json()
    assert body["valid"] is True
    assert body["token_id"] == token_id
    assert body["laptop_name"]
    assert "endpoints" in body
    assert "lan_ip" in body["endpoints"]

    with client.websocket_connect(f"/ws?token={token}") as ws:
        ready = ws.receive_json()
        sid = ready["data"]["session_id"]

        # Heartbeat ping with skewed client timestamp (>30s off) must still succeed
        skewed_ts = int(time.time() * 1000) - 300_000
        ws.send_json(_cmd(sid, token_id, "ping", {"client_time": skewed_ts}, ts=skewed_ts))
        pong = ws.receive_json()
        assert pong["kind"] == "pong"

        # Non-ping commands with stale timestamps must still be rejected
        ws.send_json(_cmd(sid, token_id, "mouse.move", {"dx": 1, "dy": 1}, ts=skewed_ts))
        err = ws.receive_json()
        assert err["kind"] == "error"
        assert err["code"] == "STALE_TIMESTAMP"


def test_remote_tunnel_manager_and_dual_route_qr(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from urllib.parse import parse_qs, urlparse

    from app.system.tunnel import RemoteTunnelManager

    # Direct RemoteTunnelManager static URL mode
    mgr = RemoteTunnelManager(data_dir=tmp_path / "tunnel_data", local_port=18765, static_public_url="demo.trycloudflare.com")
    assert mgr.get_public_url() == "https://demo.trycloudflare.com"
    assert mgr.status_dict()["status"] == "running"
    assert mgr.status_dict()["provider"] == "custom"

    # Full app wired with static public_url
    monkeypatch.setenv("CONTROLX_POWER_DRY_RUN", "true")
    monkeypatch.setenv("CONTROLX_INPUT_DRY_RUN", "true")
    settings = AgentSettings(
        host="127.0.0.1",
        port=18765,
        discovery_port=18766,
        enable_mdns=False,
        enable_udp_discovery=False,
        public_url="https://remote-demo.trycloudflare.com",
        data_dir=tmp_path / "tunnel_app_data",
    )
    app = create_app(settings)
    with TestClient(app) as tc:
        # Local tunnel status & stop endpoints work cleanly
        st = tc.get("/api/v1/local/tunnel/status")
        assert st.status_code == 200
        assert st.json()["status"] == "running"
        assert st.json()["public_url"] == "https://remote-demo.trycloudflare.com"

        stop = tc.post("/api/v1/local/tunnel/stop")
        assert stop.status_code == 200
        assert stop.json()["provider"] == "custom"

        # Default LAN QR embeds remote=https://...
        lan_qr = tc.get("/api/v1/local/pairing-qr?network=lan")
        assert lan_qr.status_code == 200
        lan_data = lan_qr.json()
        assert lan_data["public_url"] == "https://remote-demo.trycloudflare.com"
        lan_params = parse_qs(urlparse(lan_data["qr_url"]).query)
        assert lan_params.get("remote") == ["https://remote-demo.trycloudflare.com"]

        # Tunnel QR uses the public HTTPS URL and embeds lan=http://... fallback
        tun_qr = tc.get("/api/v1/local/pairing-qr?network=tunnel")
        assert tun_qr.status_code == 200
        tun_data = tun_qr.json()
        assert tun_data["active_network"] == "tunnel"
        assert tun_data["base_url"] == "https://remote-demo.trycloudflare.com"
        assert tun_data["use_tls"] is True
        tun_params = parse_qs(urlparse(tun_data["qr_url"]).query)
        assert tun_params.get("mode") == ["remote"]
        assert tun_params.get("tls") == ["1"]
        if tun_data["lan_ip"]:
            assert tun_params.get("lan", [""])[0].startswith(f"http://{tun_data['lan_ip']}:")

        # Diagnostics surfaces tunnel info
        diag = tc.get("/api/v1/diagnostics")
        assert diag.status_code == 200
        assert diag.json()["interfaces"]["public_url"] == "https://remote-demo.trycloudflare.com"
        assert diag.json()["tunnel"]["status"] == "running"





