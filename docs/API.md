# ControlX API & WebSocket Protocol Reference

Protocol Version: `1.0.0`

## REST API (`/api/v1`)

### Public / Pairing Endpoints
- `GET /api/v1/health` — Agent health, version, hostname, and uptime.
- `GET /api/v1/diagnostics` — Detected network interfaces (LAN, Tailscale, WireGuard), active mode, WebRTC availability, and server port.
- `GET /api/v1/capabilities` — Supported OS features (input, volume, brightness, power, screen streaming, monitors).
- `POST /api/v1/pair/confirm` — Exchange a valid 6-digit one-time PIN for a bearer token.
  - Body: `{ "pin": "123456", "device_name": "Pixel 9", "device_type": "android" }`
  - Response: `{ "token": "<secret>", "token_id": "<id>", "expires_at": "<iso>", "permissions": {...}, "laptop_name": "..." }`

### Local-Only Management Endpoints (loopback `127.0.0.1` / `::1` only)
- `GET /api/v1/local/pairing-pin` — Returns the current active PIN and TTL for display in the Windows tray app.
- `POST /api/v1/local/pairing-pin/rotate` — Immediately generates a fresh 6-digit one-time PIN.

### Authenticated Endpoints (`Authorization: Bearer <token>`)
- `GET /api/v1/devices` — List all paired devices and their permissions.
- `PATCH /api/v1/devices/{token_id}/permissions` — Update granular permissions for a device.
- `DELETE /api/v1/devices/{token_id}` — Revoke and remove a paired device (disconnects active sockets).
- `GET /api/v1/history` — Retrieve recent connection history entries.
- `POST /api/v1/security/emergency-disconnect` — Immediately disconnect all active WebSocket sessions (optional `{ "revoke_all": false, "lock_workstation": false }`).

## WebSocket Endpoint (`/ws`)

Connect with `?token=<bearer_token>` (or `Authorization: Bearer <token>` header).

Upon connection, the server sends a `session.ready` event:
```json
{
  "kind": "event",
  "version": "1.0.0",
  "event": "session.ready",
  "data": {
    "session_id": "sess_...",
    "token_id": "tok_...",
    "laptop_name": "WORKSTATION",
    "network_mode": "local",
    "permissions": { "mouse": true, "keyboard": true, "media": true, "system": true, "power": true, "presentation": true, "screen": true }
  },
  "server_time": 1735720000000
}
```

### Command Envelope
```json
{
  "version": "1.0.0",
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "type": "mouse.move",
  "payload": { "dx": 12.5, "dy": -4.0 },
  "timestamp": 1735720000100,
  "auth": { "token_id": "tok_...", "session_id": "sess_..." }
}
```

### Supported Commands
| Type | Payload | Permission |
| --- | --- | --- |
| `ping` | `{ "client_time": number }` | any |
| `mouse.move` | `{ "dx": number, "dy": number }` | `mouse` |
| `mouse.click` | `{ "button": "left"\|"right"\|"middle", "double"?: boolean }` | `mouse` |
| `mouse.scroll` | `{ "dx": number, "dy": number }` | `mouse` |
| `mouse.drag` | `{ "state": "start"\|"move"\|"end", "dx"?: number, "dy"?: number, "button"?: "left"\|"right" }` | `mouse` |
| `keyboard.text` | `{ "text": string }` | `keyboard` |
| `keyboard.key` | `{ "key": string, "modifiers"?: string[] }` | `keyboard` |
| `keyboard.shortcut` | `{ "keys": string[] }` | `keyboard` |
| `keyboard.macro` | `{ "steps": Array<{ "key"?: string, "text"?: string, "modifiers"?: string[], "delay_ms"?: number }> }` | `keyboard` |
| `media.action` | `{ "action": "play_pause"\|"next"\|"previous"\|"stop"\|"mute"\|"volume_up"\|"volume_down"\|"fullscreen" }` | `media` |
| `media.volume` | `{ "level": 0..100 }` | `media` |
| `media.brightness` | `{ "level": 0..100 }` | `media` |
| `media.state` | `{}` | `media` |
| `system.info` | `{}` | `system` |
| `system.apps` | `{}` | `system` |
| `system.windows` | `{}` | `system` |
| `system.window.switch` | `{ "handle": number }` | `system` |
| `system.launch` | `{ "app_id": string }` | `system` |
| `system.power` | `{ "action": "lock"\|"sleep"\|"restart"\|"shutdown", "confirmed": true }` | `power` |
| `presentation.action` | `{ "action": "start"\|"start_current"\|"exit"\|"next"\|"previous"\|"black_screen"\|"white_screen"\|"fullscreen" }` | `presentation` |
| `presentation.laser` | `{ "x": 0..1, "y": 0..1, "active": boolean }` | `presentation` |
| `screen.monitors` | `{}` | `screen` |
| `screen.offer` | `{ "sdp": string, "type": "offer", "monitor_id": number, "resolution": "480p"\|"720p"\|"1080p", "fps": 15\|30\|60, "quality": "low"\|"medium"\|"high" }` | `screen` |
| `screen.ice` | `{ "candidate": object \| null }` | `screen` |
| `screen.quality` | `{ "monitor_id"?: number, "resolution"?: string, "fps"?: number, "quality"?: string }` | `screen` |
| `screen.stop` | `{}` | `screen` |
| `screen.input` | `{ "action": "move"\|"click"\|"right_click"\|"double_click", "x": 0..1, "y": 0..1, "monitor_id": number }` | `screen` + `mouse` |
| `session.emergency_disconnect` | `{ "revoke_all"?: boolean, "lock_workstation"?: boolean }` | any |
