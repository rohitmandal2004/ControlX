export const PROTOCOL_VERSION = '1.0.0' as const;

export type CommandType =
  | 'ping'
  | 'mouse.move'
  | 'mouse.click'
  | 'mouse.scroll'
  | 'mouse.zoom'
  | 'mouse.drag'
  | 'mouse.position'
  | 'keyboard.text'
  | 'keyboard.key'
  | 'keyboard.shortcut'
  | 'keyboard.macro'
  | 'clipboard.get'
  | 'clipboard.set'
  | 'clipboard.watch'
  | 'media.action'
  | 'media.volume'
  | 'media.brightness'
  | 'media.state'
  | 'system.info'
  | 'system.apps'
  | 'system.windows'
  | 'system.window.switch'
  | 'system.launch'
  | 'system.open_url'
  | 'system.power'
  | 'presentation.action'
  | 'presentation.laser'
  | 'screen.monitors'
  | 'screen.offer'
  | 'screen.ice'
  | 'screen.quality'
  | 'screen.stop'
  | 'screen.input'
  | 'session.emergency_disconnect';

export interface AuthContext {
  token_id: string;
  session_id: string;
}

export interface CommandEnvelope<T extends Record<string, unknown> = Record<string, unknown>> {
  version: typeof PROTOCOL_VERSION;
  request_id: string;
  type: CommandType;
  payload: T;
  timestamp: number;
  auth: AuthContext;
}

export interface AckMessage<T = unknown> {
  kind: 'ack';
  version: typeof PROTOCOL_VERSION;
  request_id: string;
  status: 'ok';
  data?: T;
  server_time: number;
}

export interface ErrorMessage {
  kind: 'error';
  version: typeof PROTOCOL_VERSION;
  request_id: string | null;
  code: string;
  message: string;
  retryable: boolean;
  server_time: number;
}

export interface PongMessage {
  kind: 'pong';
  version: typeof PROTOCOL_VERSION;
  request_id: string;
  client_time: number;
  server_time: number;
}

export interface EventMessage<T = unknown> {
  kind: 'event';
  version: typeof PROTOCOL_VERSION;
  event: string;
  data: T;
  server_time: number;
}

export type ServerMessage = AckMessage | ErrorMessage | PongMessage | EventMessage;

export interface DevicePermissions {
  mouse: boolean;
  keyboard: boolean;
  media: boolean;
  system: boolean;
  power: boolean;
  presentation: boolean;
  screen: boolean;
}

export interface PairedDevice {
  token_id: string;
  device_name: string;
  device_type: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string | null;
  last_ip: string | null;
  revoked: boolean;
  permissions: DevicePermissions;
}

export interface ConnectionHistoryEntry {
  session_id: string;
  token_id: string;
  device_name: string;
  client_ip: string;
  network_mode: 'local' | 'tailscale' | 'wireguard' | 'remote';
  connected_at: string;
  disconnected_at: string | null;
  reason: string | null;
}

export interface SystemTelemetry {
  hostname: string;
  os: string;
  os_release: string;
  cpu_percent: number;
  memory_percent: number;
  memory_used_gb: number;
  memory_total_gb: number;
  battery_percent: number | null;
  battery_plugged: boolean | null;
  battery_secs_left: number | null;
  uptime_seconds: number;
  network_mode: 'local' | 'tailscale' | 'wireguard' | 'remote';
}

export interface MonitorInfo {
  id: number;
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  is_primary: boolean;
}

export interface ApprovedApp {
  id: string;
  name: string;
  category: string;
}

export interface WindowInfo {
  handle: number;
  title: string;
  process_name: string;
  is_active: boolean;
}

export interface RunningAppInfo {
  pid: number;
  name: string;
  cpu_percent: number;
  memory_mb: number;
}
