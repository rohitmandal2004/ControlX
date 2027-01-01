import React from 'react';
import {
  Laptop,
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
} from 'lucide-react';
import { ScreenId, useControlX } from '../contexts/ControlXContext';

const CONTROLS: Array<{
  id: ScreenId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  tint: string;
}> = [
  { id: 'touchpad', label: 'Trackpad', desc: 'Cursor, scroll & drag', icon: MousePointer2, tint: 'bg-[#0A84FF]/15 text-[#0A84FF]' },
  { id: 'keyboard', label: 'Keyboard', desc: 'Live type & shortcuts', icon: Keyboard, tint: 'bg-white/10 text-white' },
  { id: 'media', label: 'Media & Audio', desc: 'Now playing & volume', icon: Volume2, tint: 'bg-[#FF375F]/15 text-[#FF375F]' },
  { id: 'share', label: 'Clipboard & Files', desc: 'Copy, paste & send', icon: Share2, tint: 'bg-[#30D158]/15 text-[#30D158]' },
  { id: 'screen', label: 'Remote Screen', desc: 'Live WebRTC view', icon: Monitor, tint: 'bg-[#5E5CE6]/20 text-[#8E8CFF]' },
  { id: 'system', label: 'System', desc: 'Apps, windows & power', icon: Cpu, tint: 'bg-[#FF9F0A]/15 text-[#FF9F0A]' },
  { id: 'presentation', label: 'Presentation', desc: 'Slides, timer & laser', icon: Presentation, tint: 'bg-[#30D158]/15 text-[#30D158]' },
  { id: 'settings', label: 'Settings', desc: 'Devices & security', icon: Shield, tint: 'bg-white/10 text-white/80' },
];

export const DashboardPage: React.FC = () => {
  const {
    setScreen,
    connectionConfig,
    connectionState,
    latencyMs,
    session,
    telemetry,
    disconnect,
    saveAndConnect,
    refreshTelemetry,
  } = useControlX();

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

  const batteryLabel =
    telemetry?.battery_percent !== null && telemetry?.battery_percent !== undefined
      ? `${telemetry.battery_percent}%${telemetry.battery_plugged ? ' · AC' : ''}`
      : isConnected
        ? 'AC Power'
        : '--';

  return (
    <div className="space-y-5">
      {/* Connected Laptop Summary Card */}
      <section className="ios-card p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#2C2C2E] text-[#0A84FF]">
              <Laptop className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="ios-title-md truncate text-[17px] text-white">{laptopName}</h1>
              <p className="font-mono-num mt-0.5 text-[12px] text-white/50">
                {connectionConfig ? `${connectionConfig.host}:${connectionConfig.port}` : 'Not paired'}
              </p>
            </div>
          </div>

          {isConnected ? (
            <button
              type="button"
              onClick={disconnect}
              className="ios-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#FF453A]/15 px-3.5 text-[12px] font-semibold text-[#FF453A]"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          ) : connectionConfig ? (
            <button
              type="button"
              onClick={() => saveAndConnect(connectionConfig)}
              className="ios-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0A84FF] px-3.5 text-[12px] font-semibold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Connect</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setScreen('pair')}
              className="ios-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0A84FF] px-3.5 text-[12px] font-semibold text-white"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Pair</span>
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="ios-subtle p-3">
            <div className="flex items-center gap-1 text-[11px] text-white/50">
              {telemetry?.battery_plugged ? (
                <BatteryCharging className="h-3.5 w-3.5 text-[#30D158]" />
              ) : (
                <Battery className="h-3.5 w-3.5 text-[#30D158]" />
              )}
              <span>Battery</span>
            </div>
            <div className="font-mono-num mt-1 text-[14px] font-semibold text-white">{batteryLabel}</div>
          </div>

          <div className="ios-subtle p-3">
            <div className="text-[11px] text-white/50">Network</div>
            <div className="mt-1 truncate text-[14px] font-semibold text-white">{networkLabel}</div>
          </div>

          <div className="ios-subtle p-3">
            <div className="text-[11px] text-white/50">Ping</div>
            <div className="font-mono-num mt-1 text-[14px] font-semibold text-[#30D158]">
              {isConnected && latencyMs !== null ? `${latencyMs} ms` : '--'}
            </div>
          </div>
        </div>

        {isConnected && telemetry && (
          <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.08] pt-3 text-[12px] text-white/55">
            <span className="font-mono-num">
              CPU {telemetry.cpu_percent}% · RAM {telemetry.memory_used_gb}/{telemetry.memory_total_gb} GB
            </span>
            <button type="button" onClick={refreshTelemetry} className="ios-press font-semibold text-[#0A84FF]">
              Refresh
            </button>
          </div>
        )}
      </section>

      {/* Controls Grid */}
      <section>
        <div className="mb-2.5 flex items-center justify-between px-1">
          <h2 className="ios-section-label">Controls</h2>
          <button
            type="button"
            onClick={() => setScreen('pair')}
            className="ios-press inline-flex items-center gap-0.5 text-[12px] font-semibold text-[#0A84FF]"
          >
            <span>Switch Laptop</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {CONTROLS.map((ctrl, idx) => {
            const Icon = ctrl.icon;
            const isFullWidth = idx === CONTROLS.length - 1 && CONTROLS.length % 2 === 1;
            return (
              <button
                key={ctrl.id}
                type="button"
                onClick={() => setScreen(ctrl.id)}
                className={`ios-card ios-press ios-hover flex text-left ${
                  isFullWidth
                    ? 'col-span-2 items-center justify-between px-4 py-3.5'
                    : 'min-h-[106px] flex-col justify-between p-4'
                }`}
              >
                <div className={`flex items-center gap-3 ${isFullWidth ? '' : 'w-full justify-between'}`}>
                  <div className={`flex h-9 w-9 items-center justify-center rounded-[10px] ${ctrl.tint}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  {isFullWidth && (
                    <div>
                      <div className="text-[15px] font-semibold text-white">{ctrl.label}</div>
                      <div className="text-[12px] text-white/50">{ctrl.desc}</div>
                    </div>
                  )}
                </div>
                {isFullWidth ? (
                  <ChevronRight className="h-4 w-4 text-white/35" />
                ) : (
                  <div className="mt-3">
                    <div className="text-[15px] font-semibold text-white">{ctrl.label}</div>
                    <div className="mt-0.5 text-[11px] text-white/50">{ctrl.desc}</div>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
