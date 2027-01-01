import React from 'react';
import {
  LayoutGrid,
  MousePointer2,
  Keyboard,
  Volume2,
  Monitor,
  Settings,
  AlertTriangle,
  X,
} from 'lucide-react';
import { ScreenId, useControlX } from '../contexts/ControlXContext';
import { StatusBadge } from './StatusBadge';

const NAV_ITEMS: Array<{ id: ScreenId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Home', icon: LayoutGrid },
  { id: 'touchpad', label: 'Trackpad', icon: MousePointer2 },
  { id: 'keyboard', label: 'Keys', icon: Keyboard },
  { id: 'media', label: 'Media', icon: Volume2 },
  { id: 'screen', label: 'Screen', icon: Monitor },
  { id: 'settings', label: 'Security', icon: Settings },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { screen, setScreen, connectionState, latencyMs, session, lastError, clearError } = useControlX();
  const hideChrome = screen === 'welcome' || screen === 'pair';

  return (
    <div className="mx-auto flex h-full max-w-lg flex-col bg-[#0A0D0C]">
      {!hideChrome && (
        <header className="safe-pt sticky top-0 z-20 flex items-center justify-between border-b border-white/[0.06] bg-[#0A0D0C]/90 px-4 pb-3 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setScreen('dashboard')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/40 bg-[#111614]">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-[#F2F5F3]">ControlX</div>
              <div className="text-[11px] text-[#9BA8A2]">{session?.laptop_name || 'No Laptop Linked'}</div>
            </div>
          </button>
          <StatusBadge
            state={connectionState}
            latencyMs={latencyMs}
            networkMode={session?.network_mode}
          />
        </header>
      )}

      {lastError && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{lastError}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            className="rounded-lg p-1 text-red-300 hover:bg-red-500/20"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <main className={`flex-1 overflow-y-auto ${hideChrome ? '' : 'px-4 py-4 pb-24'}`}>
        {children}
      </main>

      {!hideChrome && (
        <nav
          aria-label="Primary navigation"
          className="glass-dock safe-pb fixed bottom-0 left-1/2 z-30 w-full max-w-lg -translate-x-1/2 px-2 pt-2"
        >
          <div className="grid grid-cols-6 gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'text-[#9BA8A2] hover:bg-white/[0.04] hover:text-[#F2F5F3]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
