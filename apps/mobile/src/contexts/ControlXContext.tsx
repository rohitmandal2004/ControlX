import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CommandType, DevicePermissions, SystemTelemetry } from '../../../../shared/protocol/types';
import {
  ConnectionState,
  ControlXClient,
  endpointsFromAgentInfo,
  fetchDiagnostics,
  formatEndpointSpec,
  mergeCandidateHosts,
  SessionReadyData,
  StoredConnectionConfig,
} from '../services/controlxClient';

export type ScreenId =
  | 'welcome'
  | 'pair'
  | 'dashboard'
  | 'touchpad'
  | 'keyboard'
  | 'media'
  | 'share'
  | 'system'
  | 'presentation'
  | 'screen'
  | 'settings';

export interface TouchpadPreferences {
  sensitivity: number;
  acceleration: boolean;
  haptics: boolean;
  naturalScroll: boolean;
  keepAwake: boolean;
  autoClipboardSync: boolean;
}

export interface QrPairingPrefill {
  host?: string;
  port?: number;
  pin?: string;
  useTls?: boolean;
  mode?: 'local' | 'remote';
  alternateHosts?: string[];
}

export interface SavedLaptopProfile {
  id: string;
  config: StoredConnectionConfig;
  os?: string;
  lastConnectedAt: number;
}

const STORAGE_CONN_KEY = 'controlx.connection.v1';
const STORAGE_LAPTOPS_KEY = 'controlx.saved_laptops.v1';
const STORAGE_PREFS_KEY = 'controlx.touchpad_prefs.v2';

const DEFAULT_PREFS: TouchpadPreferences = {
  sensitivity: 1.5,
  acceleration: true,
  haptics: true,
  naturalScroll: false,
  keepAwake: true,
  autoClipboardSync: false,
};

function consumeQrPrefillFromUrl(): QrPairingPrefill | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const pin = params.get('pin')?.replace(/\D/g, '').slice(0, 6);
  const host = params.get('host')?.trim();
  const portRaw = params.get('port');
  const tlsRaw = params.get('tls');
  const modeRaw = params.get('mode');
  const remoteRaw = params.get('remote')?.trim();
  const lanRaw = params.get('lan')?.trim();

  if (!pin && !host) return null;

  // Immediately scrub sensitive PIN from browser address bar & history
  try {
    const cleanUrl = `${window.location.origin}${window.location.pathname}`;
    window.history.replaceState({}, document.title, cleanUrl);
  } catch {
    // ignore
  }

  const alternateHosts = [remoteRaw, lanRaw].filter((v): v is string => Boolean(v && v !== host));

  return {
    host: host || undefined,
    port: portRaw && !Number.isNaN(Number(portRaw)) ? Number(portRaw) : undefined,
    pin: pin || undefined,
    useTls: tlsRaw === '1' ? true : tlsRaw === '0' ? false : undefined,
    mode: modeRaw === 'remote' ? 'remote' : modeRaw === 'local' ? 'local' : undefined,
    alternateHosts: alternateHosts.length > 0 ? alternateHosts : undefined,
  };
}

interface ControlXContextValue {
  screen: ScreenId;
  setScreen: (s: ScreenId) => void;
  qrPrefill: QrPairingPrefill | null;
  applyQrPrefill: (prefill: QrPairingPrefill) => void;
  clearQrPrefill: () => void;
  connectionConfig: StoredConnectionConfig | null;
  savedLaptops: SavedLaptopProfile[];
  isMacHost: boolean;
  connectionState: ConnectionState;
  latencyMs: number | null;
  session: SessionReadyData | null;
  telemetry: SystemTelemetry | null;
  lastError: string | null;
  authRejected: boolean;
  clearError: () => void;
  liveLaptopClipboard: string | null;
  touchpadPrefs: TouchpadPreferences;
  updateTouchpadPrefs: (patch: Partial<TouchpadPreferences>) => void;
  saveAndConnect: (cfg: StoredConnectionConfig) => void;
  reconnect: () => void;
  switchLaptop: (id: string) => void;
  removeSavedLaptop: (id: string) => void;
  addBackupHost: (host: string) => void;
  removeBackupHost: (host: string) => void;
  disconnect: () => void;
  forgetDevice: () => void;
  sendCommand: <T = unknown>(type: CommandType, payload?: Record<string, unknown>) => Promise<T>;
  sendFast: (type: CommandType, payload: Record<string, unknown>) => void;
  refreshTelemetry: () => Promise<void>;
  permissions: DevicePermissions | null;
}

const ControlXContext = createContext<ControlXContextValue | null>(null);

function loadStoredConfig(): StoredConnectionConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_CONN_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredConnectionConfig;
  } catch {
    return null;
  }
}

function makeLaptopId(cfg: StoredConnectionConfig): string {
  return `${cfg.tokenId || cfg.laptopName || cfg.host}:${cfg.port}`;
}

function loadSavedLaptops(): SavedLaptopProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_LAPTOPS_KEY);
    const list: SavedLaptopProfile[] = raw ? JSON.parse(raw) : [];
    const active = loadStoredConfig();
    if (active && list.length === 0) {
      const seeded: SavedLaptopProfile[] = [
        { id: makeLaptopId(active), config: active, lastConnectedAt: Date.now() },
      ];
      localStorage.setItem(STORAGE_LAPTOPS_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return list;
  } catch {
    return [];
  }
}

function persistSavedLaptop(
  prev: SavedLaptopProfile[],
  cfg: StoredConnectionConfig,
  os?: string
): SavedLaptopProfile[] {
  const id = makeLaptopId(cfg);
  const existing = prev.find((l) => l.id === id || (cfg.laptopName && l.config.laptopName === cfg.laptopName));
  const merged: SavedLaptopProfile = {
    id: existing?.id || id,
    config: cfg,
    os: os || existing?.os,
    lastConnectedAt: Date.now(),
  };
  const next = [merged, ...prev.filter((l) => l.id !== merged.id)].slice(0, 8);
  try {
    localStorage.setItem(STORAGE_LAPTOPS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function loadPrefs(): TouchpadPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    // Migrate v1 user prefs while resetting naturalScroll to corrected standard direction
    const legacy = localStorage.getItem('controlx.touchpad_prefs.v1');
    if (legacy) {
      const parsed = JSON.parse(legacy);
      const migrated: TouchpadPreferences = { ...DEFAULT_PREFS, ...parsed, naturalScroll: false };
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(migrated));
      return migrated;
    }
    return DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export const ControlXProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const clientRef = useRef<ControlXClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = new ControlXClient();
  }

  const [qrPrefill, setQrPrefill] = useState<QrPairingPrefill | null>(() => consumeQrPrefillFromUrl());
  const [connectionConfig, setConnectionConfig] = useState<StoredConnectionConfig | null>(() => loadStoredConfig());
  const [savedLaptops, setSavedLaptops] = useState<SavedLaptopProfile[]>(() => loadSavedLaptops());
  const [screen, setScreen] = useState<ScreenId>(() => {
    if (qrPrefill?.pin) return 'pair';
    return loadStoredConfig() ? 'dashboard' : 'welcome';
  });
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [session, setSession] = useState<SessionReadyData | null>(null);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [authRejected, setAuthRejected] = useState(false);
  const [liveLaptopClipboard, setLiveLaptopClipboard] = useState<string | null>(null);
  const [touchpadPrefs, setTouchpadPrefs] = useState<TouchpadPreferences>(() => loadPrefs());

  const refreshTelemetry = useCallback(async () => {
    try {
      const data = await clientRef.current!.sendCommand<SystemTelemetry>('system.info', {});
      setTelemetry(data);
    } catch {
      // ignore if disconnected
    }
  }, []);

  useEffect(() => {
    const client = clientRef.current!;
    client.onStateChange = (st) => {
      setConnectionState(st);
      if (st === 'disconnected') {
        setLatencyMs(null);
      }
    };
    client.onSessionReady = (ready) => {
      setSession(ready);
      setLastError(null);
      setAuthRejected(false);
      client
        .sendCommand<SystemTelemetry>('system.info', {})
        .then((t) => {
          setTelemetry(t);
          const cur = loadStoredConfig();
          if (cur) {
            const withName = t.hostname && !cur.laptopName ? { ...cur, laptopName: t.hostname } : cur;
            setSavedLaptops((prev) => persistSavedLaptop(prev, withName, t.os));
          }
        })
        .catch(() => {});

      // Harvest all active laptop interfaces (LAN + Tunnel + Tailscale + WireGuard) for cross-network failover
      const current = loadStoredConfig();
      if (current) {
        fetchDiagnostics(current.host, current.port, current.useTls)
          .then((diag) => {
            const extras = [
              diag.interfaces.public_url,
              ...endpointsFromAgentInfo(
                {
                  lan_ip: diag.interfaces.primary_lan_ip,
                  tailscale_ip: diag.interfaces.primary_tailscale_ip,
                  wireguard_ip: diag.interfaces.primary_wireguard_ip,
                  lan_ips: diag.interfaces.lan_ips,
                  public_url: diag.interfaces.public_url,
                  port: diag.port,
                  use_tls: current.useTls,
                },
                diag.port,
                current.useTls
              ),
            ];
            const discoveredMac = diag.interfaces.mac_address || null;
            setConnectionConfig((prev) => {
              if (!prev) return prev;
              const primarySpec = formatEndpointSpec({
                host: prev.host,
                port: prev.port,
                useTls: prev.useTls,
              });
              const merged = mergeCandidateHosts(
                primarySpec,
                [...(prev.alternateHosts || []), ...extras],
                prev.port,
                prev.useTls
              );
              const nextMac = discoveredMac || prev.macAddress || null;
              if (
                JSON.stringify(merged) === JSON.stringify(prev.alternateHosts || []) &&
                nextMac === (prev.macAddress || null)
              ) {
                return prev;
              }
              const updated = { ...prev, alternateHosts: merged, macAddress: nextMac };
              localStorage.setItem(STORAGE_CONN_KEY, JSON.stringify(updated));
              setSavedLaptops((list) => persistSavedLaptop(list, updated));
              client.updateConfig(updated);
              return updated;
            });
          })
          .catch(() => {});
      }
    };
    client.onLatencyUpdate = (ms) => setLatencyMs(ms);
    client.onServerEvent = (event, data) => {
      if (event === 'clipboard.changed' && data && typeof (data as { text?: unknown }).text === 'string') {
        const txt = (data as { text: string }).text;
        setLiveLaptopClipboard(txt);
        try {
          if (document.visibilityState === 'visible' && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(txt).catch(() => {});
          }
        } catch {
          // ignore browser clipboard permission error
        }
      }
    };
    client.onError = (msg) => setLastError(msg);
    client.onAuthRejected = (msg) => {
      setAuthRejected(true);
      setLastError(msg);
    };
    client.onHostRediscovered = (newHost, newPort, newUseTls, alternates) => {
      setConnectionConfig((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          host: newHost,
          port: newPort,
          useTls: newUseTls,
          alternateHosts: alternates ?? prev.alternateHosts,
        };
        localStorage.setItem(STORAGE_CONN_KEY, JSON.stringify(updated));
        setSavedLaptops((list) => persistSavedLaptop(list, updated));
        return updated;
      });
    };

    const existing = loadStoredConfig();
    if (existing) {
      client.connect(existing);
    }

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        client.ensureConnected();
      }
    };
    const handleOnline = () => client.ensureConnected();
    const handleFocus = () => client.ensureConnected();
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);

    const netConn = (navigator as Navigator & { connection?: EventTarget }).connection;
    netConn?.addEventListener?.('change', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);
      netConn?.removeEventListener?.('change', handleOnline);
      client.disconnect();
    };
  }, []);

  // Poll real telemetry every 6 seconds while connected
  useEffect(() => {
    if (connectionState !== 'connected') return;
    const id = window.setInterval(() => {
      refreshTelemetry();
    }, 6000);
    return () => window.clearInterval(id);
  }, [connectionState, refreshTelemetry]);

  // Sync live clipboard watcher preference to laptop agent whenever connected or toggled
  useEffect(() => {
    if (connectionState !== 'connected') return;
    clientRef.current!
      .sendCommand('clipboard.watch', { enabled: Boolean(touchpadPrefs.autoClipboardSync) })
      .catch(() => {});
  }, [connectionState, touchpadPrefs.autoClipboardSync]);

  // Register Android hardware/gesture Back handler so Back navigates cleanly inside ControlX
  useEffect(() => {
    window.__controlxHandleBack = () => {
      if (typeof window.__controlxCloseModal === 'function' && window.__controlxCloseModal()) {
        return true;
      }
      if (screen === 'welcome' || screen === 'dashboard') {
        return false;
      }
      if (screen === 'pair') {
        setScreen(connectionConfig ? 'dashboard' : 'welcome');
        return true;
      }
      setScreen('dashboard');
      return true;
    };
    return () => {
      window.__controlxHandleBack = undefined;
    };
  }, [screen, connectionConfig]);

  const applyQrPrefill = useCallback((prefill: QrPairingPrefill) => setQrPrefill(prefill), []);
  const clearQrPrefill = useCallback(() => setQrPrefill(null), []);

  const saveAndConnect = useCallback((cfg: StoredConnectionConfig) => {
    localStorage.setItem(STORAGE_CONN_KEY, JSON.stringify(cfg));
    setConnectionConfig(cfg);
    setSavedLaptops((prev) => persistSavedLaptop(prev, cfg));
    setQrPrefill(null);
    setLastError(null);
    setAuthRejected(false);
    clientRef.current!.connect(cfg);
    setScreen('dashboard');
  }, []);

  const reconnect = useCallback(() => {
    setLastError(null);
    setAuthRejected(false);
    clientRef.current!.reconnectNow();
  }, []);

  const switchLaptop = useCallback((id: string) => {
    setSavedLaptops((prev) => {
      const target = prev.find((l) => l.id === id);
      if (!target) return prev;
      localStorage.setItem(STORAGE_CONN_KEY, JSON.stringify(target.config));
      setConnectionConfig(target.config);
      setSession(null);
      setTelemetry(null);
      setLastError(null);
      setAuthRejected(false);
      clientRef.current!.connect(target.config);
      setScreen('dashboard');
      return persistSavedLaptop(prev, target.config, target.os);
    });
  }, []);

  const removeSavedLaptop = useCallback((id: string) => {
    setSavedLaptops((prev) => {
      const next = prev.filter((l) => l.id !== id);
      try {
        localStorage.setItem(STORAGE_LAPTOPS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const addBackupHost = useCallback((rawHost: string) => {
    const clean = rawHost.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (!clean) return;
    setConnectionConfig((prev) => {
      if (!prev) return prev;
      const merged = mergeCandidateHosts(prev.host, [...(prev.alternateHosts || []), clean]);
      const updated = { ...prev, alternateHosts: merged };
      localStorage.setItem(STORAGE_CONN_KEY, JSON.stringify(updated));
      clientRef.current!.updateConfig(updated);
      clientRef.current!.ensureConnected();
      return updated;
    });
  }, []);

  const removeBackupHost = useCallback((hostToRemove: string) => {
    setConnectionConfig((prev) => {
      if (!prev) return prev;
      const nextAlts = (prev.alternateHosts || []).filter((h) => h !== hostToRemove);
      const updated = { ...prev, alternateHosts: nextAlts };
      localStorage.setItem(STORAGE_CONN_KEY, JSON.stringify(updated));
      clientRef.current!.updateConfig(updated);
      return updated;
    });
  }, []);

  const disconnect = useCallback(() => {
    clientRef.current!.disconnect();
  }, []);

  const forgetDevice = useCallback(() => {
    clientRef.current!.disconnect();
    localStorage.removeItem(STORAGE_CONN_KEY);
    setConnectionConfig(null);
    setSession(null);
    setTelemetry(null);
    setAuthRejected(false);
    setScreen('pair');
  }, []);

  const updateTouchpadPrefs = useCallback((patch: Partial<TouchpadPreferences>) => {
    setTouchpadPrefs((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const sendCommand = useCallback(<T = unknown>(type: CommandType, payload: Record<string, unknown> = {}) => {
    return clientRef.current!.sendCommand<T>(type, payload);
  }, []);

  const sendFast = useCallback((type: CommandType, payload: Record<string, unknown>) => {
    clientRef.current!.sendFireAndForget(type, payload);
  }, []);

  const isMacHost = useMemo(() => {
    const os = (telemetry?.os || '').toLowerCase();
    return os.includes('darwin') || os.includes('mac');
  }, [telemetry?.os]);

  const value = useMemo<ControlXContextValue>(
    () => ({
      screen,
      setScreen,
      qrPrefill,
      applyQrPrefill,
      clearQrPrefill,
      connectionConfig,
      savedLaptops,
      isMacHost,
      connectionState,
      latencyMs,
      session,
      telemetry,
      lastError,
      authRejected,
      clearError: () => setLastError(null),
      liveLaptopClipboard,
      touchpadPrefs,
      updateTouchpadPrefs,
      saveAndConnect,
      reconnect,
      switchLaptop,
      removeSavedLaptop,
      addBackupHost,
      removeBackupHost,
      disconnect,
      forgetDevice,
      sendCommand,
      sendFast,
      refreshTelemetry,
      permissions: session?.permissions ?? null,
    }),
    [
      screen,
      qrPrefill,
      applyQrPrefill,
      clearQrPrefill,
      connectionConfig,
      savedLaptops,
      isMacHost,
      connectionState,
      latencyMs,
      session,
      telemetry,
      lastError,
      authRejected,
      liveLaptopClipboard,
      touchpadPrefs,
      updateTouchpadPrefs,
      saveAndConnect,
      reconnect,
      switchLaptop,
      removeSavedLaptop,
      addBackupHost,
      removeBackupHost,
      disconnect,
      forgetDevice,
      sendCommand,
      sendFast,
      refreshTelemetry,
    ]
  );

  return <ControlXContext.Provider value={value}>{children}</ControlXContext.Provider>;
};

export function useControlX(): ControlXContextValue {
  const ctx = useContext(ControlXContext);
  if (!ctx) throw new Error('useControlX must be used inside ControlXProvider');
  return ctx;
}
