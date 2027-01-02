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
  alternateHosts?: string[];
  macAddress?: string | null;
}

export function mergeCandidateHosts(
  primary: string,
  extras: Array<string | null | undefined> = []
): string[] {
  const seen = new Set<string>();
  const cleanPrimary = primary.trim();
  if (cleanPrimary) seen.add(cleanPrimary);
  const out: string[] = [];
  for (const raw of extras) {
    const h = (raw || '').trim();
    if (!h || h === '127.0.0.1' || h === 'localhost' || seen.has(h)) continue;
    seen.add(h);
    out.push(h);
  }
  return out;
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
    mac_address?: string | null;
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
  private connectTimeoutTimer: number | null = null;
  private reconnectAttempt = 0;
  private candidateIndex = 0;
  private activeHost: string | null = null;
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
  public onHostRediscovered: ((newHost: string, newPort: number, alternates?: string[]) => void) | null = null;

  private setState(next: ConnectionState) {
    this.state = next;
    this.onStateChange?.(next);
  }

  public getState(): ConnectionState {
    return this.state;
  }

  private getCandidates(): string[] {
    if (!this.config) return [];
    const list = [this.config.host.trim(), ...(this.config.alternateHosts || [])];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const h of list) {
      const clean = h.trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return out;
  }

  public updateConfig(config: StoredConnectionConfig) {
    this.config = config;
  }

  public connect(config: StoredConnectionConfig) {
    this.config = config;
    this.manualDisconnect = false;
    this.reconnectAttempt = 0;
    this.candidateIndex = 0;
    this.openSocket();
  }

  public ensureConnected() {
    if (!this.config || this.manualDisconnect) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.reconnectAttempt = 0;
      this.candidateIndex = 0;
      this.openSocket();
    } else if (this.ws.readyState === WebSocket.OPEN && this.sessionId) {
      this.sendCommand('ping', { client_time: Date.now() }, 2500).catch(() => {
        if (!this.manualDisconnect) {
          this.openSocket();
        }
      });
    } else if (this.ws.readyState === WebSocket.CONNECTING) {
      // Network changed mid-handshake — restart immediately so we don't wait on a dead interface
      this.reconnectAttempt = 0;
      this.openSocket();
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
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const candidates = this.getCandidates();
    if (candidates.length === 0) return;
    const targetHost = candidates[this.candidateIndex % candidates.length];
    this.activeHost = targetHost;

    this.setState(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    const url = buildWsUrl(targetHost, this.config.port, this.config.useTls, this.config.token);

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      // Fast 3.5s handshake timeout so switching Wi-Fi <-> 4G/5G fails over immediately instead of hanging 25s
      this.connectTimeoutTimer = window.setTimeout(() => {
        if (this.ws === ws && ws.readyState !== WebSocket.OPEN) {
          try {
            ws.onclose = null;
            ws.close();
          } catch {
            // ignore
          }
          if (this.ws === ws) {
            this.ws = null;
            if (!this.manualDisconnect) {
              this.scheduleReconnect(true);
            }
          }
        }
      }, 3500);

      ws.onopen = () => {
        if (this.connectTimeoutTimer !== null) {
          window.clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          this.handleMessage(msg);
        } catch {
          // ignore malformed frame
        }
      };

      ws.onclose = (evt) => {
        if (this.connectTimeoutTimer !== null) {
          window.clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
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
          this.scheduleReconnect(false);
        } else {
          this.setState('disconnected');
        }
      };

      ws.onerror = () => {
        // onclose or timeout will trigger fast failover
      };
    } catch {
      this.scheduleReconnect(true);
    }
  }

  private handleMessage(msg: ServerMessage) {
    if (msg.kind === 'event') {
      if (msg.event === 'session.ready') {
        const ready = msg.data as SessionReadyData;
        this.sessionId = ready.session_id;
        this.reconnectAttempt = 0;
        this.candidateIndex = 0;
        if (this.config && this.activeHost && this.activeHost !== this.config.host) {
          const nextAlts = mergeCandidateHosts(this.activeHost, [
            this.config.host,
            ...(this.config.alternateHosts || []),
          ]);
          this.config = { ...this.config, host: this.activeHost, alternateHosts: nextAlts };
          this.onHostRediscovered?.(this.config.host, this.config.port, nextAlts);
        }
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
      this.sendCommand('ping', { client_time: Date.now() }, 3000).catch(() => {
        // Heartbeat failed (network likely switched) — fail over immediately
        if (!this.manualDisconnect) {
          this.openSocket();
        }
      });
    };
    pingOnce();
    this.heartbeatTimer = window.setInterval(pingOnce, 4000);
  }

  private clearHeartbeat() {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers() {
    this.clearHeartbeat();
    if (this.connectTimeoutTimer !== null) {
      window.clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(immediateFailover = false) {
    this.reconnectAttempt += 1;
    const candidates = this.getCandidates();
    if (candidates.length > 1) {
      this.candidateIndex = (this.candidateIndex + 1) % candidates.length;
    }

    // Fast failover across alternate hosts (LAN <-> Tailscale/Remote), then short 1s..4s polling
    const stillTryingOtherRoutes = candidates.length > 1 && this.candidateIndex !== 0;
    const delayMs =
      stillTryingOtherRoutes || immediateFailover
        ? 350
        : Math.min(4000, 900 + Math.min(this.reconnectAttempt, 5) * 600);

    this.setState('reconnecting');
    this.reconnectTimer = window.setTimeout(async () => {
      if (this.manualDisconnect) return;
      // Periodically probe UDP LAN discovery so switching Wi-Fi or DHCP IP changes heal automatically
      if (this.config && (this.reconnectAttempt % 2 === 0)) {
        const found = await discoverLaptopsOnLan(750);
        const match = found.find(
          (d) => d.hostname && this.config && d.hostname.toLowerCase() === this.config.laptopName.toLowerCase()
        );
        if (match && this.config) {
          const discoveredHosts = [match.lan_ip, match.tailscale_ip].filter(Boolean) as string[];
          const merged = mergeCandidateHosts(match.lan_ip || this.config.host, [
            ...discoveredHosts,
            this.config.host,
            ...(this.config.alternateHosts || []),
          ]);
          const nextPrimary = match.lan_ip || this.config.host;
          if (nextPrimary !== this.config.host || merged.length !== (this.config.alternateHosts || []).length) {
            this.config = {
              ...this.config,
              host: nextPrimary,
              port: match.port || this.config.port,
              alternateHosts: merged,
            };
            this.candidateIndex = 0;
            this.onHostRediscovered?.(this.config.host, this.config.port, merged);
          }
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
  endpoints?: {
    lan_ip?: string | null;
    tailscale_ip?: string | null;
    wireguard_ip?: string | null;
    lan_ips?: string[];
    public_host?: string | null;
  };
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
