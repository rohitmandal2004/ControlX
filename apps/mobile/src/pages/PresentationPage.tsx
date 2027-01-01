import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Square,
  Timer,
  RotateCcw,
  Crosshair,
  Maximize2,
  MonitorOff,
} from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';

export const PresentationPage: React.FC = () => {
  const { sendCommand, sendFast, touchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);

  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [laserActive, setLaserActive] = useState(false);
  const [laserPos, setLaserPos] = useState({ x: 0.5, y: 0.5 });

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const trigger = (action: string) => {
    haptic(14);
    sendCommand('presentation.action', { action }).catch(() => {});
  };

  const handleLaserTouch = (e: React.TouchEvent<HTMLDivElement>, active: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const touch = e.touches[0] || e.changedTouches[0];
    if (!touch) return;
    const x = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (touch.clientY - rect.top) / rect.height));
    setLaserActive(active);
    setLaserPos({ x, y });
    sendFast('presentation.laser', { x, y, active });
  };

  return (
    <div className="space-y-4">
      {/* Presentation Timer */}
      <section className="surface-panel flex items-center justify-between p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
            <Timer className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-[#9BA8A2] uppercase">Slide Timer</div>
            <div className="font-mono-num text-2xl font-semibold text-[#F2F5F3]">{formatTimer(elapsedSec)}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTimerRunning((r) => !r)}
            className="min-h-[40px] rounded-xl bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-300"
          >
            {timerRunning ? 'Pause' : 'Start'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTimerRunning(false);
              setElapsedSec(0);
            }}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#181F1C] text-[#9BA8A2]"
            aria-label="Reset timer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Slideshow Controls */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => trigger('start')}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-xs font-semibold text-emerald-300"
        >
          <Play className="h-3.5 w-3.5" />
          <span>Start (F5)</span>
        </button>
        <button
          type="button"
          onClick={() => trigger('black_screen')}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#181F1C] text-xs font-semibold text-[#F2F5F3]"
        >
          <MonitorOff className="h-3.5 w-3.5" />
          <span>Blank (B)</span>
        </button>
        <button
          type="button"
          onClick={() => trigger('exit')}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs font-semibold text-red-300"
        >
          <Square className="h-3.5 w-3.5" />
          <span>Exit (Esc)</span>
        </button>
      </div>

      {/* Oversized Slide Navigation Buttons */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => trigger('previous')}
          className="surface-panel flex min-h-[120px] flex-col items-center justify-center gap-2 text-[#F2F5F3] active:bg-[#1F2824]"
        >
          <ChevronLeft className="h-8 w-8 text-[#9BA8A2]" />
          <span className="text-sm font-semibold">Previous</span>
        </button>
        <button
          type="button"
          onClick={() => trigger('next')}
          className="flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-[1.25rem] bg-emerald-500 text-[#06120D] shadow-[0_8px_24px_rgba(16,185,129,0.22)] active:bg-emerald-600"
        >
          <ChevronRight className="h-8 w-8" />
          <span className="text-sm font-semibold">Next Slide</span>
        </button>
      </div>

      {/* Laser Pointer Pad */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">
            <Crosshair className="h-3.5 w-3.5 text-emerald-400" />
            <span>Laser Pointer Pad</span>
          </div>
          <button
            type="button"
            onClick={() => trigger('fullscreen')}
            className="inline-flex items-center gap-1 text-xs text-emerald-400"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Fullscreen</span>
          </button>
        </div>

        <div
          onTouchStart={(e) => handleLaserTouch(e, true)}
          onTouchMove={(e) => handleLaserTouch(e, true)}
          onTouchEnd={(e) => handleLaserTouch(e, false)}
          className="surface-panel relative h-44 touch-none overflow-hidden select-none"
        >
          <div className="pointer-events-none flex h-full items-center justify-center text-xs text-[#64726C]">
            Touch and drag to aim cursor / laser pointer
          </div>
          {laserActive && (
            <div
              className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_16px_rgba(239,68,68,0.9)]"
              style={{ left: `${laserPos.x * 100}%`, top: `${laserPos.y * 100}%` }}
            />
          )}
        </div>
      </section>
    </div>
  );
};
