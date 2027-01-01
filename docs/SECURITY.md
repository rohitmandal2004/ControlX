# ControlX Security Architecture

ControlX treats remote input and system control as high-privilege capabilities. Every layer enforces defense-in-depth.

## 1. Authentication & Pairing

- **No Unauthenticated Control**: Every WebSocket connection and protected REST endpoint requires a valid bearer token issued through explicit device pairing.
- **One-Time Pairing PIN**:
  - Generated using `secrets.randbelow(1_000_000)` (CSPRNG), zero-padded to 6 digits.
  - Expires automatically after 5 minutes (300 seconds) and is immediately invalidated upon first successful use.
  - Protected by constant-time comparison (`hmac.compare_digest`) and brute-force lockout (max 5 failed attempts per PIN cycle).
- **Cryptographic Tokens**:
  - Issued using `secrets.token_urlsafe(48)` (384 bits of entropy).
  - The agent **never stores plaintext tokens or passwords**. Only `SHA-256(token)` is persisted in the local configuration file (with restrictive file permissions `0600` on POSIX and user-scoped ACLs on Windows).
  - Tokens expire after 30 days by default and can be revoked individually at any time.

## 2. Transport & Network Security

- **Private-Network-First**: The agent is designed for local Wi-Fi and encrypted overlay VPNs (Tailscale / WireGuard).
- **No Direct Public Internet Exposure**: ControlX refuses to advertise public interfaces and documents Tailscale/WireGuard setup as the sole remote-access transport.
- **Optional TLS**: Supports `CONTROLX_TLS_CERT` and `CONTROLX_TLS_KEY` for `https://` / `wss://` (e.g., via `tailscale cert`).

## 3. Command Integrity & Replay Protection

- **Session Binding**: Every WebSocket command includes `auth.token_id` and `auth.session_id`, verified against the authenticated socket's bound session.
- **Timestamp Window**: Commands with timestamps more than ±30 seconds from server time are rejected with `STALE_TIMESTAMP`.
- **Duplicate / Replay Cache**: Every `request_id` is recorded in a bounded TTL cache (60 seconds). Replayed or duplicated `request_id`s are rejected with `DUPLICATE_REQUEST`.

## 4. Rate Limiting

- **HTTP Pairing Endpoint**: Strict per-IP token bucket (10 requests/minute) to prevent PIN enumeration.
- **WebSocket Commands**: Per-session tiered rate limiting:
  - High-frequency input (`mouse.move`, `mouse.scroll`, `presentation.laser`): up to 180 events/sec with burst tolerance.
  - General commands (`keyboard.*`, `media.*`, `system.info`): up to 30 commands/sec.
  - Sensitive commands (`system.power`, `system.launch`): strictly limited to 5 commands/minute.

## 5. Least Privilege & No Arbitrary Shell Execution

- **Zero Shell Execution**: ControlX never invokes `cmd.exe`, `powershell.exe`, `bash -c`, or `subprocess(..., shell=True)` with user-supplied strings.
- **Application Allowlist**: `system.launch` accepts only predefined application IDs (`notepad`, `calc`, `explorer`, `chrome`, `edge`, `firefox`, `powerpoint`, `vscode`, `spotify`, `vlc`, `taskmgr`) mapped server-side to fixed executables.
- **Explicit Confirmation for Power Actions**: `lock`, `sleep`, `restart`, and `shutdown` require `confirmed: true` in the payload AND the `power` permission on the paired device.
- **Per-Device Permissions**: Each paired device carries granular permission flags (`mouse`, `keyboard`, `media`, `system`, `power`, `presentation`, `screen`).

## 6. Session Management & Emergency Disconnect

- **Connection History**: Every session records device name, IP, network mode, connect time, disconnect time, and disconnect reason.
- **Device Removal**: Revoking a device immediately terminates all of its active WebSocket connections and prevents future authentication.
- **Emergency Disconnect**: A single command (`POST /api/v1/security/emergency-disconnect` or WS `session.emergency_disconnect`) immediately terminates all active sessions and optionally revokes all paired devices or locks the workstation.
