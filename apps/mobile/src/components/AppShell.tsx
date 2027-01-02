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
import { ControlXLogo } from './ControlXLogo';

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
        <header className="ios-bar-top safe-pt z-20 flex shrink-0 items-center justify-between gap-2 px-4 pb-3">
          <button
            type="button"
            onClick={() => setScreen('dashboard')}
            className="ios-press flex min-w-0 items-center gap-3 text-left"
          >
            <ControlXLogo className="h-12 w-12 shrink-0 drop-shadow-[0_3px_10px_rgba(0,0,0,0.5)]" />
            <div className="min-w-0">
              <div className="font-display text-[20px] font-bold tracking-[-0.03em] text-white leading-tight">
                Click-It
              </div>
              <div className="max-w-[140px] truncate text-[12px] font-medium text-white/50">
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
        <div className="mx-4 mt-2.5 flex shrink-0 items-center justify-between gap-2 rounded-[16px] border border-[#FF453A]/30 bg-[#FF453A]/14 px-3.5 py-2.5 text-[12px] text-red-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF453A]" />
            <span>{lastError}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            className="ios-press rounded-full p-1 text-red-200/80 hover:text-white"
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
        <div key={screen} className={isTrackpad ? 'flex min-h-0 flex-1 flex-col' : 'ios-screen-enter h-full'}>
          {children}
        </div>
      </main>

      {!hideChrome && (
        <nav
          aria-label="Primary navigation"
          className="ios-tab-bar safe-pb z-30 shrink-0 px-2 pt-1.5"
        >
          <div className="grid grid-cols-6 gap-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`ios-press-strong flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-[14px] py-1 text-[10px] font-semibold tracking-[-0.01em] transition-colors ${
                    active ? 'text-[#0A84FF]' : 'text-white/48'
                  }`}
                >
                  <span
                    className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors duration-150 ${
                      active ? 'bg-[#0A84FF]/16' : 'bg-transparent'
                    }`}
                  >
                    <Icon className={`h-[19px] w-[19px] ${active ? 'stroke-[2.2]' : 'stroke-[1.85]'}`} />
                  </span>
                  <span className="leading-none">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
