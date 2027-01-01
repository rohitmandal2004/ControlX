import React, { useRef, useState } from 'react';
import { SlidersHorizontal, Hand, MousePointerClick } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';

export const TouchpadPage: React.FC = () => {
  const { sendFast, sendCommand, touchpadPrefs, updateTouchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);

  const [dragLocked, setDragLocked] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [gestureHint, setGestureHint] = useState('1-finger move · Tap click · 2-finger scroll/right-click');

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
    rafId: number | null;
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
    rafId: null,
  });

  const flushMove = () => {
    const st = touchState.current;
    st.rafId = null;
    if (Math.abs(st.accumDx) < 0.25 && Math.abs(st.accumDy) < 0.25) return;

    const dx = st.accumDx;
    const dy = st.accumDy;
    st.accumDx = 0;
    st.accumDy = 0;

    if (dragLocked) {
      sendFast('mouse.drag', { state: 'move', dx, dy });
    } else {
      sendFast('mouse.move', { dx, dy });
    }
  };

  const queueMove = (rawDx: number, rawDy: number) => {
    const speed = Math.hypot(rawDx, rawDy);
    const accelFactor = touchpadPrefs.acceleration ? 1 + Math.min(2.2, speed * 0.045) : 1;
    const mult = touchpadPrefs.sensitivity * accelFactor;
    touchState.current.accumDx += rawDx * mult;
    touchState.current.accumDy += rawDy * mult;

    if (touchState.current.rafId === null) {
      touchState.current.rafId = requestAnimationFrame(flushMove);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = touchState.current;
    st.activeCount = e.touches.length;
    st.maxCount = Math.max(st.maxCount, e.touches.length);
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
    if (e.touches.length === 1 && st.maxCount === 1) {
      const dx = e.touches[0].clientX - st.lastX;
      const dy = e.touches[0].clientY - st.lastY;
      st.lastX = e.touches[0].clientX;
      st.lastY = e.touches[0].clientY;
      if (Math.hypot(dx, dy) > 1.5) {
        st.moved = true;
      }
      queueMove(dx, dy);
    } else if (e.touches.length === 2) {
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dx = midX - st.lastMidX;
      const dy = midY - st.lastMidY;
      st.lastMidX = midX;
      st.lastMidY = midY;
      if (Math.hypot(dx, dy) > 2) {
        st.moved = true;
        const dir = touchpadPrefs.naturalScroll ? 1 : -1;
        sendFast('mouse.scroll', { dx: dx * 0.6 * dir, dy: dy * 0.8 * dir });
        setGestureHint('Two-finger scrolling');
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = touchState.current;
    if (e.touches.length > 0) return;

    const elapsed = Date.now() - st.startTime;
    if (!st.moved && elapsed < 260) {
      if (st.maxCount === 2) {
        haptic([12, 30, 12]);
        sendCommand('mouse.click', { button: 'right', double: false }).catch(() => {});
        setGestureHint('Right click');
      } else if (st.maxCount === 1) {
        const now = Date.now();
        const isDouble = now - st.lastTapTime < 280;
        st.lastTapTime = isDouble ? 0 : now;
        haptic(10);
        sendCommand('mouse.click', { button: 'left', double: isDouble }).catch(() => {});
        setGestureHint(isDouble ? 'Double click' : 'Left click');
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
      setGestureHint(next ? 'Drag active — slide finger to move' : 'Drag released');
    } catch {
      setDragLocked(!next);
    }
  };

  return (
    <div className="flex h-[calc(100vh-148px)] min-h-[460px] flex-col gap-3">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggleDragLock}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
            dragLocked
              ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
              : 'border-white/10 bg-[#111614] text-[#9BA8A2]'
          }`}
        >
          <Hand className="h-4 w-4" />
          <span>{dragLocked ? 'Drag Locked' : 'Drag Mode'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSettings((s) => !s)}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/10 bg-[#111614] px-3.5 text-xs font-medium text-[#9BA8A2] hover:text-[#F2F5F3]"
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Sensitivity {touchpadPrefs.sensitivity.toFixed(1)}x</span>
        </button>
      </div>

      {showSettings && (
        <div className="surface-panel space-y-3 p-4 text-xs">
          <div>
            <div className="mb-1.5 flex justify-between text-[#9BA8A2]">
              <span>Pointer Sensitivity</span>
              <span className="font-mono-num text-emerald-400">{touchpadPrefs.sensitivity.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="3.5"
              step="0.1"
              value={touchpadPrefs.sensitivity}
              onChange={(e) => updateTouchpadPrefs({ sensitivity: parseFloat(e.target.value) })}
              className="cx-slider w-full"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-[#9BA8A2]">
              <input
                type="checkbox"
                checked={touchpadPrefs.acceleration}
                onChange={(e) => updateTouchpadPrefs({ acceleration: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>Pointer Acceleration</span>
            </label>
            <label className="flex items-center gap-2 text-[#9BA8A2]">
              <input
                type="checkbox"
                checked={touchpadPrefs.haptics}
                onChange={(e) => updateTouchpadPrefs({ haptics: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>Haptics</span>
            </label>
          </div>
        </div>
      )}

      {/* Main Multi-Touch Pad Surface */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`surface-panel relative flex flex-1 touch-none flex-col items-center justify-center overflow-hidden select-none ${
          dragLocked ? 'border-emerald-500/50' : ''
        }`}
      >
        <div className="pointer-events-none flex flex-col items-center gap-2 text-center opacity-50">
          <MousePointerClick className="h-6 w-6 text-emerald-400" />
          <span className="text-xs text-[#9BA8A2]">{gestureHint}</span>
        </div>
      </div>

      {/* Physical-Style Mouse Click Buttons */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            haptic(12);
            sendCommand('mouse.click', { button: 'left', double: false }).catch(() => {});
          }}
          className="surface-panel flex min-h-[58px] items-center justify-center text-sm font-semibold text-[#F2F5F3] active:bg-[#1F2824]"
        >
          Left Click
        </button>
        <button
          type="button"
          onClick={() => {
            haptic([10, 25, 10]);
            sendCommand('mouse.click', { button: 'right', double: false }).catch(() => {});
          }}
          className="surface-panel flex min-h-[58px] items-center justify-center text-sm font-semibold text-[#F2F5F3] active:bg-[#1F2824]"
        >
          Right Click
        </button>
      </div>
    </div>
  );
};
