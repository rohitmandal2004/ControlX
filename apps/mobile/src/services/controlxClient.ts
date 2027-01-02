import {
  CommandEnvelope,
  CommandType,
  ConnectionHistoryEntry,
  DevicePermissions,
  PairedDevice,
  PROTOCOL_VERSION,
  ServerMessage,
} from '../../../../shared/protocol/types';
import { discoverLaptopsOnLan, hasNativeAndroidBridge, nativeDownloadFile } from './nativeBridge';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface StoredConnectionConfig {
  host: string;
  port: number;
  useTls: boolean;
  networkPreference: 'local' | 'remote';
  token: string;
  tokenId: string;
  deviceName: string;
  laptopName: string;
}

export interface AgentDiagnostics {
  hostname: string;
  port: number;
  bind_mode: string;
  client_ip: string;
  client_network_mode: 'local' | 'tailscale' | 'wireguard' | 'remote';
  interfaces: {
    lan_ips: string[];
    tailscale_ips: string[];
    wireguard_ips: string[];
    primary_lan_ip: string | null;
    primary_tailscale_ip: string | null;
    primary_wireguard_ip: string | null;
    remote_ready: boolean;
  };
  mdns_active: boolean;
  udp_discovery_active: boolean;
  webrtc_available: boolean;
  active_sessions: number;
  startup_enabled: boolean;
}

export interface SessionReadyData {
  session_id: string;
  token_id: string;
  laptop_name: string;
  network_mode: 'local' | 'tailscale' | 'wireguard' | 'remote';
  permissions: DevicePermissions;
  webrtc_available: boolean;
}

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function buildHttpBase(host: string, port: number, useTls: boolean): string {
  const cleanHost = host.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const proto = useTls ? 'https' : 'http';
  return `${proto}://${cleanHost}:${port}`;
}

export function buildWsUrl(host: string, port: number, useTls: boolean, token: string): string {
  const cleanHost = host.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const proto = useTls ? 'wss' : 'ws';
  return `${proto}://${cleanHost}:${port}/ws?token=${encodeURIComponent(token)}`;
}

export class ControlXClient {
  private ws: WebSocket | null = null;
  private config: StoredConnectionConfig | null = null;
  private sessionId: string | null = null;
  private state: ConnectionState = 'disconnected';
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectAttempt = 0;
  private manualDisconnect = false;

  private pending = new Map<
    string,
    { resolve: (data: unknown) => void; reject: (err: Error) => void; timer: number }
  >();

  public onStateChange: ((state: ConnectionState) => void) | null = null;
  public onSessionReady: ((data: SessionReadyData) => void) | null = null;
  public onLatencyUpdate: ((latencyMs: number) => void) | null = null;
  public onServerEvent: ((event: string, data: unknown) => void) | null = null;
  public onError: ((message: string) => void) | null = null;
  public onHostRediscovered: ((newHost: string, newPort: number) => void) | null = null;

  private setState(next: ConnectionState) {
    this.state = next;
    this.onStateChange?.(next);
  }

  public getState(): ConnectionState {
    return this.state;
  }

  public connect(config: StoredConnectionConfig) {
    this.config = config;
    this.manualDisconnect = false;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  public ensureConnected() {
    if (!this.config || this.manualDisconnect) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.reconnectAttempt = 0;
      this.openSocket();
    } else if (this.ws.readyState === WebSocket.OPEN && this.sessionId) {
      this.sendCommand('ping', { client_time: Date.now() }, 3000).catch(() => {
        if (!this.manualDisconnect) {
          this.openSocket();
        }
      });
    }
  }

  public disconnect() {
    this.manualDisconnect = true;
    this.clearTimers();
    this.rejectAllPending('Disconnected');
    if (this.ws) {
      try {
        this.ws.close(1000, 'user_disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.sessionId = null;
    this.setState('disconnected');
  }

  private openSocket() {
    if (!this.config) return;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.setState(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    const url = buildWsUrl(this.config.host, this.config.port, this.config.useTls, this.config.token);

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          this.handleMessage(msg);
        } catch {
          // ignore malformed frame
        }
      };

      ws.onclose = (evt) => {
        this.clearHeartbeat();
        this.rejectAllPending('Connection closed');
        this.sessionId = null;

        if (evt.code === 4001 || evt.code === 4003) {
          this.manualDisconnect = true;
          this.setState('disconnected');
          this.onError?.('Authentication rejected or device was revoked. Please pair again.');
          return;
        }

        if (!this.manualDisconnect) {
          this.scheduleReconnect();
        } else {
          this.setState('disconnected');
        }
      };

      ws.onerror = () => {
        // onclose will trigger reconnect
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private handleMessage(msg: ServerMessage) {
    if (msg.kind === 'event') {
      if (msg.event === 'session.ready') {
        const ready = msg.data as SessionReadyData;
        this.sessionId = ready.session_id;
        this.reconnectAttempt = 0;
        this.setState('connected');
        this.startHeartbeat();
        this.onSessionReady?.(ready);
      } else {
        this.onServerEvent?.(msg.event, msg.data);
      }
      return;
    }

    if (msg.kind === 'pong') {
      const rtt = Math.max(1, Date.now() - msg.client_time);
      this.onLatencyUpdate?.(rtt);
      const entry = this.pending.get(msg.request_id);
      if (entry) {
        window.clearTimeout(entry.timer);
        this.pending.delete(msg.request_id);
        entry.resolve(rtt);
      }
      return;
    }

    if (msg.kind === 'ack') {
      const entry = this.pending.get(msg.request_id);
      if (entry) {
        window.clearTimeout(entry.timer);
        this.pending.delete(msg.request_id);
        entry.resolve(msg.data);
      }
      return;
    }

    if (msg.kind === 'error') {
      if (msg.request_id && this.pending.has(msg.request_id)) {
        const entry = this.pending.get(msg.request_id)!;
        window.clearTimeout(entry.timer);
        this.pending.delete(msg.request_id);
        entry.reject(new Error(`${msg.code}: ${msg.message}`));
      } else {
        this.onError?.(`${msg.code}: ${msg.message}`);
      }
    }
  }

  private startHeartbeat() {
    this.clearHeartbeat();
    const pingOnce = () => {
      if (this.state !== 'connected') return;
      this.sendCommand('ping', { client_time: Date.now() }, 4000).catch(() => {
        // heartbeat timeout
      });
    };
    pingOnce();
    this.heartbeatTimer = window.setInterval(pingOnce, 5000);
  }

  private clearHeartbeat() {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers() {
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect() {
    this.reconnectAttempt += 1;
    const delayMs = Math.min(15000, 1000 * Math.pow(1.7, Math.min(this.reconnectAttempt - 1, 6)));
    this.setState('reconnecting');
    this.reconnectTimer = window.setTimeout(async () => {
      if (this.manualDisconnect) return;
      // On local Wi-Fi, automatically rediscover the laptop if the router changed its LAN IP
      if (
        this.config &&
        this.config.networkPreference === 'local' &&
        (this.reconnectAttempt === 2 || this.reconnectAttempt === 5)
      ) {
        const found = await discoverLaptopsOnLan(900);
        const match = found.find(
          (d) => d.hostname && this.config && d.hostname.toLowerCase() === this.config.laptopName.toLowerCase()
        );
        if (match && match.lan_ip && this.config && match.lan_ip !== this.config.host) {
          this.config = { ...this.config, host: match.lan_ip, port: match.port || this.config.port };
          this.onHostRediscovered?.(this.config.host, this.config.port);
        }
      }
      if (!this.manualDisconnect) {
        this.openSocket();
      }
    }, delayMs);
  }

  private rejectAllPending(reason: string) {
    for (const [, entry] of this.pending) {
      window.clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    this.pending.clear();
  }

  /** Send a structured, authenticated command and await ack. */
  public sendCommand<T = unknown>(
    type: CommandType,
    payload: Record<string, unknown> = {},
    timeoutMs = 8000
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.sessionId || !this.config) {
        reject(new Error('Not connected to ControlX Agent'));
        return;
      }

      const requestId = generateRequestId();
      const envelope: CommandEnvelope = {
        version: PROTOCOL_VERSION,
        request_id: requestId,
        type,
        payload,
        timestamp: Date.now(),
        auth: {
          token_id: this.config.tokenId,
          session_id: this.sessionId,
        },
      };

      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Command '${type}' timed out`));
      }, timeoutMs);

      this.pending.set(requestId, {
        resolve: (d) => resolve(d as T),
        reject,
        timer,
      });

      this.ws.send(JSON.stringify(envelope));
    });
  }

  /** Fire-and-forget for high-frequency relative mouse/laser frames (skips redundant ack traffic). */
  public sendFireAndForget(type: CommandType, payload: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.sessionId || !this.config) {
      return;
    }
    const envelope: CommandEnvelope = {
      version: PROTOCOL_VERSION,
      request_id: generateRequestId(),
      type,
      payload: { ...payload, no_ack: true },
      timestamp: Date.now(),
      auth: {
        token_id: this.config.tokenId,
        session_id: this.sessionId,
      },
    };
    this.ws.send(JSON.stringify(envelope));
  }
}

// REST helpers
export async function fetchDiagnostics(host: string, port: number, useTls: boolean): Promise<AgentDiagnostics> {
  const res = await fetch(`${buildHttpBase(host, port, useTls)}/api/v1/diagnostics`);
  if (!res.ok) throw new Error(`Agent unreachable (HTTP ${res.status})`);
  return res.json();
}

export async function confirmPairing(
  host: string,
  port: number,
  useTls: boolean,
  pin: string,
  deviceName: string
): Promise<{
  token: string;
  token_id: string;
  device_name: string;
  expires_at: string;
  permissions: DevicePermissions;
  laptop_name: string;
  network_mode: 'local' | 'tailscale' | 'wireguard' | 'remote';
}> {
  const res = await fetch(`${buildHttpBase(host, port, useTls)}/api/v1/pair/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, device_name: deviceName, device_type: 'android' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Pairing failed (HTTP ${res.status})`);
  }
  return data;
}

export async function fetchPairedDevices(config: StoredConnectionConfig): Promise<PairedDevice[]> {
  const res = await fetch(`${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/devices`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!res.ok) throw new Error(`Failed to fetch devices (${res.status})`);
  const data = await res.json();
  return data.devices || [];
}

export async function revokePairedDevice(config: StoredConnectionConfig, tokenId: string): Promise<void> {
  const res = await fetch(`${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/devices/${tokenId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!res.ok) throw new Error(`Failed to revoke device (${res.status})`);
}

export async function updatePairedDevicePermissions(
  config: StoredConnectionConfig,
  tokenId: string,
  permissions: DevicePermissions
): Promise<PairedDevice> {
  const res = await fetch(
    `${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/devices/${tokenId}/permissions`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(permissions),
    }
  );
  if (!res.ok) throw new Error(`Failed to update permissions (${res.status})`);
  const data = await res.json();
  return data.device;
}

export async function fetchConnectionHistory(config: StoredConnectionConfig): Promise<ConnectionHistoryEntry[]> {
  const res = await fetch(`${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/history`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!res.ok) throw new Error(`Failed to fetch history (${res.status})`);
  const data = await res.json();
  return data.history || [];
}

export async function triggerEmergencyDisconnect(
  config: StoredConnectionConfig,
  revokeAll: boolean,
  lockWorkstation: boolean
): Promise<void> {
  const res = await fetch(
    `${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/security/emergency-disconnect`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ revoke_all: revokeAll, lock_workstation: lockWorkstation }),
    }
  );
  if (!res.ok) throw new Error(`Emergency disconnect failed (${res.status})`);
}

export interface ReceivedFileItem {
  filename: string;
  size_bytes: number;
  modified_at: number;
}

export function uploadFileToLaptop(
  config: StoredConnectionConfig,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ saved: boolean; filename: string; size_bytes: number; folder: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/files/upload`);
    xhr.setRequestHeader('Authorization', `Bearer ${config.token}`);
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve(data);
        } else {
          reject(new Error(data.detail || `Upload failed (HTTP ${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading file'));
    xhr.send(file);
  });
}

export async function fetchRecentFiles(
  config: StoredConnectionConfig
): Promise<{ folder: string; files: ReceivedFileItem[] }> {
  const res = await fetch(`${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/files/recent`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!res.ok) throw new Error(`Failed to list files (${res.status})`);
  return res.json();
}

export async function openDropFolderOnLaptop(config: StoredConnectionConfig): Promise<void> {
  await fetch(`${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/files/open-folder`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.token}` },
  });
}

export type LaptopFolderKey = 'downloads' | 'desktop' | 'controlx';

export async function browseLaptopFolder(
  config: StoredConnectionConfig,
  folder: LaptopFolderKey
): Promise<{ folder_key: string; folder: string; files: ReceivedFileItem[] }> {
  const res = await fetch(
    `${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/files/browse?folder=${encodeURIComponent(folder)}`,
    { headers: { Authorization: `Bearer ${config.token}` } }
  );
  if (!res.ok) throw new Error(`Failed to browse folder (${res.status})`);
  return res.json();
}

export async function downloadFileFromLaptop(
  config: StoredConnectionConfig,
  folder: LaptopFolderKey,
  filename: string
): Promise<'native' | 'browser'> {
  const url = `${buildHttpBase(config.host, config.port, config.useTls)}/api/v1/files/download?folder=${encodeURIComponent(folder)}&filename=${encodeURIComponent(filename)}`;
  if (hasNativeAndroidBridge() && nativeDownloadFile(url, filename, config.token)) {
    return 'native';
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
  return 'browser';
}
