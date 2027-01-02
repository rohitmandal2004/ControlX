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
} from 'lucide-react';
import { ApprovedApp, RunningAppInfo, WindowInfo } from '../../../../shared/protocol/types';
import { useControlX } from '../contexts/ControlXContext';
import { renderAppBrandIcon } from '../components/BrandIcons';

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

  useEffect(() => {
    if (!pendingPower) return;
    const closer = () => {
      setPendingPower(null);
      return true;
    };
    window.__controlxCloseModal = closer;
    return () => {
      if (window.__controlxCloseModal === closer) {
        window.__controlxCloseModal = null;
      }
    };
  }, [pendingPower]);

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
        <div className="rounded-[15px] border border-[#0A84FF]/28 bg-[#0A84FF]/14 px-4 py-3 text-[13px] text-sky-100">
          {feedback}
        </div>
      )}

      {/* Telemetry Cards */}
      <section className="grid grid-cols-2 gap-3">
        <div className="ios-card p-4">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-white/55">
            <Cpu className="h-4 w-4 text-[#0A84FF]" />
            <span>CPU Load</span>
          </div>
          <div className="font-mono-num mt-2 text-[26px] font-bold tracking-tight text-white">
            {telemetry ? `${telemetry.cpu_percent}%` : '--'}
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-[#0A84FF] transition-[width] duration-200"
              style={{ width: `${Math.min(100, telemetry?.cpu_percent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="ios-card p-4">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-white/55">
            <HardDrive className="h-4 w-4 text-[#30D158]" />
            <span>Memory</span>
          </div>
          <div className="font-mono-num mt-2 text-[26px] font-bold tracking-tight text-white">
            {telemetry ? `${telemetry.memory_percent}%` : '--'}
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-[#30D158] transition-[width] duration-200"
              style={{ width: `${Math.min(100, telemetry?.memory_percent ?? 0)}%` }}
            />
          </div>
          <div className="font-mono-num mt-1.5 text-[11px] text-white/48">
            {telemetry ? `${telemetry.memory_used_gb} / ${telemetry.memory_total_gb} GB` : '--'}
          </div>
        </div>
      </section>

      {/* Power Controls */}
      <section className="ios-card p-4">
        <h2 className="ios-section-label mb-3">Power Controls</h2>
        <div className="grid grid-cols-2 gap-2.5">
          {[
            { id: 'lock' as PowerAction, label: 'Lock PC', icon: Lock, tone: 'text-white bg-[#2C2C2E]' },
            { id: 'sleep' as PowerAction, label: 'Sleep', icon: Moon, tone: 'text-[#0A84FF] bg-[#0A84FF]/15' },
            { id: 'restart' as PowerAction, label: 'Restart', icon: RotateCcw, tone: 'text-[#FF9F0A] bg-[#FF9F0A]/15' },
            { id: 'shutdown' as PowerAction, label: 'Shut Down', icon: Power, tone: 'text-[#FF453A] bg-[#FF453A]/15' },
          ].map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setPendingPower(btn.id)}
                className={`ios-press flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] text-[13.5px] font-semibold ${btn.tone}`}
              >
                <Icon className="h-4 w-4" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quick Launch */}
      <section className="ios-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="ios-section-label">Quick Launch</h2>
          <span className="text-[11px] font-medium text-white/40">Allowlisted</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {approvedApps.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => handleLaunchApp(app)}
              className="ios-glass-pill ios-press flex min-h-[50px] items-center gap-2.5 rounded-[16px] px-3 text-left text-[13px] font-semibold text-white"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-black/40 border border-white/10">
                {renderAppBrandIcon(app.id || app.name, 'h-[18px] w-[18px]')}
              </span>
              <span className="min-w-0 flex-1 truncate">{app.name}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-white/35" />
            </button>
          ))}
        </div>
      </section>

      {/* Open Windows */}
      {windows.length > 0 && (
        <section className="ios-card overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-2">
            <h2 className="ios-section-label">Open Windows</h2>
            <button type="button" onClick={loadSystemLists} className="ios-press text-[#0A84FF]">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
          <div className="divide-y divide-white/[0.07]">
            {windows.slice(0, 8).map((w) => (
              <button
                key={w.handle}
                type="button"
                onClick={() => handleSwitchWindow(w)}
                className={`ios-press flex min-h-[48px] w-full items-center justify-between px-4 text-left text-[13.5px] ${
                  w.is_active ? 'bg-[#0A84FF]/14 text-white' : 'text-white/85'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <AppWindow className={`h-4 w-4 shrink-0 ${w.is_active ? 'text-[#0A84FF]' : 'text-white/45'}`} />
                  <span className="truncate font-medium">{w.title}</span>
                </div>
                <span className="ml-2 shrink-0 text-[11px] text-white/45">{w.process_name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Top Running Processes */}
      <section className="ios-card overflow-hidden">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <h2 className="ios-section-label">Top Processes</h2>
          <button
            type="button"
            onClick={() => {
              refreshTelemetry();
              loadSystemLists();
            }}
            className="ios-press text-[12.5px] font-semibold text-[#0A84FF]"
          >
            Refresh
          </button>
        </div>
        <div className="divide-y divide-white/[0.07]">
          {runningApps.slice(0, 8).map((proc) => (
            <div key={proc.pid} className="flex items-center justify-between px-4 py-3 text-[13.5px]">
              <span className="truncate text-white/90">{proc.name}</span>
              <span className="font-mono-num shrink-0 text-[12px] text-white/50">{proc.memory_mb} MB</span>
            </div>
          ))}
        </div>
      </section>

      {/* Authentic Frosted iOS Action Sheet */}
      {pendingPower && (
        <div
          onClick={() => setPendingPower(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 pb-7 backdrop-blur-[2px]"
        >
          <div onClick={(e) => e.stopPropagation()} className="ios-sheet-rise w-full max-w-md space-y-2.5">
            <div className="ios-sheet overflow-hidden rounded-[20px] text-center">
              <div className="border-b border-white/[0.1] px-5 py-4">
                <div className="text-[13.5px] font-semibold capitalize text-white">Confirm {pendingPower}</div>
                <p className="mt-1 text-[12.5px] text-white/55">
                  This will immediately {pendingPower} your Windows laptop.
                </p>
              </div>
              <button
                type="button"
                onClick={confirmPowerAction}
                className="ios-press flex min-h-[56px] w-full items-center justify-center text-[17px] font-semibold capitalize text-[#FF453A]"
              >
                {pendingPower} Laptop
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPendingPower(null)}
              className="ios-sheet ios-press flex min-h-[56px] w-full items-center justify-center rounded-[20px] text-[17px] font-semibold text-[#0A84FF]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
