import React, { useState } from 'react';
import {
  BatteryCharging,
  Battery,
  MousePointer2,
  Keyboard,
  Volume2,
  Cpu,
  Presentation,
  Monitor,
  Shield,
  Power,
  RefreshCw,
  Link2,
  ChevronRight,
  Share2,
  Download,
  Plus,
  Zap,
} from 'lucide-react';
import { ScreenId, useControlX } from '../contexts/ControlXContext';
import { renderHostOsLogo, TailscaleLogo } from '../components/BrandIcons';
import { useAppUpdate } from '../hooks/useAppUpdate';
import { hasNativeAndroidBridge, sendNativeWakeOnLan } from '../services/nativeBridge';

const CONTROLS: Array<{
  id: ScreenId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
}> = [
  {
    id: 'touchpad',
    label: 'Trackpad',
    desc: 'Cursor, scroll & gestures',
    icon: MousePointer2,
    badgeClass: 'bg-[#0A84FF] text-white',
  },
  {
    id: 'keyboard',
    label: 'Keyboard',
    desc: 'Live type & shortcuts',
    icon: Keyboard,
    badgeClass: 'bg-[#48484A] text-white',
  },
  {
    id: 'media',
    label: 'Media & Audio',
    desc: 'Now playing & volume',
    icon: Volume2,
    badgeClass: 'bg-[#FF375F] text-white',
  },
  {
    id: 'share',
    label: 'Clipboard & Files',
    desc: 'Copy, paste & transfer',
    icon: Share2,
    badgeClass: 'bg-[#30D158] text-white',
  },
  {
    id: 'screen',
    label: 'Remote Screen',
    desc: 'Live WebRTC mirror',
    icon: Monitor,
    badgeClass: 'bg-[#5E5CE6] text-white',
  },
  {
    id: 'system',
    label: 'System',
    desc: 'Apps, windows & power',
    icon: Cpu,
    badgeClass: 'bg-[#FF9F0A] text-white',
  },
  {
    id: 'presentation',
    label: 'Presentation',
    desc: 'Slides, timer & laser',
    icon: Presentation,
    badgeClass: 'bg-[#00C7BE] text-white',
  },
  {
    id: 'settings',
    label: 'Settings',
    desc: 'Devices & security',
    icon: Shield,
    badgeClass: 'bg-[#636366] text-white',
  },
];

export const DashboardPage: React.FC = () => {
  const {
    setScreen,
    connectionConfig,
    savedLaptops,
    switchLaptop,
    connectionState,
    latencyMs,
    session,
    telemetry,
    authRejected,
    disconnect,
    reconnect,
    refreshTelemetry,
  } = useControlX();
  const updateInfo = useAppUpdate();
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<string | null>(null);

  const handleWakeLaptop = () => {
    const mac = connectionConfig?.macAddress;
    if (!mac || !connectionConfig) return;
    const sent = sendNativeWakeOnLan(mac);
    setWakeStatus(sent ? `Wake signal sent to ${mac} — reconnecting...` : 'Wake-on-LAN requires the Android app on local Wi-Fi.');
    if (sent) {
      window.setTimeout(() => reconnect(), 2200);
    }
  };

  const isConnected = connectionState === 'connected';
  const laptopName = telemetry?.hostname || session?.laptop_name || connectionConfig?.laptopName || 'Windows Laptop';

  const networkLabel =
    session?.network_mode === 'tailscale'
      ? 'Tailscale'
      : session?.network_mode === 'wireguard'
        ? 'WireGuard'
        : session?.network_mode === 'local'
          ? 'Local Wi-Fi'
          : connectionConfig?.networkPreference === 'remote'
            ? 'Remote VPN'
            : 'Local Wi-Fi';

  const batteryPct =
    telemetry?.battery_percent !== null && telemetry?.battery_percent !== undefined
      ? telemetry.battery_percent
      : null;

  const batteryLabel =
    batteryPct !== null
      ? `${batteryPct}%${telemetry?.battery_plugged ? ' · AC' : ''}`
      : isConnected
        ? 'AC Power'
        : '--';

  return (
    <div className="space-y-5">
      {/* Quiet In-App Update Notification Banner */}
      {updateInfo.hasUpdate && updateInfo.latestVersion && (
        <a
          href={updateInfo.apkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="ios-glass-pill ios-press flex items-center justify-between gap-3 rounded-[18px] border-[#0A84FF]/35 px-4 py-3 text-left"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0A84FF]/20 text-[#64D2FF]">
              <Download className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-white">
                Click-It v{updateInfo.latestVersion} available
              </div>
              <div className="text-[11.5px] text-white/55">Tap to download latest update</div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-[#64D2FF]" />
        </a>
      )}

      {/* Connected Laptop Hero Card — Apple Home Inspired */}
      <section className="ios-card-elevated p-4.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[15px] border border-white/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] ${
                isConnected
                  ? 'bg-gradient-to-b from-[#0A84FF]/24 to-[#0A84FF]/12 text-[#64D2FF]'
                  : 'bg-white/[0.08] text-white/60'
              }`}
            >
              {renderHostOsLogo(telemetry?.os, 'h-[22px] w-[22px]')}
            </div>
            <div className="min-w-0">
              <h1 className="ios-title-md truncate text-[18px] text-white">{laptopName}</h1>
              <p className="font-mono-num mt-0.5 text-[12px] text-white/50">
                {connectionConfig ? `${connectionConfig.host}:${connectionConfig.port}` : 'Not paired'}
              </p>
            </div>
          </div>

          {isConnected ? (
            <button
              type="button"
              onClick={disconnect}
              className="ios-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-[#FF453A]/16 px-3.5 text-[12.5px] font-semibold text-[#FF453A]"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          ) : connectionConfig ? (
            <div className="flex shrink-0 items-center gap-1.5">
              {connectionConfig.macAddress && hasNativeAndroidBridge() && (
                <button
                  type="button"
                  onClick={handleWakeLaptop}
                  className="ios-glass-pill ios-press inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-semibold text-[#FFD60A]"
                  title={`Wake-on-LAN (${connectionConfig.macAddress})`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>Wake</span>
                </button>
              )}
              <button
                type="button"
                onClick={reconnect}
                className="ios-btn-primary ios-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Connect</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setScreen('pair')}
              className="ios-btn-primary ios-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Pair</span>
            </button>
          )}
        </div>

        {!isConnected && connectionConfig && authRejected && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-[12px] border border-[#FF453A]/30 bg-[#FF453A]/14 px-3 py-2.5 text-[12px] text-red-100">
            <span>Session expired or removed on the laptop.</span>
            <button
              type="button"
              onClick={() => setScreen('pair')}
              className="ios-press shrink-0 rounded-full bg-[#FF453A] px-3 py-1 text-[11.5px] font-semibold text-white"
            >
              Scan QR to Re-Pair
            </button>
          </div>
        )}

        {!isConnected && connectionConfig && !authRejected && (connectionState === 'reconnecting' || connectionState === 'connecting') && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-[12px] border border-white/10 bg-white/[0.05] px-3 py-2 text-[12px] text-white/65">
            <span>Reconnecting to saved Wi-Fi &amp; remote routes...</span>
            <button
              type="button"
              onClick={() => setScreen('pair')}
              className="ios-press shrink-0 font-semibold text-[#0A84FF]"
            >
              Re-Pair QR
            </button>
          </div>
        )}

        {wakeStatus && !isConnected && (
          <div className="mt-3 rounded-[12px] border border-[#FFD60A]/25 bg-[#FFD60A]/10 px-3 py-2 text-[12px] text-[#FFE875]">
            {wakeStatus}
          </div>
        )}

        {/* 3-Column Live Telemetry Strip */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="ios-subtle px-3 py-2.5">
            <div className="flex items-center gap-1 text-[11px] font-medium text-white/50">
              {telemetry?.battery_plugged ? (
                <BatteryCharging className="h-3.5 w-3.5 text-[#30D158]" />
              ) : (
                <Battery className="h-3.5 w-3.5 text-[#30D158]" />
              )}
              <span>Battery</span>
            </div>
            <div className="font-mono-num mt-1 text-[14px] font-semibold text-white">{batteryLabel}</div>
          </div>

          <div className="ios-subtle px-3 py-2.5">
            <div className="flex items-center gap-1 text-[11px] font-medium text-white/50">
              {session?.network_mode === 'tailscale' && <TailscaleLogo className="h-3 w-3 text-[#64D2FF]" />}
              <span>Network</span>
            </div>
            <div className="mt-1 truncate text-[14px] font-semibold text-white">{networkLabel}</div>
          </div>

          <div className="ios-subtle px-3 py-2.5">
            <div className="text-[11px] font-medium text-white/50">Latency</div>
            <div className="font-mono-num mt-1 text-[14px] font-semibold text-[#30D158]">
              {isConnected && latencyMs !== null ? `${latencyMs} ms` : '--'}
            </div>
          </div>
        </div>

        {isConnected && telemetry && (
          <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.08] pt-3 text-[12px] text-white/55">
            <div className="font-mono-num flex items-center gap-2.5">
              <span>
                CPU <strong className="font-semibold text-white/85">{telemetry.cpu_percent}%</strong>
              </span>
              <span className="text-white/20">·</span>
              <span>
                RAM{' '}
                <strong className="font-semibold text-white/85">
                  {telemetry.memory_used_gb}/{telemetry.memory_total_gb} GB
                </strong>
              </span>
            </div>
            <button type="button" onClick={refreshTelemetry} className="ios-press font-semibold text-[#0A84FF]">
              Refresh
            </button>
          </div>
        )}
      </section>

      {/* 1-Tap Saved Multi-Laptop Switcher */}
      {(savedLaptops.length > 1 || showSwitcher) && (
        <section className="ios-card p-3.5">
          <div className="mb-2.5 flex items-center justify-between px-1">
            <h2 className="ios-section-label">Saved Computers</h2>
            <button
              type="button"
              onClick={() => setScreen('pair')}
              className="ios-press inline-flex items-center gap-1 text-[12px] font-semibold text-[#0A84FF]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Pair New</span>
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-0.5">
            {savedLaptops.map((item) => {
              const active = connectionConfig?.tokenId === item.config.tokenId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => !active && switchLaptop(item.id)}
                  className={`ios-press flex shrink-0 items-center gap-2.5 rounded-[14px] border px-3 py-2 text-left ${
                    active
                      ? 'border-[#0A84FF]/45 bg-[#0A84FF]/16 text-white'
                      : 'border-white/10 bg-white/[0.05] text-white/75'
                  }`}
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-black/40 text-[#64D2FF]">
                    {renderHostOsLogo(item.os, 'h-4 w-4')}
                  </span>
                  <div className="max-w-[130px]">
                    <div className="truncate text-[12.5px] font-semibold">
                      {item.config.laptopName || item.config.host}
                    </div>
                    <div className="font-mono-num truncate text-[10.5px] text-white/45">
                      {active ? 'Active' : item.config.host}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Apple Home-Style Controls Grid */}
      <section>
        <div className="mb-2.5 flex items-center justify-between px-1.5">
          <h2 className="ios-section-label">Controls</h2>
          <button
            type="button"
            onClick={() => (savedLaptops.length > 0 ? setShowSwitcher((s) => !s) : setScreen('pair'))}
            className="ios-press inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-[#0A84FF]"
          >
            <span>Switch Laptop</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {CONTROLS.map((ctrl) => {
            const Icon = ctrl.icon;
            return (
              <button
                key={ctrl.id}
                type="button"
                onClick={() => setScreen(ctrl.id)}
                className="ios-card ios-press ios-hover flex min-h-[112px] flex-col justify-between p-4 text-left"
              >
                <div className="flex w-full items-start justify-between">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-[12px] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.28)] ${ctrl.badgeClass}`}
                  >
                    <Icon className="h-[20px] w-[20px]" />
                  </div>
                  <ChevronRight className="mt-0.5 h-4 w-4 text-white/22" />
                </div>
                <div className="mt-3">
                  <div className="text-[15.5px] font-semibold tracking-[-0.018em] text-white">
                    {ctrl.label}
                  </div>
                  <div className="mt-0.5 text-[12px] text-white/48">{ctrl.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
