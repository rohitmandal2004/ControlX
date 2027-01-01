import React, { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Hand, MousePointerClick } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';
import { useWakeLock } from '../hooks/useWakeLock';
import { IOSSwitch } from '../components/IOSControls';

export const TouchpadPage: React.FC = () => {
  const { sendFast, sendCommand, touchpadPrefs, updateTouchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);
  useWakeLock(touchpadPrefs.keepAwake);

  const [dragLocked, setDragLocked] = useState(false);
  const dragLockedRef = useRef(false);
  const [showSettings, setShowSettings] = useState(false);
  const [gestureHint, setGestureHint] = useState('1-finger move · Tap click · 2-finger scroll');
  const gestureHintRef = useRef(gestureHint);

  // Direct DOM ref for touch indicator — ZERO React re-renders during finger movement!
  const dotRef = useRef<HTMLDivElement | null>(null);

  const setHintIfChanged = (next: string) => {
    if (gestureHintRef.current !== next) {
      gestureHintRef.current = next;
      setGestureHint(next);
    }
  };

  useEffect(() => {
    dragLockedRef.current = dragLocked;
  }, [dragLocked]);

  useEffect(() => {
    return () => {
      if (dragLockedRef.current) {
        sendCommand('mouse.drag', { state: 'end', button: 'left' }).catch(() => {});
      }
    };
  }, [sendCommand]);

  const touchState = useRef<{
    activeCount: number;
    maxCount: number;
    startTime: number;
    lastTapTime: number;
    moved: boolean;
    lastX: number;
    lastY: number;
    lastMidX: number;
    lastMidY: number;
    accumDx: number;
    accumDy: number;
    accumScrollX: number;
    accumScrollY: number;
    rafId: number | null;
    padRect: DOMRect | null;
  }>({
    activeCount: 0,
    maxCount: 0,
    startTime: 0,
    lastTapTime: 0,
    moved: false,
    lastX: 0,
    lastY: 0,
    lastMidX: 0,
    lastMidY: 0,
    accumDx: 0,
    accumDy: 0,
    accumScrollX: 0,
    accumScrollY: 0,
    rafId: null,
    padRect: null,
  });

  const flushFrame = () => {
    const st = touchState.current;
    st.rafId = null;

    if (Math.abs(st.accumDx) >= 0.2 || Math.abs(st.accumDy) >= 0.2) {
      const dx = st.accumDx;
      const dy = st.accumDy;
      st.accumDx = 0;
      st.accumDy = 0;
      if (dragLockedRef.current) {
        sendFast('mouse.drag', { state: 'move', dx, dy });
      } else {
        sendFast('mouse.move', { dx, dy });
      }
    }

    if (Math.abs(st.accumScrollX) >= 0.2 || Math.abs(st.accumScrollY) >= 0.2) {
      const sdx = st.accumScrollX;
      const sdy = st.accumScrollY;
      st.accumScrollX = 0;
      st.accumScrollY = 0;
      sendFast('mouse.scroll', { dx: sdx, dy: sdy });
    }
  };

  const scheduleFlush = () => {
    if (touchState.current.rafId === null) {
      touchState.current.rafId = requestAnimationFrame(flushFrame);
    }
  };

  const moveDotDirect = (clientX: number, clientY: number, visible: boolean) => {
    const dot = dotRef.current;
    const rect = touchState.current.padRect;
    if (!dot) return;
    if (!visible || !rect) {
      dot.style.opacity = '0';
      return;
    }
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    dot.style.opacity = '1';
    dot.style.transform = `translate3d(${x - 24}px, ${y - 24}px, 0)`;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = touchState.current;
    st.padRect = e.currentTarget.getBoundingClientRect();
    st.activeCount = e.touches.length;
    st.maxCount = Math.max(st.maxCount, e.touches.length);

    if (e.touches.length >= 1) {
      moveDotDirect(e.touches[0].clientX, e.touches[0].clientY, true);
    }
    if (e.touches.length === 1) {
      st.startTime = Date.now();
      st.moved = false;
      st.lastX = e.touches[0].clientX;
      st.lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      st.lastMidX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      st.lastMidY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = touchState.current;
    if (e.touches.length >= 1) {
      moveDotDirect(e.touches[0].clientX, e.touches[0].clientY, true);
    }
    if (e.touches.length === 1 && st.maxCount === 1) {
      const dx = e.touches[0].clientX - st.lastX;
      const dy = e.touches[0].clientY - st.lastY;
      st.lastX = e.touches[0].clientX;
      st.lastY = e.touches[0].clientY;
      if (Math.hypot(dx, dy) > 1.5) {
        st.moved = true;
      }
      const speed = Math.hypot(dx, dy);
      const accelFactor = touchpadPrefs.acceleration ? 1 + Math.min(2.2, speed * 0.045) : 1;
      const mult = touchpadPrefs.sensitivity * accelFactor;
      st.accumDx += dx * mult;
      st.accumDy += dy * mult;
      scheduleFlush();
    } else if (e.touches.length === 2) {
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dx = midX - st.lastMidX;
      const dy = midY - st.lastMidY;
      st.lastMidX = midX;
      st.lastMidY = midY;
      if (Math.hypot(dx, dy) > 1.5) {
        st.moved = true;
        const dir = touchpadPrefs.naturalScroll ? 1 : -1;
        st.accumScrollX += dx * 0.6 * dir;
        st.accumScrollY += dy * 0.8 * dir;
        scheduleFlush();
        setHintIfChanged('Two-finger scrolling');
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = touchState.current;
    if (e.touches.length > 0) {
      moveDotDirect(e.touches[0].clientX, e.touches[0].clientY, true);
      return;
    }
    moveDotDirect(0, 0, false);

    const elapsed = Date.now() - st.startTime;
    if (!st.moved && elapsed < 260) {
      if (st.maxCount === 2) {
        haptic([12, 30, 12]);
        sendCommand('mouse.click', { button: 'right', double: false }).catch(() => {});
        setHintIfChanged('Right click');
      } else if (st.maxCount === 1) {
        const now = Date.now();
        const isDouble = now - st.lastTapTime < 280;
        st.lastTapTime = isDouble ? 0 : now;
        haptic(10);
        sendCommand('mouse.click', { button: 'left', double: isDouble }).catch(() => {});
        setHintIfChanged(isDouble ? 'Double click' : 'Left click');
      }
    }
    st.activeCount = 0;
    st.maxCount = 0;
  };

  const toggleDragLock = async () => {
    const next = !dragLocked;
    haptic(16);
    setDragLocked(next);
    try {
      await sendCommand('mouse.drag', { state: next ? 'start' : 'end', button: 'left' });
      setHintIfChanged(next ? 'Drag locked — slide finger to move' : 'Drag released');
    } catch {
      setDragLocked(!next);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Top Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggleDragLock}
          className={`ios-press inline-flex min-h-[38px] items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold ${
            dragLocked ? 'bg-[#0A84FF] text-white' : 'bg-[#1C1C1E] text-white/80 border border-white/10'
          }`}
        >
          <Hand className="h-4 w-4" />
          <span>{dragLocked ? 'Drag Locked' : 'Drag Mode'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSettings((s) => !s)}
          className={`ios-press inline-flex min-h-[38px] items-center gap-2 rounded-full border px-3.5 text-[13px] font-semibold ${
            showSettings
              ? 'border-[#0A84FF]/50 bg-[#0A84FF]/15 text-[#0A84FF]'
              : 'border-white/10 bg-[#1C1C1E] text-white/80'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4 text-[#0A84FF]" />
          <span className="font-mono-num">{touchpadPrefs.sensitivity.toFixed(1)}x</span>
        </button>
      </div>

      {showSettings && (
        <div className="ios-card shrink-0 space-y-3 p-4 text-[13px]">
          <div>
            <div className="mb-2 flex justify-between text-white/75">
              <span className="font-medium">Tracking Speed</span>
              <span className="font-mono-num font-semibold text-[#0A84FF]">
                {touchpadPrefs.sensitivity.toFixed(1)}x
              </span>
            </div>
            <input
              type="range"
              min="0.5"
              max="3.5"
              step="0.1"
              value={touchpadPrefs.sensitivity}
              onChange={(e) => updateTouchpadPrefs({ sensitivity: parseFloat(e.target.value) })}
              className="ios-slider w-full"
            />
          </div>
          <div className="divide-y divide-white/[0.08]">
            <div className="flex items-center justify-between py-2">
              <span className="text-white/90">Pointer Acceleration</span>
              <IOSSwitch
                checked={touchpadPrefs.acceleration}
                onChange={(v) => updateTouchpadPrefs({ acceleration: v })}
                ariaLabel="Pointer Acceleration"
              />
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-white/90">Natural Scrolling</span>
              <IOSSwitch
                checked={touchpadPrefs.naturalScroll}
                onChange={(v) => updateTouchpadPrefs({ naturalScroll: v })}
                ariaLabel="Natural Scrolling"
              />
            </div>
            <div className="flex items-center justify-between pt-2">
              <span className="text-white/90">Haptic Feedback</span>
              <IOSSwitch
                checked={touchpadPrefs.haptics}
                onChange={(v) => updateTouchpadPrefs({ haptics: v })}
                ariaLabel="Haptic Feedback"
              />
            </div>
          </div>
        </div>
      )}

      {/* Zero-Rerender Touchpad Surface */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className={`ios-trackpad relative flex min-h-0 flex-1 touch-none flex-col items-center justify-center overflow-hidden select-none ${
          dragLocked ? 'border-[#0A84FF]/60' : ''
        }`}
      >
        <div
          ref={dotRef}
          style={{ opacity: 0, willChange: 'transform, opacity' }}
          className="pointer-events-none absolute top-0 left-0 h-12 w-12 rounded-full border border-[#0A84FF]/60 bg-[#0A84FF]/20 transition-opacity duration-100"
        />
        <div className="pointer-events-none flex flex-col items-center gap-2 text-center">
          <MousePointerClick className="h-5 w-5 text-white/30" />
          <span className="text-[12px] font-medium text-white/40">{gestureHint}</span>
        </div>
      </div>

      {/* Physical-Style Mouse Paddles */}
      <div className="grid shrink-0 grid-cols-5 gap-2">
        <button
          type="button"
          onClick={() => {
            haptic(12);
            sendCommand('mouse.click', { button: 'left', double: false }).catch(() => {});
          }}
          className="ios-card ios-press col-span-2 flex min-h-[54px] items-center justify-center rounded-[16px] text-[14px] font-semibold text-white"
        >
          Left Click
        </button>
        <button
          type="button"
          onClick={() => {
            haptic(10);
            sendCommand('mouse.click', { button: 'middle', double: false }).catch(() => {});
          }}
          className="ios-card ios-press flex min-h-[54px] items-center justify-center rounded-[16px] text-[12px] font-semibold text-white/65"
        >
          Mid
        </button>
        <button
          type="button"
          onClick={() => {
            haptic([10, 25, 10]);
            sendCommand('mouse.click', { button: 'right', double: false }).catch(() => {});
          }}
          className="ios-card ios-press col-span-2 flex min-h-[54px] items-center justify-center rounded-[16px] text-[14px] font-semibold text-white"
        >
          Right Click
        </button>
      </div>
    </div>
  );
};
