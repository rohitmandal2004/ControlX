import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  Trash2,
  RefreshCw,
  Wifi,
  History,
  Smartphone,
  Sliders,
  Download,
  Laptop,
} from 'lucide-react';
import { ConnectionHistoryEntry, PairedDevice } from '../../../../shared/protocol/types';
import { useControlX } from '../contexts/ControlXContext';
import { renderHostOsLogo } from '../components/BrandIcons';
import { useAppUpdate } from '../hooks/useAppUpdate';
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
    savedLaptops,
    switchLaptop,
    removeSavedLaptop,
    touchpadPrefs,
    updateTouchpadPrefs,
    addBackupHost,
    removeBackupHost,
    forgetDevice,
    setScreen,
  } = useControlX();
  const updateInfo = useAppUpdate();

  const [diagnostics, setDiagnostics] = useState<AgentDiagnostics | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [history, setHistory] = useState<ConnectionHistoryEntry[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [backupHostInput, setBackupHostInput] = useState('');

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
      setStatusMsg(
        revokeAll ? 'All sessions closed and all devices revoked.' : 'All active sessions disconnected.'
      );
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
        <div className="rounded-[15px] border border-[#0A84FF]/28 bg-[#0A84FF]/14 px-4 py-3 text-[13px] text-sky-100">
          {statusMsg}
        </div>
      )}

      {/* Network */}
      <section>
        <div className="mb-2 flex items-center justify-between px-3">
          <div className="flex items-center gap-2">
            <Wifi className="h-3.5 w-3.5 text-[#0A84FF]" />
            <h2 className="ios-section-label">Network</h2>
          </div>
          <button type="button" onClick={refreshAll} className="ios-press text-[#0A84FF]" aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden text-[14px]">
          {diagnostics ? (
            <>
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-white/75">Active Mode</span>
                <span className="font-mono-num text-[13px] font-semibold text-[#30D158] uppercase">
                  {diagnostics.client_network_mode}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-white/75">LAN Address</span>
                <span className="font-mono-num text-[13.5px] text-white">
                  {diagnostics.interfaces.primary_lan_ip || 'None'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-white/75">Tailscale Mesh</span>
                <span className="font-mono-num text-[13.5px] text-white/70">
                  {diagnostics.interfaces.primary_tailscale_ip || 'Not detected'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-white/75">WebRTC Screen</span>
                <span className="text-[13.5px] font-semibold text-white">
                  {diagnostics.webrtc_available ? 'Ready' : 'Unavailable'}
                </span>
              </div>
            </>
          ) : (
            <p className="px-4 py-4 text-[13px] text-white/48">
              Connect to your laptop to inspect live network interfaces.
            </p>
          )}
        </div>

        {/* Cross-Network Auto-Failover Routes */}
        {connectionConfig && (
          <div className="ios-card mt-3 space-y-3 p-4">
            <div>
              <div className="text-[13.5px] font-semibold text-white">Cross-Network Auto-Switch</div>
              <p className="mt-0.5 text-[12px] leading-snug text-white/50">
                When your phone switches between Wi-Fi and 4G/5G (or another Wi-Fi), Click-It automatically tries all saved routes below. Add your laptop&apos;s Tailscale IP for automatic control across different networks.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between rounded-[11px] bg-[#2C2C2E] px-3 py-2 text-[12.5px]">
                <span className="font-mono-num text-white">{connectionConfig.host}</span>
                <span className="rounded-full bg-[#30D158]/16 px-2 py-0.5 text-[10.5px] font-semibold text-[#30D158]">
                  Active
                </span>
              </div>
              {(connectionConfig.alternateHosts || []).map((alt) => (
                <div
                  key={alt}
                  className="flex items-center justify-between rounded-[11px] bg-[#262629] px-3 py-2 text-[12.5px]"
                >
                  <span className="font-mono-num text-white/85">{alt}</span>
                  <button
                    type="button"
                    onClick={() => removeBackupHost(alt)}
                    className="ios-press text-[11.5px] font-semibold text-[#FF453A]"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={backupHostInput}
                onChange={(e) => setBackupHostInput(e.target.value)}
                placeholder="Tailscale IP (100.x.x.x) or domain"
                className="font-mono-num min-h-[40px] flex-1 rounded-[11px] border border-white/[0.08] bg-[#262629] px-3 text-[13px] text-white outline-none placeholder:text-white/30 focus:border-[#0A84FF]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!backupHostInput.trim()) return;
                  addBackupHost(backupHostInput);
                  setBackupHostInput('');
                  setStatusMsg('Backup route saved for automatic cross-network failover.');
                }}
                className="ios-press min-h-[40px] rounded-[11px] bg-[#0A84FF] px-3.5 text-[12.5px] font-semibold text-white"
              >
                Add
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Trackpad & Haptics */}
      <section>
        <div className="mb-2 flex items-center gap-2 px-3">
          <Sliders className="h-3.5 w-3.5 text-[#0A84FF]" />
          <h2 className="ios-section-label">Trackpad &amp; Haptics</h2>
        </div>

        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
          <div className="px-4 py-3.5">
            <div className="mb-2.5 flex justify-between text-[14px]">
              <span className="text-white">Tracking Speed</span>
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

          <div className="flex items-center justify-between px-4 py-3.5 text-[14.5px]">
            <span className="text-white">Pointer Acceleration</span>
            <IOSSwitch
              checked={touchpadPrefs.acceleration}
              onChange={(v) => updateTouchpadPrefs({ acceleration: v })}
              ariaLabel="Pointer Acceleration"
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3.5 text-[14.5px]">
            <div>
              <div className="text-white">Natural (Reverse) Scroll</div>
              <div className="text-[12px] text-white/45">2-finger swipe up scrolls page down</div>
            </div>
            <IOSSwitch
              checked={touchpadPrefs.naturalScroll}
              onChange={(v) => updateTouchpadPrefs({ naturalScroll: v })}
              ariaLabel="Natural (Reverse) Scroll"
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3.5 text-[14.5px]">
            <span className="text-white">Haptic Feedback</span>
            <IOSSwitch
              checked={touchpadPrefs.haptics}
              onChange={(v) => updateTouchpadPrefs({ haptics: v })}
              ariaLabel="Haptic Feedback"
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3.5 text-[14.5px]">
            <div>
              <div className="text-white">Keep Screen Awake</div>
              <div className="text-[12px] text-white/45">Stay on during Trackpad, Screen &amp; Slides</div>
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
        <div className="mb-2 flex items-center justify-between px-3">
          <div className="flex items-center gap-2">
            <Smartphone className="h-3.5 w-3.5 text-[#30D158]" />
            <h2 className="ios-section-label">Paired Devices ({devices.length})</h2>
          </div>
          <button
            type="button"
            onClick={() => setScreen('pair')}
            className="ios-press text-[12.5px] font-semibold text-[#0A84FF]"
          >
            Pair New
          </button>
        </div>

        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
          {devices.length === 0 ? (
            <div className="px-4 py-4 text-[13px] text-white/48">No paired devices loaded.</div>
          ) : (
            devices.map((dev) => (
              <div key={dev.token_id} className="flex items-center justify-between px-4 py-3.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[14.5px] font-semibold text-white">
                    <span className="truncate">{dev.device_name}</span>
                    {dev.token_id === connectionConfig?.tokenId && (
                      <span className="rounded-full bg-[#30D158]/16 px-2 py-0.5 text-[10.5px] font-semibold text-[#30D158]">
                        This phone
                      </span>
                    )}
                  </div>
                  <div className="font-mono-num mt-0.5 text-[11.5px] text-white/45">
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
            ))
          )}
        </div>
      </section>

      {/* Recent Activity */}
      <section>
        <div className="mb-2 flex items-center gap-2 px-3">
          <History className="h-3.5 w-3.5 text-[#FF9F0A]" />
          <h2 className="ios-section-label">Recent Activity</h2>
        </div>
        <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
          {history.length === 0 ? (
            <div className="px-4 py-4 text-[13px] text-white/48">No recent connection events.</div>
          ) : (
            history.slice(0, 6).map((entry) => (
              <div key={entry.session_id} className="flex items-center justify-between px-4 py-3 text-[13px]">
                <div>
                  <div className="font-semibold text-white">{entry.device_name}</div>
                  <div className="font-mono-num text-[11.5px] text-white/45">
                    {entry.client_ip} · {entry.network_mode}
                  </div>
                </div>
                <span className="font-mono-num text-[11.5px] text-white/42">
                  {new Date(entry.connected_at).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Saved Computers (1-Tap Multi-Laptop Switcher) */}
      {savedLaptops.length > 0 && (
        <section>
          <div className="mb-2 flex items-center justify-between px-3">
            <div className="flex items-center gap-2">
              <Laptop className="h-3.5 w-3.5 text-[#0A84FF]" />
              <h2 className="ios-section-label">Saved Computers ({savedLaptops.length})</h2>
            </div>
            <button
              type="button"
              onClick={() => setScreen('pair')}
              className="ios-press text-[12.5px] font-semibold text-[#0A84FF]"
            >
              Add Computer
            </button>
          </div>
          <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
            {savedLaptops.map((item) => {
              const active =
                connectionConfig?.tokenId === item.config.tokenId &&
                connectionConfig?.host === item.config.host;
              return (
                <div key={item.id} className="flex items-center justify-between gap-2 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => !active && switchLaptop(item.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-white/[0.07] text-[#64D2FF]">
                      {renderHostOsLogo(item.os, 'h-4 w-4')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                        <span className="truncate">{item.config.laptopName || item.config.host}</span>
                        {active && (
                          <span className="rounded-full bg-[#30D158]/16 px-2 py-0.5 text-[10px] font-semibold text-[#30D158]">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num truncate text-[11.5px] text-white/45">
                        {item.config.host}:{item.config.port}
                      </div>
                    </div>
                  </button>
                  {!active && (
                    <button
                      type="button"
                      onClick={() => removeSavedLaptop(item.id)}
                      className="ios-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FF453A]/15 text-[#FF453A]"
                      aria-label="Remove saved computer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* App Version & Live Update Checker */}
      <section>
        <div className="mb-2 flex items-center gap-2 px-3">
          <Download className="h-3.5 w-3.5 text-[#30D158]" />
          <h2 className="ios-section-label">App Version &amp; Updates</h2>
        </div>
        <div className="ios-card flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="text-[14.5px] font-semibold text-white">
              Click-It <span className="font-mono-num text-white/60">v{updateInfo.currentVersion}</span>
            </div>
            <div className="mt-0.5 text-[12px] text-white/50">
              {updateInfo.hasUpdate && updateInfo.latestVersion
                ? `New version v${updateInfo.latestVersion} is ready`
                : updateInfo.latestVersion
                  ? 'You are on the latest release'
                  : 'Check GitHub Releases for updates'}
            </div>
          </div>
          {updateInfo.hasUpdate ? (
            <a
              href={updateInfo.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ios-btn-primary ios-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Update</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={updateInfo.checkNow}
              disabled={updateInfo.checking}
              className="ios-glass-pill ios-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${updateInfo.checking ? 'animate-spin' : ''}`} />
              <span>Check</span>
            </button>
          )}
        </div>
      </section>

      {/* Emergency Disconnect */}
      <section className="ios-card space-y-3 border-[#FF453A]/25 p-4">
        <div className="flex items-center gap-2 text-[12px] font-semibold tracking-wider text-[#FF453A] uppercase">
          <ShieldAlert className="h-4 w-4" />
          <span>Emergency Controls</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleEmergencyDisconnect(false)}
            className="ios-press min-h-[44px] rounded-[13px] bg-[#FF453A]/16 px-3 text-[13.5px] font-semibold text-[#FF453A]"
          >
            Disconnect All
          </button>
          <button
            type="button"
            onClick={() => handleEmergencyDisconnect(true)}
            className="ios-press min-h-[44px] rounded-[13px] bg-[#FF453A] px-3 text-[13.5px] font-semibold text-white"
          >
            Revoke All
          </button>
        </div>
      </section>
    </div>
  );
};
