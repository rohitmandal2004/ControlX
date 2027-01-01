import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  Trash2,
  RefreshCw,
  Wifi,
  History,
  Smartphone,
  Sliders,
} from 'lucide-react';
import { ConnectionHistoryEntry, PairedDevice } from '../../../../shared/protocol/types';
import { useControlX } from '../contexts/ControlXContext';
import {
  AgentDiagnostics,
  fetchConnectionHistory,
  fetchDiagnostics,
  fetchPairedDevices,
  revokePairedDevice,
  triggerEmergencyDisconnect,
} from '../services/controlxClient';

export const SettingsPage: React.FC = () => {
  const {
    connectionConfig,
    touchpadPrefs,
    updateTouchpadPrefs,
    forgetDevice,
    setScreen,
  } = useControlX();

  const [diagnostics, setDiagnostics] = useState<AgentDiagnostics | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [history, setHistory] = useState<ConnectionHistoryEntry[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    if (!connectionConfig) return;
    try {
      const [diag, devs, hist] = await Promise.all([
        fetchDiagnostics(connectionConfig.host, connectionConfig.port, connectionConfig.useTls),
        fetchPairedDevices(connectionConfig),
        fetchConnectionHistory(connectionConfig),
      ]);
      setDiagnostics(diag);
      setDevices(devs);
      setHistory(hist);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to refresh security data');
    }
  }, [connectionConfig]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleRevoke = async (tokenId: string) => {
    if (!connectionConfig) return;
    try {
      await revokePairedDevice(connectionConfig, tokenId);
      if (tokenId === connectionConfig.tokenId) {
        forgetDevice();
      } else {
        setStatusMsg('Device revoked and disconnected.');
        refreshAll();
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Revocation failed');
    }
  };

  const handleEmergencyDisconnect = async (revokeAll: boolean) => {
    if (!connectionConfig) return;
    try {
      await triggerEmergencyDisconnect(connectionConfig, revokeAll, false);
      setStatusMsg(revokeAll ? 'All sessions closed and all devices revoked.' : 'All active sessions disconnected.');
      if (revokeAll) {
        forgetDevice();
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Emergency disconnect failed');
    }
  };

  return (
    <div className="space-y-4">
      {statusMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* Network Diagnostics */}
      <section className="surface-panel space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">
            <Wifi className="h-4 w-4 text-emerald-400" />
            <span>Network Diagnostics</span>
          </div>
          <button type="button" onClick={refreshAll} className="text-emerald-400" aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        {diagnostics ? (
          <div className="font-mono-num space-y-1.5 text-xs text-[#9BA8A2]">
            <div className="flex justify-between">
              <span>Active Mode</span>
              <span className="text-emerald-400 uppercase">{diagnostics.client_network_mode}</span>
            </div>
            <div className="flex justify-between">
              <span>LAN Address</span>
              <span className="text-[#F2F5F3]">{diagnostics.interfaces.primary_lan_ip || 'None'}</span>
            </div>
            <div className="flex justify-between">
              <span>Tailscale Mesh</span>
              <span className="text-[#F2F5F3]">{diagnostics.interfaces.primary_tailscale_ip || 'Not detected'}</span>
            </div>
            <div className="flex justify-between">
              <span>WireGuard VPN</span>
              <span className="text-[#F2F5F3]">{diagnostics.interfaces.primary_wireguard_ip || 'Not detected'}</span>
            </div>
            <div className="flex justify-between">
              <span>WebRTC Screen</span>
              <span className="text-[#F2F5F3]">{diagnostics.webrtc_available ? 'Ready' : 'Unavailable'}</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#64726C]">Connect to your laptop to inspect live network interfaces.</p>
        )}
      </section>

      {/* Touchpad Preferences */}
      <section className="surface-panel space-y-3 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">
          <Sliders className="h-4 w-4 text-emerald-400" />
          <span>Input Preferences</span>
        </div>

        <div>
          <div className="mb-1 flex justify-between text-xs text-[#9BA8A2]">
            <span>Touchpad Sensitivity</span>
            <span className="font-mono-num text-emerald-400">{touchpadPrefs.sensitivity.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            min="0.5"
            max="3.5"
            step="0.1"
            value={touchpadPrefs.sensitivity}
            onChange={(e) => updateTouchpadPrefs({ sensitivity: parseFloat(e.target.value) })}
            className="cx-slider w-full"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs text-[#9BA8A2]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={touchpadPrefs.acceleration}
              onChange={(e) => updateTouchpadPrefs({ acceleration: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            <span>Pointer Acceleration</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={touchpadPrefs.haptics}
              onChange={(e) => updateTouchpadPrefs({ haptics: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            <span>Haptic Feedback</span>
          </label>
        </div>
      </section>

      {/* Paired Devices */}
      <section className="surface-panel space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">
            <Smartphone className="h-4 w-4 text-emerald-400" />
            <span>Paired Devices ({devices.length})</span>
          </div>
          <button
            type="button"
            onClick={() => setScreen('pair')}
            className="text-xs font-semibold text-emerald-400"
          >
            Pair New
          </button>
        </div>

        <div className="space-y-2">
          {devices.map((dev) => (
            <div
              key={dev.token_id}
              className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#181F1C] p-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F2F5F3]">
                  <span className="truncate">{dev.device_name}</span>
                  {dev.token_id === connectionConfig?.tokenId && (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                      This phone
                    </span>
                  )}
                </div>
                <div className="font-mono-num mt-0.5 text-[11px] text-[#9BA8A2]">
                  IP: {dev.last_ip || 'unknown'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRevoke(dev.token_id)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                aria-label={`Revoke ${dev.device_name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Connection History */}
      <section className="surface-panel space-y-3 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">
          <History className="h-4 w-4 text-emerald-400" />
          <span>Connection History</span>
        </div>
        <div className="space-y-2">
          {history.slice(0, 8).map((entry) => (
            <div
              key={entry.session_id}
              className="flex items-center justify-between rounded-lg bg-[#181F1C]/60 px-3 py-2 text-xs"
            >
              <div>
                <div className="font-medium text-[#F2F5F3]">{entry.device_name}</div>
                <div className="font-mono-num text-[10px] text-[#9BA8A2]">
                  {entry.client_ip} · {entry.network_mode}
                </div>
              </div>
              <span className="font-mono-num text-[10px] text-[#64726C]">
                {new Date(entry.connected_at).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Emergency Disconnect */}
      <section className="rounded-2xl border border-red-500/30 bg-red-500/[0.06] p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-red-300 uppercase">
          <ShieldAlert className="h-4 w-4" />
          <span>Emergency Controls</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleEmergencyDisconnect(false)}
            className="min-h-[44px] rounded-xl border border-red-500/40 bg-red-500/15 px-3 text-xs font-semibold text-red-200"
          >
            Disconnect All
          </button>
          <button
            type="button"
            onClick={() => handleEmergencyDisconnect(true)}
            className="min-h-[44px] rounded-xl bg-red-600 px-3 text-xs font-semibold text-white"
          >
            Revoke All Devices
          </button>
        </div>
      </section>
    </div>
  );
};
