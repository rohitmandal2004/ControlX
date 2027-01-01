import React, { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  HardDrive,
  Lock,
  Moon,
  RotateCcw,
  Power,
  AppWindow,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { ApprovedApp, RunningAppInfo, WindowInfo } from '../../../../shared/protocol/types';
import { useControlX } from '../contexts/ControlXContext';

type PowerAction = 'lock' | 'sleep' | 'restart' | 'shutdown';

export const SystemPage: React.FC = () => {
  const { telemetry, sendCommand, connectionState, refreshTelemetry } = useControlX();

  const [approvedApps, setApprovedApps] = useState<ApprovedApp[]>([]);
  const [runningApps, setRunningApps] = useState<RunningAppInfo[]>([]);
  const [windows, setWindows] = useState<WindowInfo[]>([]);
  const [pendingPower, setPendingPower] = useState<PowerAction | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSystemLists = useCallback(async () => {
    if (connectionState !== 'connected') return;
    try {
      const [appsRes, winRes] = await Promise.all([
        sendCommand<{ approved: ApprovedApp[]; running: RunningAppInfo[] }>('system.apps', {}),
        sendCommand<{ windows: WindowInfo[] }>('system.windows', {}),
      ]);
      setApprovedApps(appsRes.approved || []);
      setRunningApps(appsRes.running || []);
      setWindows(winRes.windows || []);
    } catch {
      // ignore
    }
  }, [connectionState, sendCommand]);

  useEffect(() => {
    loadSystemLists();
  }, [loadSystemLists]);

  const handleLaunchApp = async (app: ApprovedApp) => {
    setFeedback(null);
    try {
      const res = await sendCommand<{ launched: boolean; reason?: string }>('system.launch', { app_id: app.id });
      setFeedback(res.launched ? `Launched ${app.name}` : res.reason || `Could not launch ${app.name}`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Launch failed');
    }
  };

  const handleSwitchWindow = async (win: WindowInfo) => {
    try {
      await sendCommand('system.window.switch', { handle: win.handle });
      setFeedback(`Switched to ${win.title}`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Switch failed');
    }
  };

  const confirmPowerAction = async () => {
    if (!pendingPower) return;
    const action = pendingPower;
    setPendingPower(null);
    try {
      const res = await sendCommand<{ message?: string; executed?: boolean }>('system.power', {
        action,
        confirmed: true,
      });
      setFeedback(res.message || `Executed '${action}' command.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Power action failed');
    }
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Telemetry Cards */}
      <section className="grid grid-cols-2 gap-3">
        <div className="surface-panel p-4">
          <div className="flex items-center gap-2 text-xs text-[#9BA8A2]">
            <Cpu className="h-4 w-4 text-emerald-400" />
            <span>CPU Load</span>
          </div>
          <div className="font-mono-num mt-2 text-2xl font-semibold text-[#F2F5F3]">
            {telemetry ? `${telemetry.cpu_percent}%` : '--'}
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1F2824]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.min(100, telemetry?.cpu_percent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="surface-panel p-4">
          <div className="flex items-center gap-2 text-xs text-[#9BA8A2]">
            <HardDrive className="h-4 w-4 text-emerald-400" />
            <span>Memory</span>
          </div>
          <div className="font-mono-num mt-2 text-2xl font-semibold text-[#F2F5F3]">
            {telemetry ? `${telemetry.memory_percent}%` : '--'}
          </div>
          <div className="font-mono-num mt-1 text-[11px] text-[#9BA8A2]">
            {telemetry ? `${telemetry.memory_used_gb} / ${telemetry.memory_total_gb} GB` : '--'}
          </div>
        </div>
      </section>

      {/* Power Controls (Explicit Confirmation Required) */}
      <section className="surface-panel p-4">
        <h2 className="mb-3 text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">
          Power Controls (Confirmation Required)
        </h2>
        <div className="grid grid-cols-2 gap-2.5">
          {[
            { id: 'lock' as PowerAction, label: 'Lock PC', icon: Lock, tone: 'text-[#F2F5F3]' },
            { id: 'sleep' as PowerAction, label: 'Sleep', icon: Moon, tone: 'text-[#F2F5F3]' },
            { id: 'restart' as PowerAction, label: 'Restart', icon: RotateCcw, tone: 'text-amber-300' },
            { id: 'shutdown' as PowerAction, label: 'Shutdown', icon: Power, tone: 'text-red-300' },
          ].map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setPendingPower(btn.id)}
                className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#181F1C] text-xs font-semibold transition-colors active:bg-[#26322D] ${btn.tone}`}
              >
                <Icon className="h-4 w-4" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Approved Applications Launcher */}
      <section className="surface-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">Approved Applications</h2>
          <span className="text-[11px] text-[#64726C]">Allowlist Only</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {approvedApps.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => handleLaunchApp(app)}
              className="flex min-h-[46px] items-center justify-between rounded-xl border border-white/[0.07] bg-[#181F1C] px-3 text-left text-xs font-medium text-[#F2F5F3] active:bg-emerald-500/15"
            >
              <span className="truncate">{app.name}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            </button>
          ))}
        </div>
      </section>

      {/* Window Switcher (Windows 10/11) */}
      {windows.length > 0 && (
        <section className="surface-panel p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">Open Windows</h2>
            <button type="button" onClick={loadSystemLists} className="text-xs text-emerald-400">
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-2">
            {windows.slice(0, 8).map((w) => (
              <button
                key={w.handle}
                type="button"
                onClick={() => handleSwitchWindow(w)}
                className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3 text-left text-xs ${
                  w.is_active
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-white/[0.06] bg-[#181F1C] text-[#F2F5F3]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <AppWindow className="h-4 w-4 shrink-0 text-[#9BA8A2]" />
                  <span className="truncate">{w.title}</span>
                </div>
                <span className="ml-2 shrink-0 text-[10px] text-[#9BA8A2]">{w.process_name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Running Processes */}
      <section className="surface-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">Top Running Processes</h2>
          <button
            type="button"
            onClick={() => {
              refreshTelemetry();
              loadSystemLists();
            }}
            className="text-xs text-emerald-400"
          >
            Refresh
          </button>
        </div>
        <div className="space-y-1.5">
          {runningApps.slice(0, 8).map((proc) => (
            <div
              key={proc.pid}
              className="flex items-center justify-between rounded-lg bg-[#181F1C]/60 px-3 py-2 text-xs"
            >
              <span className="truncate text-[#F2F5F3]">{proc.name}</span>
              <span className="font-mono-num shrink-0 text-[#9BA8A2]">{proc.memory_mb} MB</span>
            </div>
          ))}
        </div>
      </section>

      {/* Power Confirmation Modal */}
      {pendingPower && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm">
          <div className="surface-panel w-full max-w-sm space-y-4 p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold capitalize text-[#F2F5F3]">Confirm {pendingPower}</h3>
                <p className="text-xs text-[#9BA8A2]">This will immediately {pendingPower} your Windows laptop.</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPendingPower(null)}
                className="min-h-[46px] rounded-xl border border-white/10 bg-[#181F1C] text-xs font-semibold text-[#F2F5F3]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPowerAction}
                className="min-h-[46px] rounded-xl bg-red-500 text-xs font-semibold text-white hover:bg-red-400"
              >
                Confirm {pendingPower}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
