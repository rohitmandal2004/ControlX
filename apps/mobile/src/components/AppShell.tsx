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
  { id: 'dashboard', label: 'Controls', icon: LayoutGrid },
  { id: 'touchpad', label: 'Trackpad', icon: MousePointer2 },
  { id: 'keyboard', label: 'Keys', icon: Keyboard },
  { id: 'media', label: 'Media', icon: Volume2 },
  { id: 'screen', label: 'Screen', icon: Monitor },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { screen, setScreen, connectionState, latencyMs, session, lastError, clearError } = useControlX();
  const hideChrome = screen === 'welcome' || screen === 'pair';
  const isTrackpad = screen === 'touchpad';

  return (
    <div className="mx-auto flex h-[100dvh] max-w-lg flex-col overflow-hidden bg-black">
      {!hideChrome && (
        <header className="ios-bar-top safe-pt z-20 flex shrink-0 items-center justify-between px-4 pb-2.5">
          <button
            type="button"
            onClick={() => setScreen('dashboard')}
            className="ios-press flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#1C1C1E] border border-white/10">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0A84FF]" />
            </div>
            <div>
              <div className="text-[15px] font-semibold tracking-[-0.02em] text-white leading-tight">ControlX</div>
              <div className="max-w-[130px] truncate text-[11px] text-white/50">
                {session?.laptop_name || 'Not Linked'}
              </div>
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
        <div className="mx-4 mt-2.5 flex shrink-0 items-center justify-between gap-2 rounded-[14px] border border-[#FF453A]/30 bg-[#FF453A]/15 px-3.5 py-2.5 text-xs text-red-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF453A]" />
            <span>{lastError}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            className="ios-press rounded-full p-1 text-red-200"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <main
        className={`flex-1 ${
          hideChrome
            ? 'overflow-y-auto'
            : isTrackpad
              ? 'flex flex-col overflow-hidden px-4 py-3'
              : 'overflow-y-auto px-4 py-4 pb-6'
        }`}
      >
        {children}
      </main>

      {!hideChrome && (
        <nav
          aria-label="Primary navigation"
          className="ios-tab-bar safe-pb z-30 shrink-0 px-1.5 pt-1.5"
        >
          <div className="grid grid-cols-6">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  className={`ios-press flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium ${
                    active ? 'text-[#0A84FF]' : 'text-white/50'
                  }`}
                >
                  <Icon className="h-[20px] w-[20px]" />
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
