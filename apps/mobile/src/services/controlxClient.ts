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

export interface ConnectionEndpoint {
  host: string;
  port: number;
  useTls: boolean;
  mode?: 'local' | 'remote';
}

export interface AgentEndpointsInfo {
  lan_ip?: string | null;
  tailscale_ip?: string | null;
  wireguard_ip?: string | null;
  lan_ips?: string[];
  public_url?: string | null;
  public_host?: string | null;
  port?: number;
  use_tls?: boolean;
}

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

export function isPrivateLanHost(host: string): boolean {
  const clean = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return false;
  if (clean === 'localhost' || clean === '127.0.0.1' || clean.endsWith('.local')) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  const m172 = clean.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function formatEndpointSpec(ep: ConnectionEndpoint): string {
  const cleanHost = ep.host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const scheme = ep.useTls ? 'https' : 'http';
  const defaultPort = ep.useTls ? 443 : 80;
  return ep.port === defaultPort ? `${scheme}://${cleanHost}` : `${scheme}://${cleanHost}:${ep.port}`;
}

export function parseEndpointSpec(
  raw: string,
  fallbackPort = 8765,
  fallbackTls = false
): ConnectionEndpoint | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.trim();
      if (!host) return null;
      const useTls = parsed.protocol === 'https:';
      const port = parsed.port ? Number(parsed.port) : useTls ? 443 : 80;
      return {
        host,
        port: Number.isFinite(port) && port > 0 ? port : fallbackPort,
        useTls,
        mode: isPrivateLanHost(host) ? 'local' : 'remote',
      };
    } catch {
      return null;
    }
  }

  const noSlash = trimmed.replace(/\/+$/, '');
  const hostPortMatch = noSlash.match(/^([^:/\s]+):(\d{2,5})$/);
  if (hostPortMatch) {
    const host = hostPortMatch[1].trim();
    const port = Number(hostPortMatch[2]);
    if (!host || !Number.isFinite(port) || port <= 0) return null;
    return {
      host,
      port,
      useTls: port === 443 ? true : fallbackTls,
      mode: isPrivateLanHost(host) ? 'local' : 'remote',
    };
  }

  if (noSlash === '127.0.0.1' || noSlash === 'localhost') {
    return null;
  }

  return {
    host: noSlash,
    port: fallbackPort,
    useTls: fallbackTls,
    mode: isPrivateLanHost(noSlash) ? 'local' : 'remote',
  };
}

function endpointKey(ep: ConnectionEndpoint): string {
  return `${ep.useTls ? 's' : 'p'}://${ep.host.toLowerCase()}:${ep.port}`;
}

export function mergeCandidateHosts(
  primary: string,
  extras: Array<string | null | undefined> = [],
  primaryPort = 8765,
  primaryTls = false
): string[] {
  const seen = new Set<string>();
  const primaryEp = parseEndpointSpec(primary, primaryPort, primaryTls);
  if (primaryEp) {
    seen.add(endpointKey(primaryEp));
  } else if (primary.trim()) {
    seen.add(primary.trim().toLowerCase());
  }

  const out: string[] = [];
  for (const raw of extras) {
    const val = (raw || '').trim();
    if (!val || val === '127.0.0.1' || val === 'localhost') continue;
    const ep = parseEndpointSpec(val, primaryPort, primaryTls);
    if (!ep || ep.host === '127.0.0.1' || ep.host === 'localhost') continue;
    const key = endpointKey(ep);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(/^https?:\/\//i.test(val) || /:\d{2,5}$/.test(val) ? formatEndpointSpec(ep) : ep.host);
  }
  return out;
}

export function collectEndpointsList(
  primary: ConnectionEndpoint,
  extras: Array<string | null | undefined> = []
): ConnectionEndpoint[] {
  const seen = new Set<string>();
  const out: ConnectionEndpoint[] = [];

  const push = (ep: ConnectionEndpoint | null) => {
    if (!ep || !ep.host || ep.host === '127.0.0.1' || ep.host === 'localhost') return;
    const key = endpointKey(ep);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(ep);
  };

  push(primary);
  for (const raw of extras) {
    if (!raw) continue;
    push(parseEndpointSpec(raw, primary.port, primary.useTls));
  }
  return out;
}

export function endpointsFromAgentInfo(
  info: AgentEndpointsInfo | undefined,
  fallbackPort = 8765,
  fallbackTls = false
): string[] {
  if (!info) return [];
  const port = info.port || fallbackPort;
  const tls = info.use_tls ?? fallbackTls;
  const out: string[] = [];
  if (info.public_url) out.push(info.public_url);
  if (info.public_host) {
    out.push(/^https?:\/\//i.test(info.public_host) ? info.public_host : `https://${info.public_host}`);
  }
  if (info.lan_ip) out.push(formatEndpointSpec({ host: info.lan_ip, port, useTls: tls }));
  if (info.tailscale_ip) out.push(formatEndpointSpec({ host: info.tailscale_ip, port, useTls: tls }));
  if (info.wireguard_ip) out.push(formatEndpointSpec({ host: info.wireguard_ip, port, useTls: tls }));
  for (const ip of info.lan_ips || []) {
    if (ip) out.push(formatEndpointSpec({ host: ip, port, useTls: tls }));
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
    public_url?: string | null;
    mac_address?: string | null;
    remote_ready: boolean;
  };
  tunnel?: {
    status: string;
    public_url?: string | null;
    error?: string | null;
    provider?: string;
    binary_installed?: boolean;
  } | null;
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

export interface ConfirmPairingResult {
  token: string;
  token_id: string;
  device_name: string;
  expires_at: string;
  permissions: DevicePermissions;
  laptop_name: string;
  network_mode: 'local' | 'tailscale' | 'wireguard' | 'remote';
  endpoints?: AgentEndpointsInfo;
}

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function buildHttpBase(host: string, port: number, useTls: boolean): string {
  const ep = parseEndpointSpec(host, port, useTls);
  if (ep) {
    const defaultPort = ep.useTls ? 443 : 80;
    const proto = ep.useTls ? 'https' : 'http';
    return ep.port === defaultPort ? `${proto}://${ep.host}` : `${proto}://${ep.host}:${ep.port}`;
  }
  const cleanHost = host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const proto = useTls ? 'https' : 'http';
  const defaultPort = useTls ? 443 : 80;
  return port === defaultPort ? `${proto}://${cleanHost}` : `${proto}://${cleanHost}:${port}`;
}

export function buildWsUrl(host: string, port: number, useTls: boolean, token: string): string {
  const ep = parseEndpointSpec(host, port, useTls);
  const resolvedHost = ep ? ep.host : host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const resolvedPort = ep ? ep.port : port;
  const resolvedTls = ep ? ep.useTls : useTls;
  const proto = resolvedTls ? 'wss' : 'ws';
  const defaultPort = resolvedTls ? 443 : 80;
  const authority = resolvedPort === defaultPort ? resolvedHost : `${resolvedHost}:${resolvedPort}`;
  return `${proto}://${authority}/ws?token=${encodeURIComponent(token)}`;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 2500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, cache: 'no-store' });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeHealth(ep: ConnectionEndpoint, timeoutMs = 2200): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`${buildHttpBase(ep.host, ep.port, ep.useTls)}/api/v1/health`, {}, timeoutMs);
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return Boolean(data && data.status === 'ok' && data.service === 'controlx-agent');
  } catch {
    return false;
  }
}

export async function findReachableEndpoint(
  endpoints: ConnectionEndpoint[],
  timeoutMs = 2500
): Promise<ConnectionEndpoint | null> {
  if (endpoints.length === 0) return null;
  if (endpoints.length === 1) {
    const ok = await probeHealth(endpoints[0], timeoutMs);
    return ok ? endpoints[0] : null;
  }

  return new Promise((resolve) => {
    let settled = false;
    let remaining = endpoints.length;

    for (const ep of endpoints) {
      probeHealth(ep, timeoutMs)
        .then((ok) => {
          if (settled) return;
          if (ok) {
            settled = true;
            resolve(ep);
          } else {
            remaining -= 1;
            if (remaining <= 0) {
              settled = true;
              resolve(null);
            }
          }
        })
        .catch(() => {
          if (settled) return;
          remaining -= 1;
          if (remaining <= 0) {
            settled = true;
            resolve(null);
          }
        });
    }
  });
}

export type VerifyTokenResult =
  | { status: 'valid'; laptopName?: string; endpoints?: AgentEndpointsInfo }
  | { status: 'unauthorized' }
  | { status: 'unreachable' };

export async function verifyStoredToken(
  ep: ConnectionEndpoint,
  token: string,
  timeoutMs = 3000
): Promise<VerifyTokenResult> {
  try {
    const res = await fetchWithTimeout(
      `${buildHttpBase(ep.host, ep.port, ep.useTls)}/api/v1/auth/verify`,
      { headers: { Authorization: `Bearer ${token}` } },
      timeoutMs
    );
    if (res.status === 401 || res.status === 403) {
      return { status: 'unauthorized' };
    }
    if (!res.ok) {
      return { status: 'unreachable' };
    }
    const data = await res.json().catch(() => ({}));
    return {
      status: 'valid',
      laptopName: typeof data.laptop_name === 'string' ? data.laptop_name : undefined,
      endpoints: data.endpoints,
    };
  } catch {
    return { status: 'unreachable' };
  }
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
  private activeEndpoint: ConnectionEndpoint | null = null;
  private lastWorkingEndpoint: ConnectionEndpoint | null = null;
  private manualDisconnect = false;
  private connectEpoch = 0;
  private lastConnectStartedAt = 0;
  private clockOffsetMs = 0;
  private probing = false;

  private pending = new Map<
    string,
    { resolve: (data: unknown) => void; reject: (err: Error) => void; timer: number }
  >();

  public onStateChange: ((state: ConnectionState) => void) | null = null;
  public onSessionReady: ((data: SessionReadyData) => void) | null = null;
  public onLatencyUpdate: ((latencyMs: number) => void) | null = null;
  public onServerEvent: ((event: string, data: unknown) => void) | null = null;
  public onError: ((message: string) => void) | null = null;
  public onAuthRejected: ((message: string) => void) | null = null;
  public onHostRediscovered:
    | ((newHost: string, newPort: number, newUseTls: boolean, alternates?: string[]) => void)
    | null = null;

  private setState(next: ConnectionState) {
    this.state = next;
    this.onStateChange?.(next);
  }

  public getState(): ConnectionState {
    return this.state;
  }

  private getCandidateEndpoints(): ConnectionEndpoint[] {
    if (!this.config) return [];
    const primary: ConnectionEndpoint = {
      host: this.config.host.trim(),
      port: this.config.port,
      useTls: this.config.useTls,
      mode: this.config.networkPreference,
    };
    const list = collectEndpointsList(primary, this.config.alternateHosts || []);
    if (this.lastWorkingEndpoint) {
      const key = endpointKey(this.lastWorkingEndpoint);
      const idx = list.findIndex((e) => endpointKey(e) === key);
      if (idx > 0) {
        const [found] = list.splice(idx, 1);
        list.unshift(found);
      }
    }
    return list;
  }

  public updateConfig(config: StoredConnectionConfig) {
    this.config = config;
  }

  public connect(config: StoredConnectionConfig) {
    this.config = config;
    this.manualDisconnect = false;
    this.reconnectAttempt = 0;
    this.candidateIndex = 0;
    this.lastWorkingEndpoint = null;
    this.reconnectNow();
  }

  public reconnectNow() {
    if (!this.config) return;
    this.manualDisconnect = false;
    this.reconnectAttempt = 0;
    this.candidateIndex = 0;
    this.clearTimers();
    this.connectEpoch += 1;
    const epoch = this.connectEpoch;
    this.setState('connecting');
    void this.smartConnect(epoch);
  }

  public ensureConnected() {
    if (!this.config || this.manualDisconnect) return;

    const ws = this.ws;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      if (this.probing && Date.now() - this.lastConnectStartedAt < 2500) {
        return;
      }
      this.reconnectNow();
      return;
    }

    if (ws.readyState === WebSocket.CONNECTING) {
      // Avoid killing a brand-new handshake when visibilitychange + focus + online fire together
      if (Date.now() - this.lastConnectStartedAt < 2500) {
        return;
      }
      this.reconnectNow();
      return;
    }

    if (ws.readyState === WebSocket.OPEN) {
      if (!this.sessionId) {
        if (Date.now() - this.lastConnectStartedAt > 3000) {
          this.reconnectNow();
        }
        return;
      }
      const epoch = this.connectEpoch;
      this.sendCommand('ping', { client_time: Date.now() }, 2500).catch(() => {
        if (!this.manualDisconnect && epoch === this.connectEpoch) {
          this.scheduleReconnect(true);
        }
      });
    }
  }

  public disconnect() {
    this.manualDisconnect = true;
    this.connectEpoch += 1;
    this.probing = false;
    this.clearTimers();
    this.rejectAllPending('Disconnected');
    this.closeCurrentSocket();
    this.sessionId = null;
    this.setState('disconnected');
  }

  private closeCurrentSocket() {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.onopen = null;
        old.onmessage = null;
        old.onclose = null;
        old.onerror = null;
        old.close(1000, 'replaced');
      } catch {
        // ignore
      }
    }
  }

  private async smartConnect(epoch: number) {
    if (this.manualDisconnect || !this.config || epoch !== this.connectEpoch) return;

    this.probing = true;
    this.lastConnectStartedAt = Date.now();
    this.setState(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    const candidates = this.getCandidateEndpoints();
    if (candidates.length === 0) {
      this.probing = false;
      return;
    }

    // 1. Race HTTP /health across all stored routes (LAN, tunnel, Tailscale) in parallel
    const reachable = await findReachableEndpoint(candidates, 2200);
    if (epoch !== this.connectEpoch || this.manualDisconnect || !this.config) return;

    if (reachable) {
      this.probing = false;
      this.openSocket(reachable, epoch);
      return;
    }

    // 2. No saved route answered — probe local Wi-Fi UDP discovery to heal DHCP IP changes
    const found = await discoverLaptopsOnLan(1200);
    if (epoch !== this.connectEpoch || this.manualDisconnect || !this.config) return;

    if (found.length > 0) {
      for (const d of found) {
        const ep: ConnectionEndpoint | null = d.lan_ip
          ? { host: d.lan_ip, port: d.port || this.config.port, useTls: Boolean(d.use_tls), mode: 'local' }
          : null;
        if (!ep) continue;

        const nameMatch =
          Boolean(d.hostname && this.config.laptopName) &&
          d.hostname.toLowerCase() === this.config.laptopName.toLowerCase();

        let matched = nameMatch;
        let extraUrls: string[] = [];
        if (!matched) {
          const check = await verifyStoredToken(ep, this.config.token, 2000);
          if (epoch !== this.connectEpoch || this.manualDisconnect || !this.config) return;
          if (check.status === 'valid') {
            matched = true;
            extraUrls = endpointsFromAgentInfo(check.endpoints, ep.port, ep.useTls);
          }
        }

        if (matched) {
          const discoveredExtras = [
            d.public_url,
            d.tailscale_ip ? formatEndpointSpec({ host: d.tailscale_ip, port: ep.port, useTls: ep.useTls }) : null,
            d.wireguard_ip ? formatEndpointSpec({ host: d.wireguard_ip, port: ep.port, useTls: ep.useTls }) : null,
            ...(d.lan_ips || []).map((ip) => formatEndpointSpec({ host: ip, port: ep.port, useTls: ep.useTls })),
            ...extraUrls,
            formatEndpointSpec({ host: this.config.host, port: this.config.port, useTls: this.config.useTls }),
            ...(this.config.alternateHosts || []),
          ];
          const merged = mergeCandidateHosts(
            formatEndpointSpec(ep),
            discoveredExtras,
            ep.port,
            ep.useTls
          );
          this.config = {
            ...this.config,
            host: ep.host,
            port: ep.port,
            useTls: ep.useTls,
            laptopName: d.hostname || this.config.laptopName,
            alternateHosts: merged,
          };
          this.lastWorkingEndpoint = ep;
          this.onHostRediscovered?.(ep.host, ep.port, ep.useTls, merged);
          this.probing = false;
          this.openSocket(ep, epoch);
          return;
        }
      }
    }

    // 3. Fallback: try next stored candidate via WebSocket directly (handles environments where fetch is blocked)
    this.probing = false;
    const target = candidates[this.candidateIndex % candidates.length];
    this.openSocket(target, epoch);
  }

  private openSocket(endpoint: ConnectionEndpoint, epoch: number) {
    if (!this.config || this.manualDisconnect || epoch !== this.connectEpoch) return;

    this.clearTimers();
    this.closeCurrentSocket();
    this.activeEndpoint = endpoint;
    this.lastConnectStartedAt = Date.now();

    const url = buildWsUrl(endpoint.host, endpoint.port, endpoint.useTls, this.config.token);

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      // Keep handshake timeout armed until session.ready arrives (not just ws.onopen)
      this.connectTimeoutTimer = window.setTimeout(() => {
        if (epoch !== this.connectEpoch || this.ws !== ws) return;
        if (!this.sessionId) {
          this.closeCurrentSocket();
          if (!this.manualDisconnect) {
            this.scheduleReconnect(true);
          }
        }
      }, 4500);

      ws.onopen = () => {
        if (epoch !== this.connectEpoch || this.ws !== ws) return;
        // Wait for session.ready before clearing connectTimeoutTimer
      };

      ws.onmessage = (event) => {
        if (epoch !== this.connectEpoch || this.ws !== ws) return;
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          this.handleMessage(msg, epoch);
        } catch {
          // ignore malformed frame
        }
      };

      ws.onclose = (evt) => {
        if (epoch !== this.connectEpoch || this.ws !== ws) return;
        this.ws = null;
        if (this.connectTimeoutTimer !== null) {
          window.clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        this.clearHeartbeat();
        this.rejectAllPending('Connection closed');
        const hadSession = Boolean(this.sessionId);
        this.sessionId = null;

        if (evt.code === 4001 || evt.code === 4003) {
          this.handleAuthRejected();
          return;
        }

        // On WebSocket close 1006 before session.ready, verify whether the token was revoked/expired
        if (!hadSession && evt.code === 1006 && this.config && !this.manualDisconnect) {
          const cfg = this.config;
          void verifyStoredToken(endpoint, cfg.token, 2500).then((res) => {
            if (epoch !== this.connectEpoch || this.manualDisconnect) return;
            if (res.status === 'unauthorized') {
              this.handleAuthRejected();
              return;
            }
            if (res.status === 'valid' && res.endpoints && this.config) {
              const extras = endpointsFromAgentInfo(res.endpoints, endpoint.port, endpoint.useTls);
              const merged = mergeCandidateHosts(
                formatEndpointSpec(endpoint),
                [...(this.config.alternateHosts || []), ...extras],
                endpoint.port,
                endpoint.useTls
              );
              this.config = { ...this.config, alternateHosts: merged };
              this.onHostRediscovered?.(endpoint.host, endpoint.port, endpoint.useTls, merged);
            }
            this.scheduleReconnect(false);
          });
          return;
        }

        if (!this.manualDisconnect) {
          this.scheduleReconnect(false);
        } else {
          this.setState('disconnected');
        }
      };

      ws.onerror = () => {
        // onclose or timeout handles failover
      };
    } catch {
      this.scheduleReconnect(true);
    }
  }

  private handleAuthRejected() {
    this.manualDisconnect = true;
    this.connectEpoch += 1;
    this.probing = false;
    this.clearTimers();
    this.setState('disconnected');
    const msg = "This phone's session expired or was removed on the laptop. Tap Scan QR to re-pair.";
    this.onAuthRejected?.(msg);
    this.onError?.(msg);
  }

  private handleMessage(msg: ServerMessage, epoch: number) {
    if (typeof msg.server_time === 'number' && Number.isFinite(msg.server_time)) {
      this.clockOffsetMs = msg.server_time - Date.now();
    }

    if (msg.kind === 'event') {
      if (msg.event === 'session.ready') {
        if (this.connectTimeoutTimer !== null) {
          window.clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        const ready = msg.data as SessionReadyData;
        this.sessionId = ready.session_id;
        this.reconnectAttempt = 0;
        this.candidateIndex = 0;
        const active = this.activeEndpoint;
        if (active) {
          this.lastWorkingEndpoint = active;
          if (
            this.config &&
            (active.host !== this.config.host ||
              active.port !== this.config.port ||
              active.useTls !== this.config.useTls)
          ) {
            const oldSpec = formatEndpointSpec({
              host: this.config.host,
              port: this.config.port,
              useTls: this.config.useTls,
            });
            const nextAlts = mergeCandidateHosts(
              formatEndpointSpec(active),
              [oldSpec, ...(this.config.alternateHosts || [])],
              active.port,
              active.useTls
            );
            this.config = {
              ...this.config,
              host: active.host,
              port: active.port,
              useTls: active.useTls,
              networkPreference: active.mode || this.config.networkPreference,
              alternateHosts: nextAlts,
            };
            this.onHostRediscovered?.(active.host, active.port, active.useTls, nextAlts);
          }
        }
        this.setState('connected');
        this.startHeartbeat(epoch);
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

  private startHeartbeat(epoch: number) {
    this.clearHeartbeat();
    const pingOnce = () => {
      if (this.state !== 'connected' || epoch !== this.connectEpoch) return;
      this.sendCommand('ping', { client_time: Date.now() }, 3000).catch(() => {
        if (!this.manualDisconnect && epoch === this.connectEpoch) {
          this.scheduleReconnect(true);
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
    if (this.manualDisconnect || !this.config) return;
    this.clearTimers();
    this.connectEpoch += 1;
    const epoch = this.connectEpoch;
    this.reconnectAttempt += 1;
    const candidates = this.getCandidateEndpoints();
    if (candidates.length > 1) {
      this.candidateIndex = (this.candidateIndex + 1) % candidates.length;
    }

    const stillTryingOtherRoutes = candidates.length > 1 && this.candidateIndex !== 0;
    const delayMs =
      stillTryingOtherRoutes || immediateFailover
        ? 400
        : Math.min(5000, 1500 + Math.min(this.reconnectAttempt, 5) * 700);

    this.setState('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      if (this.manualDisconnect || epoch !== this.connectEpoch) return;
      void this.smartConnect(epoch);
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
        timestamp: Math.round(Date.now() + this.clockOffsetMs),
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
      timestamp: Math.round(Date.now() + this.clockOffsetMs),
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
  const res = await fetchWithTimeout(`${buildHttpBase(host, port, useTls)}/api/v1/diagnostics`, {}, 3500);
  if (!res.ok) throw new Error(`Agent unreachable (HTTP ${res.status})`);
  return res.json();
}

export async function confirmPairing(
  host: string,
  port: number,
  useTls: boolean,
  pin: string,
  deviceName: string,
  timeoutMs = 5000
): Promise<ConfirmPairingResult> {
  const res = await fetchWithTimeout(
    `${buildHttpBase(host, port, useTls)}/api/v1/pair/confirm`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin, device_name: deviceName, device_type: 'android' }),
    },
    timeoutMs
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Pairing failed (HTTP ${res.status})`);
  }
  return data;
}

export async function confirmPairingWithFailover(
  candidates: ConnectionEndpoint[],
  pin: string,
  deviceName: string
): Promise<{ response: ConfirmPairingResult; endpoint: ConnectionEndpoint }> {
  const unique = collectEndpointsList(candidates[0], candidates.slice(1).map(formatEndpointSpec));
  if (unique.length === 0) {
    throw new Error('No laptop address found in QR code.');
  }

  // Race reachability across LAN + Remote/Tunnel/Tailscale simultaneously
  const ordered: ConnectionEndpoint[] = [];
  const winner = await findReachableEndpoint(unique, 2500);
  if (winner) {
    ordered.push(winner);
    for (const ep of unique) {
      if (endpointKey(ep) !== endpointKey(winner)) ordered.push(ep);
    }
  } else {
    ordered.push(...unique);
  }

  let lastErr: Error | null = null;
  for (const ep of ordered) {
    try {
      const response = await confirmPairing(ep.host, ep.port, ep.useTls, pin, deviceName, 4000);
      return { response, endpoint: ep };
    } catch (err) {
      const e = err instanceof Error ? err : new Error('Connection failed');
      // If the server explicitly rejected the PIN or rate-limited, don't retry other endpoints with the same PIN
      if (/INVALID_PIN|PIN_EXPIRED|PIN_LOCKED|RATE_LIMITED/i.test(e.message)) {
        throw e;
      }
      lastErr = e;
    }
  }

  const allPrivateLan = unique.every((ep) => isPrivateLanHost(ep.host));
  if (allPrivateLan) {
    throw new Error(
      `Cannot reach your laptop at ${unique[0].host}. If your phone is on mobile data (4G/5G), either connect both devices to the same Wi-Fi, or turn on "Mobile Data (4G/5G) Access" on the Click-It Laptop QR Hub and re-scan.`
    );
  }
  throw lastErr || new Error('Could not reach your laptop on any saved route.');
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
