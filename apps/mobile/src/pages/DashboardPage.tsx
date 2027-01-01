import React from 'react';
import { motion } from 'framer-motion';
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
} from 'lucide-react';
import { ScreenId, useControlX } from '../contexts/ControlXContext';

const CONTROLS: Array<{
  id: ScreenId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'touchpad', label: 'Smart Touchpad', desc: 'Cursor, scroll & drag', icon: MousePointer2 },
  { id: 'keyboard', label: 'Virtual Keyboard', desc: 'Type, shortcuts & macros', icon: Keyboard },
  { id: 'media', label: 'Media & Audio', desc: 'Playback, volume & display', icon: Volume2 },
  { id: 'system', label: 'System Control', desc: 'Apps, windows & power', icon: Cpu },
  { id: 'presentation', label: 'Presentation', desc: 'Slides, timer & laser', icon: Presentation },
  { id: 'screen', label: 'Remote Screen', desc: 'Live WebRTC stream', icon: Monitor },
  { id: 'settings', label: 'Security & Network', desc: 'Devices, history & limits', icon: Shield },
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
      ? 'Tailscale Mesh'
      : session?.network_mode === 'wireguard'
        ? 'WireGuard VPN'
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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4"
    >
      {/* Laptop Status Hero Card */}
      <section className="surface-panel p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Laptop className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[#F2F5F3]">{laptopName}</h1>
              <p className="font-mono-num text-xs text-[#9BA8A2]">
                {connectionConfig ? `${connectionConfig.host}:${connectionConfig.port}` : 'Not paired'}
              </p>
            </div>
          </div>

          {isConnected ? (
            <button
              type="button"
              onClick={disconnect}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          ) : connectionConfig ? (
            <button
              type="button"
              onClick={() => saveAndConnect(connectionConfig)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-semibold text-[#06120D]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reconnect</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setScreen('pair')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-semibold text-[#06120D]"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Pair</span>
            </button>
          )}
        </div>

        {/* Live Telemetry Strip */}
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <div className="surface-elevated p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-[#9BA8A2]">
              {telemetry?.battery_plugged ? (
                <BatteryCharging className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Battery className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span>Battery</span>
            </div>
            <div className="font-mono-num mt-1 text-sm font-semibold text-[#F2F5F3]">{batteryLabel}</div>
          </div>

          <div className="surface-elevated p-3">
            <div className="text-[11px] text-[#9BA8A2]">Network</div>
            <div className="mt-1 truncate text-sm font-semibold text-[#F2F5F3]">{networkLabel}</div>
          </div>

          <div className="surface-elevated p-3">
            <div className="text-[11px] text-[#9BA8A2]">Latency</div>
            <div className="font-mono-num mt-1 text-sm font-semibold text-emerald-400">
              {isConnected && latencyMs !== null ? `${latencyMs} ms` : '--'}
            </div>
          </div>
        </div>

        {isConnected && telemetry && (
          <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-3 text-xs text-[#9BA8A2]">
            <span className="font-mono-num">
              CPU {telemetry.cpu_percent}% · RAM {telemetry.memory_used_gb}/{telemetry.memory_total_gb} GB
            </span>
            <button
              type="button"
              onClick={refreshTelemetry}
              className="text-emerald-400 hover:text-emerald-300"
            >
              Refresh
            </button>
          </div>
        )}
      </section>

      {/* Controls Grid */}
      <section>
        <div className="mb-2.5 flex items-center justify-between px-1">
          <h2 className="text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">Controllers</h2>
          <button
            type="button"
            onClick={() => setScreen('pair')}
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Switch Laptop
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
                className="surface-panel flex min-h-[104px] flex-col justify-between p-4 text-left transition-colors hover:border-emerald-500/35 active:bg-[#181F1C]"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="mt-3">
                  <div className="text-sm font-semibold text-[#F2F5F3]">{ctrl.label}</div>
                  <div className="mt-0.5 text-[11px] text-[#9BA8A2]">{ctrl.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </motion.div>
  );
};
