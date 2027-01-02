import React, { useEffect, useRef, useState } from 'react';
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
import { useWakeLock } from '../hooks/useWakeLock';
import { hasNativeAndroidBridge, setNativeVolumeKeysEnabled } from '../services/nativeBridge';

export const PresentationPage: React.FC = () => {
  const { sendCommand, sendFast, touchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);
  useWakeLock(touchpadPrefs.keepAwake);

  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const laserDotRef = useRef<HTMLDivElement | null>(null);
  const lastLaserSent = useRef(0);
  const isNativeAndroid = hasNativeAndroidBridge();

  useEffect(() => {
    if (!isNativeAndroid) return;
    setNativeVolumeKeysEnabled(true);
    const onHwVolume = (ev: Event) => {
      const dir = (ev as CustomEvent<'up' | 'down'>).detail;
      haptic(14);
      sendCommand('presentation.action', { action: dir === 'down' ? 'next' : 'previous' }).catch(() => {});
    };
    window.addEventListener('controlx-hw-volume', onHwVolume);
    return () => {
      window.removeEventListener('controlx-hw-volume', onHwVolume);
      setNativeVolumeKeysEnabled(false);
    };
  }, [isNativeAndroid, haptic, sendCommand]);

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

    if (laserDotRef.current) {
      laserDotRef.current.style.opacity = active ? '1' : '0';
      laserDotRef.current.style.transform = `translate3d(${x * rect.width - 10}px, ${y * rect.height - 10}px, 0)`;
    }

    const now = Date.now();
    if (!active || now - lastLaserSent.current >= 16) {
      lastLaserSent.current = now;
      sendFast('presentation.laser', { x, y, active });
    }
  };

  return (
    <div className="space-y-4">
      {/* Slide Timer */}
      <section className="ios-card-elevated flex items-center justify-between p-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-[#30D158]/16 text-[#30D158]">
            <Timer className="h-5 w-5" />
          </div>
          <div>
            <div className="ios-section-label">Slide Timer</div>
            <div className="font-mono-num text-[26px] font-bold tracking-tight text-white">
              {formatTimer(elapsedSec)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTimerRunning((r) => !r)}
            className={`ios-press min-h-[38px] rounded-full px-4 text-[13px] font-semibold ${
              timerRunning ? 'bg-[#FF9F0A]/20 text-[#FF9F0A]' : 'bg-[#30D158]/20 text-[#30D158]'
            }`}
          >
            {timerRunning ? 'Pause' : 'Start'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTimerRunning(false);
              setElapsedSec(0);
            }}
            className="ios-press flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-white/75"
            aria-label="Reset timer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Slideshow Controls */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => trigger('start')}
          className="ios-press flex min-h-[46px] items-center justify-center gap-1.5 rounded-[15px] bg-[#30D158]/16 text-[13.5px] font-semibold text-[#30D158]"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          <span>Start</span>
        </button>
        <button
          type="button"
          onClick={() => trigger('black_screen')}
          className="ios-card ios-press flex min-h-[46px] items-center justify-center gap-1.5 rounded-[15px] text-[13.5px] font-semibold text-white"
        >
          <MonitorOff className="h-3.5 w-3.5 text-white/70" />
          <span>Blank</span>
        </button>
        <button
          type="button"
          onClick={() => trigger('exit')}
          className="ios-press flex min-h-[46px] items-center justify-center gap-1.5 rounded-[15px] bg-[#FF453A]/16 text-[13.5px] font-semibold text-[#FF453A]"
        >
          <Square className="h-3.5 w-3.5 fill-current" />
          <span>Exit</span>
        </button>
      </div>

      {/* Large Thumb-Friendly Slide Paddles */}
      <div className="space-y-2">
        {isNativeAndroid && (
          <div className="px-1 text-center text-[11.5px] font-medium text-[#0A84FF]">
            Phone Volume buttons active · Vol Down = Next · Vol Up = Previous
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => trigger('previous')}
            className="ios-card ios-press-strong flex min-h-[128px] flex-col items-center justify-center gap-2 text-white"
          >
            <ChevronLeft className="h-8 w-8 text-white/75" />
            <span className="text-[15.5px] font-semibold tracking-[-0.015em]">Previous</span>
          </button>
          <button
            type="button"
            onClick={() => trigger('next')}
            className="ios-btn-primary ios-press-strong flex min-h-[128px] flex-col items-center justify-center gap-2 rounded-[22px]"
          >
            <ChevronRight className="h-8 w-8" />
            <span className="text-[15.5px] font-semibold tracking-[-0.015em]">Next Slide</span>
          </button>
        </div>
      </div>

      {/* Matte Laser Pointer Pad */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1.5">
          <div className="flex items-center gap-1.5">
            <Crosshair className="h-3.5 w-3.5 text-[#FF453A]" />
            <span className="ios-section-label">Laser Pointer</span>
          </div>
          <button
            type="button"
            onClick={() => trigger('fullscreen')}
            className="ios-press inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#0A84FF]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Fullscreen</span>
          </button>
        </div>

        <div
          onTouchStart={(e) => handleLaserTouch(e, true)}
          onTouchMove={(e) => handleLaserTouch(e, true)}
          onTouchEnd={(e) => handleLaserTouch(e, false)}
          className="ios-trackpad relative h-44 touch-none overflow-hidden select-none"
        >
          <div className="pointer-events-none flex h-full items-center justify-center text-[12.5px] font-medium text-white/40">
            Touch and drag to aim laser pointer
          </div>
          <div
            ref={laserDotRef}
            style={{ opacity: 0, willChange: 'transform, opacity' }}
            className="pointer-events-none absolute top-0 left-0 h-5 w-5 rounded-full bg-[#FF453A] ring-4 ring-[#FF453A]/30"
          />
        </div>
      </section>
    </div>
  );
};
