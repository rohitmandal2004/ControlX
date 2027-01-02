import React, { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Hand, MousePointerClick, ChevronUp, ChevronDown } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';
import { useWakeLock } from '../hooks/useWakeLock';
import { IOSSwitch } from '../components/IOSControls';

export const TouchpadPage: React.FC = () => {
  const { sendFast, sendCommand, touchpadPrefs, updateTouchpadPrefs, isMacHost } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);
  useWakeLock(touchpadPrefs.keepAwake);

  const [dragLocked, setDragLocked] = useState(false);
  const dragLockedRef = useRef(false);
  const [showSettings, setShowSettings] = useState(false);
  const [gestureHint, setGestureHint] = useState('1-finger move · double-tap-hold drag · 2-finger scroll');
  const gestureHintRef = useRef(gestureHint);

  // Direct DOM ref for touch indicator — ZERO React re-renders during finger movement!
  const dotRef = useRef<HTMLDivElement | null>(null);
  const momentumRef = useRef<{ vx: number; vy: number; rafId: number | null }>({
    vx: 0,
    vy: 0,
    rafId: null,
  });

  const stopMomentum = () => {
    const m = momentumRef.current;
    if (m.rafId !== null) {
      cancelAnimationFrame(m.rafId);
      m.rafId = null;
    }
    m.vx = 0;
    m.vy = 0;
  };

  const startMomentum = (vx: number, vy: number) => {
    stopMomentum();
    if (Math.hypot(vx, vy) < 1.1) return;
    momentumRef.current.vx = Math.max(-28, Math.min(28, vx));
    momentumRef.current.vy = Math.max(-28, Math.min(28, vy));
    const tick = () => {
      const m = momentumRef.current;
      m.vx *= 0.9;
      m.vy *= 0.9;
      if (Math.hypot(m.vx, m.vy) < 0.25) {
        m.rafId = null;
        m.vx = 0;
        m.vy = 0;
        return;
      }
      sendFast('mouse.scroll', { dx: m.vx, dy: m.vy });
      m.rafId = requestAnimationFrame(tick);
    };
    momentumRef.current.rafId = requestAnimationFrame(tick);
  };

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
      stopMomentum();
      if (dragLockedRef.current || touchState.current.tapHoldDragging) {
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
    tapHoldPending: boolean;
    tapHoldDragging: boolean;
    lastX: number;
    lastY: number;
    lastMidX: number;
    lastMidY: number;
    lastPinchDist: number;
    threeStartX: number;
    threeStartY: number;
    threeTriggered: boolean;
    accumDx: number;
    accumDy: number;
    accumScrollX: number;
    accumScrollY: number;
    velScrollX: number;
    velScrollY: number;
    accumZoom: number;
    rafId: number | null;
    padRect: DOMRect | null;
  }>({
    activeCount: 0,
    maxCount: 0,
    startTime: 0,
    lastTapTime: 0,
    moved: false,
    tapHoldPending: false,
    tapHoldDragging: false,
    lastX: 0,
    lastY: 0,
    lastMidX: 0,
    lastMidY: 0,
    lastPinchDist: 0,
    threeStartX: 0,
    threeStartY: 0,
    threeTriggered: false,
    accumDx: 0,
    accumDy: 0,
    accumScrollX: 0,
    accumScrollY: 0,
    velScrollX: 0,
    velScrollY: 0,
    accumZoom: 0,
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
      if (dragLockedRef.current || st.tapHoldDragging) {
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

    if (Math.abs(st.accumZoom) >= 1) {
      const zoomDelta = st.accumZoom;
      st.accumZoom = 0;
      sendFast('mouse.zoom', { delta: zoomDelta });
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
    stopMomentum();
    const st = touchState.current;
    st.padRect = e.currentTarget.getBoundingClientRect();
    st.activeCount = e.touches.length;
    st.maxCount = Math.max(st.maxCount, e.touches.length);

    if (e.touches.length >= 1) {
      moveDotDirect(e.touches[0].clientX, e.touches[0].clientY, true);
    }
    if (e.touches.length === 1) {
      const now = Date.now();
      st.startTime = now;
      st.moved = false;
      st.tapHoldPending = !dragLockedRef.current && now - st.lastTapTime < 260;
      st.tapHoldDragging = false;
      st.lastX = e.touches[0].clientX;
      st.lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      st.tapHoldPending = false;
      st.velScrollX = 0;
      st.velScrollY = 0;
      st.lastMidX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      st.lastMidY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      st.lastPinchDist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
    } else if (e.touches.length === 3) {
      st.threeStartX = (e.touches[0].clientX + e.touches[1].clientX + e.touches[2].clientX) / 3;
      st.threeStartY = (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3;
      st.threeTriggered = false;
      st.moved = true;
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
        if (st.tapHoldPending && !st.tapHoldDragging) {
          st.tapHoldDragging = true;
          haptic(14);
          sendCommand('mouse.drag', { state: 'start', button: 'left' }).catch(() => {});
          setHintIfChanged('Tap-hold dragging');
        }
      }
      const speed = Math.hypot(dx, dy);
      const accelFactor = touchpadPrefs.acceleration ? 1 + Math.min(2.2, speed * 0.045) : 1;
      const mult = touchpadPrefs.sensitivity * accelFactor;
      st.accumDx += dx * mult;
      st.accumDy += dy * mult;
      scheduleFlush();
    } else if (e.touches.length === 2 && st.maxCount === 2) {
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
      const dx = midX - st.lastMidX;
      const dy = midY - st.lastMidY;
      const distDelta = dist - st.lastPinchDist;
      st.lastMidX = midX;
      st.lastMidY = midY;
      st.lastPinchDist = dist;

      const moveMag = Math.hypot(dx, dy);
      if (Math.abs(distDelta) > moveMag * 1.15 && Math.abs(distDelta) > 2.2) {
        st.moved = true;
        st.accumZoom += distDelta * 0.14;
        scheduleFlush();
        setHintIfChanged(distDelta > 0 ? 'Pinch zoom in' : 'Pinch zoom out');
      } else if (moveMag > 1.5) {
        st.moved = true;
        // Standard scroll (naturalScroll=false): drag down (dy>0) -> Win32 negative wheel -> scrolls page DOWN.
        // Natural/reverse scroll (naturalScroll=true): drag up (dy<0) -> Win32 negative wheel -> scrolls page DOWN.
        const vDir = touchpadPrefs.naturalScroll ? 1 : -1;
        const hDir = touchpadPrefs.naturalScroll ? -1 : 1;
        const sx = dx * 0.6 * hDir;
        const sy = dy * 0.8 * vDir;
        st.accumScrollX += sx;
        st.accumScrollY += sy;
        st.velScrollX = st.velScrollX * 0.55 + sx * 0.45;
        st.velScrollY = st.velScrollY * 0.55 + sy * 0.45;
        scheduleFlush();
        setHintIfChanged(dy * vDir < 0 ? 'Scrolling down' : 'Scrolling up');
      }
    } else if (e.touches.length === 3 && !st.threeTriggered) {
      const midX = (e.touches[0].clientX + e.touches[1].clientX + e.touches[2].clientX) / 3;
      const midY = (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3;
      const dx3 = midX - st.threeStartX;
      const dy3 = midY - st.threeStartY;
      if (Math.hypot(dx3, dy3) >= 48) {
        st.threeTriggered = true;
        haptic([12, 24, 12]);
        if (Math.abs(dy3) >= Math.abs(dx3)) {
          if (dy3 < 0) {
            sendCommand('keyboard.shortcut', { keys: isMacHost ? ['ctrl', 'up'] : ['win', 'tab'] }).catch(() => {});
            setHintIfChanged(isMacHost ? '3-finger up · Mission Control' : '3-finger up · Task View');
          } else {
            sendCommand('keyboard.shortcut', { keys: isMacHost ? ['cmd', 'f3'] : ['win', 'd'] }).catch(() => {});
            setHintIfChanged('3-finger down · Show Desktop');
          }
        } else if (dx3 < 0) {
          sendCommand('keyboard.shortcut', { keys: isMacHost ? ['ctrl', 'right'] : ['ctrl', 'win', 'right'] }).catch(() => {});
          setHintIfChanged(isMacHost ? '3-finger left · Next Space' : '3-finger left · Next Desktop');
        } else {
          sendCommand('keyboard.shortcut', { keys: isMacHost ? ['ctrl', 'left'] : ['ctrl', 'win', 'left'] }).catch(() => {});
          setHintIfChanged(isMacHost ? '3-finger right · Previous Space' : '3-finger right · Previous Desktop');
        }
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

    if (st.tapHoldDragging) {
      st.tapHoldDragging = false;
      st.tapHoldPending = false;
      st.lastTapTime = 0;
      sendCommand('mouse.drag', { state: 'end', button: 'left' }).catch(() => {});
      setHintIfChanged('Dropped');
      st.activeCount = 0;
      st.maxCount = 0;
      return;
    }

    if (st.maxCount === 2 && st.moved && Math.hypot(st.velScrollX, st.velScrollY) > 1.1) {
      startMomentum(st.velScrollX, st.velScrollY);
    }
    st.velScrollX = 0;
    st.velScrollY = 0;
    st.tapHoldPending = false;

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

  const scrollStripLastY = useRef<number | null>(null);
  const scrollStripVelY = useRef<number>(0);
  const scrollThumbRef = useRef<HTMLDivElement | null>(null);

  const handleScrollStripStart = (e: React.TouchEvent<HTMLDivElement>) => {
    stopMomentum();
    if (e.touches.length === 0) return;
    scrollStripLastY.current = e.touches[0].clientY;
    scrollStripVelY.current = 0;
    if (scrollThumbRef.current) {
      scrollThumbRef.current.style.opacity = '1';
      const rect = e.currentTarget.getBoundingClientRect();
      const relY = Math.max(24, Math.min(rect.height - 24, e.touches[0].clientY - rect.top));
      scrollThumbRef.current.style.transform = `translate3d(0, ${relY - 22}px, 0)`;
    }
  };

  const handleScrollStripMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 0 || scrollStripLastY.current === null) return;
    const curY = e.touches[0].clientY;
    const dy = curY - scrollStripLastY.current;
    scrollStripLastY.current = curY;

    if (scrollThumbRef.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relY = Math.max(24, Math.min(rect.height - 24, curY - rect.top));
      scrollThumbRef.current.style.transform = `translate3d(0, ${relY - 22}px, 0)`;
    }

    if (Math.abs(dy) >= 0.8) {
      // Dedicated scrollbar strip always moves with the thumb: drag down (dy>0) -> negative Win32 wheel -> scrolls DOWN
      const sy = -dy * 1.15;
      touchState.current.accumScrollY += sy;
      scrollStripVelY.current = scrollStripVelY.current * 0.55 + sy * 0.45;
      scheduleFlush();
      setHintIfChanged(dy > 0 ? 'Scrolling down' : 'Scrolling up');
    }
  };

  const handleScrollStripEnd = () => {
    scrollStripLastY.current = null;
    if (Math.abs(scrollStripVelY.current) > 1.2) {
      startMomentum(0, scrollStripVelY.current);
    }
    scrollStripVelY.current = 0;
    if (scrollThumbRef.current) {
      scrollThumbRef.current.style.opacity = '0.35';
    }
  };

  const stepScroll = (deltaY: number) => {
    haptic(8);
    sendFast('mouse.scroll', { dx: 0, dy: deltaY });
    setHintIfChanged(deltaY > 0 ? 'Scrolled up' : 'Scrolled down');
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
          className={`ios-press inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold ${
            dragLocked
              ? 'ios-btn-primary'
              : 'border border-white/10 bg-[#1C1C1E] text-white/85 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)]'
          }`}
        >
          <Hand className="h-4 w-4" />
          <span>{dragLocked ? 'Drag Locked' : 'Drag Mode'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSettings((s) => !s)}
          className={`ios-press inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-[13px] font-semibold ${
            showSettings
              ? 'border-[#0A84FF]/45 bg-[#0A84FF]/16 text-[#0A84FF]'
              : 'border-white/10 bg-[#1C1C1E] text-white/85 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4 text-[#0A84FF]" />
          <span className="font-mono-num">{touchpadPrefs.sensitivity.toFixed(1)}x</span>
        </button>
      </div>

      {showSettings && (
        <div className="ios-card ios-screen-enter shrink-0 space-y-3 p-4 text-[13.5px]">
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
            <div className="flex items-center justify-between py-2.5">
              <span className="text-white/90">Pointer Acceleration</span>
              <IOSSwitch
                checked={touchpadPrefs.acceleration}
                onChange={(v) => updateTouchpadPrefs({ acceleration: v })}
                ariaLabel="Pointer Acceleration"
              />
            </div>
            <div className="flex items-center justify-between py-2.5">
              <div>
                <div className="text-white/90">Natural (Reverse) Scroll</div>
                <div className="text-[11px] text-white/45">2-finger swipe up scrolls page down</div>
              </div>
              <IOSSwitch
                checked={touchpadPrefs.naturalScroll}
                onChange={(v) => updateTouchpadPrefs({ naturalScroll: v })}
                ariaLabel="Natural (Reverse) Scroll"
              />
            </div>
            <div className="flex items-center justify-between pt-2.5">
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

      {/* Zero-Rerender Matte Anodized Magic Trackpad + Dedicated 1-Finger Scroll Strip */}
      <div className="flex min-h-0 flex-1 gap-2">
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className={`ios-trackpad relative flex min-h-0 flex-1 touch-none flex-col items-center justify-center overflow-hidden select-none ${
            dragLocked ? 'ring-1 ring-[#0A84FF]/65' : ''
          }`}
        >
          {/* Subtle physical corner alignment markers */}
          <span className="pointer-events-none absolute top-4 left-4 h-1.5 w-1.5 rounded-full bg-white/[0.12]" />
          <span className="pointer-events-none absolute top-4 right-4 h-1.5 w-1.5 rounded-full bg-white/[0.12]" />
          <span className="pointer-events-none absolute bottom-4 left-4 h-1.5 w-1.5 rounded-full bg-white/[0.12]" />
          <span className="pointer-events-none absolute right-4 bottom-4 h-1.5 w-1.5 rounded-full bg-white/[0.12]" />

          <div
            ref={dotRef}
            style={{ opacity: 0, willChange: 'transform, opacity' }}
            className="pointer-events-none absolute top-0 left-0 h-12 w-12 rounded-full border border-[#0A84FF]/70 bg-[#0A84FF]/22 transition-opacity duration-100"
          />

          <div className="pointer-events-none flex flex-col items-center gap-2.5 px-4 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.04] text-white/30">
              <MousePointerClick className="h-5 w-5" />
            </div>
            <span className="rounded-full bg-white/[0.04] px-3.5 py-1.5 text-[11.5px] font-medium text-white/42">
              {gestureHint}
            </span>
          </div>
        </div>

        {/* Dedicated 1-Finger Vertical Scroll Strip */}
        <div className="ios-card flex w-11 shrink-0 flex-col items-center justify-between overflow-hidden rounded-[20px] py-1.5 select-none">
          <button
            type="button"
            onClick={() => stepScroll(8)}
            aria-label="Scroll up"
            className="ios-press flex h-8 w-8 items-center justify-center rounded-full text-white/55 active:text-[#0A84FF]"
          >
            <ChevronUp className="h-4 w-4" />
          </button>

          <div
            onTouchStart={handleScrollStripStart}
            onTouchMove={handleScrollStripMove}
            onTouchEnd={handleScrollStripEnd}
            onTouchCancel={handleScrollStripEnd}
            aria-label="Drag to scroll"
            className="relative flex w-full flex-1 touch-none flex-col items-center justify-center overflow-hidden"
          >
            <div className="pointer-events-none h-[78%] w-[2px] rounded-full bg-white/[0.12]" />
            <div
              ref={scrollThumbRef}
              style={{ opacity: 0.35, willChange: 'transform, opacity' }}
              className="pointer-events-none absolute top-0 h-11 w-1.5 rounded-full bg-[#0A84FF] transition-opacity duration-150"
            />
          </div>

          <button
            type="button"
            onClick={() => stepScroll(-8)}
            aria-label="Scroll down"
            className="ios-press flex h-8 w-8 items-center justify-center rounded-full text-white/55 active:text-[#0A84FF]"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Physical-Style Tactile Mouse Paddles */}
      <div className="grid shrink-0 grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() => {
            haptic(12);
            sendCommand('mouse.click', { button: 'left', double: false }).catch(() => {});
          }}
          className="ios-card ios-press-strong col-span-2 flex min-h-[56px] items-center justify-center rounded-[18px] text-[14.5px] font-semibold tracking-[-0.015em] text-white"
        >
          Left Click
        </button>
        <button
          type="button"
          onClick={() => {
            haptic(10);
            sendCommand('mouse.click', { button: 'middle', double: false }).catch(() => {});
          }}
          className="ios-card ios-press-strong flex min-h-[56px] items-center justify-center rounded-[18px] text-[12.5px] font-semibold text-white/60"
        >
          Mid
        </button>
        <button
          type="button"
          onClick={() => {
            haptic([10, 25, 10]);
            sendCommand('mouse.click', { button: 'right', double: false }).catch(() => {});
          }}
          className="ios-card ios-press-strong col-span-2 flex min-h-[56px] items-center justify-center rounded-[18px] text-[14.5px] font-semibold tracking-[-0.015em] text-white"
        >
          Right Click
        </button>
      </div>
    </div>
  );
};
