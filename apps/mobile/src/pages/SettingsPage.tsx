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
import { IOSSwitch } from '../components/IOSControls';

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
    <div className="space-y-5">
      {statusMsg && (
        <div className="rounded-[14px] border border-[#0A84FF]/30 bg-[#0A84FF]/14 px-4 py-3 text-[13px] text-sky-100">
          {statusMsg}
        </div>
      )}

      {/* Network */}
      <section>
        <div className="mb-2 flex items-center justify-between px-1.5">
          <div className="flex items-center gap-2">
            <Wifi className="h-3.5 w-3.5 text-[#0A84FF]" />
            <h2 className="ios-section-label">Network</h2>
          </div>
          <button type="button" onClick={refreshAll} className="ios-press text-[#0A84FF]" aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden text-[13px]">
          {diagnostics ? (
            <>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-white/70">Active Mode</span>
                <span className="font-mono-num font-semibold text-[#30D158] uppercase">
                  {diagnostics.client_network_mode}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-white/70">LAN Address</span>
                <span className="font-mono-num text-white">{diagnostics.interfaces.primary_lan_ip || 'None'}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-white/70">Tailscale Mesh</span>
                <span className="font-mono-num text-white/70">
                  {diagnostics.interfaces.primary_tailscale_ip || 'Not detected'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-white/70">WebRTC Screen</span>
                <span className="font-semibold text-white">{diagnostics.webrtc_available ? 'Ready' : 'Unavailable'}</span>
              </div>
            </>
          ) : (
            <p className="px-4 py-4 text-xs text-white/45">Connect to your laptop to inspect live network interfaces.</p>
          )}
        </div>
      </section>

      {/* Trackpad & Haptics */}
      <section>
        <div className="mb-2 flex items-center gap-2 px-1.5">
          <Sliders className="h-3.5 w-3.5 text-[#0A84FF]" />
          <h2 className="ios-section-label">Trackpad &amp; Haptics</h2>
        </div>

        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
          <div className="px-4 py-3.5">
            <div className="mb-2 flex justify-between text-[13px]">
              <span className="text-white/85">Tracking Speed</span>
              <span className="font-mono-num font-semibold text-[#0A84FF]">
                {touchpadPrefs.sensitivity.toFixed(1)}x
              </span>
            </div>
            <input
              type="range"
              min="0.5"
              max="3.5"
              step="0.1"
              value={touchpadPrefs.sensitivity}
              onChange={(e) => updateTouchpadPrefs({ sensitivity: parseFloat(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3 text-[14px]">
            <span className="text-white">Pointer Acceleration</span>
            <IOSSwitch
              checked={touchpadPrefs.acceleration}
              onChange={(v) => updateTouchpadPrefs({ acceleration: v })}
              ariaLabel="Pointer Acceleration"
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3 text-[14px]">
            <span className="text-white">Natural Scrolling</span>
            <IOSSwitch
              checked={touchpadPrefs.naturalScroll}
              onChange={(v) => updateTouchpadPrefs({ naturalScroll: v })}
              ariaLabel="Natural Scrolling"
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3 text-[14px]">
            <span className="text-white">Haptic Feedback</span>
            <IOSSwitch
              checked={touchpadPrefs.haptics}
              onChange={(v) => updateTouchpadPrefs({ haptics: v })}
              ariaLabel="Haptic Feedback"
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3 text-[14px]">
            <div>
              <div className="text-white">Keep Screen Awake</div>
              <div className="text-[11px] text-white/45">Stay on during Trackpad, Screen &amp; Slides</div>
            </div>
            <IOSSwitch
              checked={touchpadPrefs.keepAwake}
              onChange={(v) => updateTouchpadPrefs({ keepAwake: v })}
              ariaLabel="Keep Screen Awake"
            />
          </div>
        </div>
      </section>

      {/* Paired Devices */}
      <section>
        <div className="mb-2 flex items-center justify-between px-1.5">
          <div className="flex items-center gap-2">
            <Smartphone className="h-3.5 w-3.5 text-[#30D158]" />
            <h2 className="ios-section-label">Paired Devices ({devices.length})</h2>
          </div>
          <button
            type="button"
            onClick={() => setScreen('pair')}
            className="ios-press text-[12px] font-semibold text-[#0A84FF]"
          >
            Pair New
          </button>
        </div>

        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
          {devices.map((dev) => (
            <div key={dev.token_id} className="flex items-center justify-between px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                  <span className="truncate">{dev.device_name}</span>
                  {dev.token_id === connectionConfig?.tokenId && (
                    <span className="rounded-full bg-[#30D158]/18 px-2 py-0.5 text-[10px] font-semibold text-[#30D158]">
                      This phone
                    </span>
                  )}
                </div>
                <div className="font-mono-num mt-0.5 text-[11px] text-white/45">
                  IP: {dev.last_ip || 'unknown'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRevoke(dev.token_id)}
                className="ios-press flex h-9 w-9 items-center justify-center rounded-full bg-[#FF453A]/15 text-[#FF453A]"
                aria-label={`Revoke ${dev.device_name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Activity */}
      <section>
        <div className="mb-2 flex items-center gap-2 px-1.5">
          <History className="h-3.5 w-3.5 text-[#FF9F0A]" />
          <h2 className="ios-section-label">Recent Activity</h2>
        </div>
        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
          {history.slice(0, 6).map((entry) => (
            <div key={entry.session_id} className="flex items-center justify-between px-4 py-2.5 text-xs">
              <div>
                <div className="font-semibold text-white">{entry.device_name}</div>
                <div className="font-mono-num text-[11px] text-white/45">
                  {entry.client_ip} · {entry.network_mode}
                </div>
              </div>
              <span className="font-mono-num text-[11px] text-white/40">
                {new Date(entry.connected_at).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Emergency Disconnect */}
      <section className="rounded-[20px] border border-[#FF453A]/25 bg-[#1C1C1E] p-4 space-y-3">
        <div className="flex items-center gap-2 text-[12px] font-semibold tracking-wider text-[#FF453A] uppercase">
          <ShieldAlert className="h-4 w-4" />
          <span>Emergency Controls</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleEmergencyDisconnect(false)}
            className="ios-press min-h-[42px] rounded-[12px] bg-[#FF453A]/18 px-3 text-[13px] font-semibold text-[#FF453A]"
          >
            Disconnect All
          </button>
          <button
            type="button"
            onClick={() => handleEmergencyDisconnect(true)}
            className="ios-press min-h-[42px] rounded-[12px] bg-[#FF453A] px-3 text-[13px] font-semibold text-white"
          >
            Revoke All
          </button>
        </div>
      </section>
    </div>
  );
};
