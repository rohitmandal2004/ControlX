import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, Play, Square, MousePointer2, AlertCircle, Maximize2, Minimize2, Keyboard as KeyboardIcon, ZoomIn, ZoomOut, RotateCcw, Send } from 'lucide-react';
import { MonitorInfo } from '../../../../shared/protocol/types';
import { useControlX } from '../contexts/ControlXContext';
import { useWakeLock } from '../hooks/useWakeLock';
import { IOSSegmentedControl } from '../components/IOSControls';
import { setNativeLandscapeMode } from '../services/nativeBridge';

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1200): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export const RemoteScreenPage: React.FC = () => {
  const { sendCommand, sendFast, connectionState, touchpadPrefs } = useControlX();
  useWakeLock(touchpadPrefs.keepAwake);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const lastTapRef = useRef<number>(0);

  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [selectedMonitor, setSelectedMonitor] = useState<number>(1);
  const [resolution, setResolution] = useState<'480p' | '720p' | '1080p'>('720p');
  const [quality, setQuality] = useState<'low' | 'medium' | 'high'>('medium');
  const [fps, setFps] = useState<15 | 30 | 60>(30);
  const [streaming, setStreaming] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [touchInputEnabled, setTouchInputEnabled] = useState(true);
  const [touchAction, setTouchAction] = useState<'click' | 'right_click' | 'move'>('click');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showQuickKeyboard, setShowQuickKeyboard] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'two_pending' | 'pinch' | 'scroll';
    startDist: number;
    lastDist: number;
    startZoom: number;
    startX: number;
    startY: number;
    lastMidX: number;
    lastMidY: number;
    startPanX: number;
    startPanY: number;
    accumScrollX: number;
    accumScrollY: number;
    scrollPositioned: boolean;
    rafId: number | null;
    moved: boolean;
  }>({
    mode: 'none',
    startDist: 0,
    lastDist: 0,
    startZoom: 1,
    startX: 0,
    startY: 0,
    lastMidX: 0,
    lastMidY: 0,
    startPanX: 0,
    startPanY: 0,
    accumScrollX: 0,
    accumScrollY: 0,
    scrollPositioned: false,
    rafId: null,
    moved: false,
  });

  const mapClientToNormalized = useCallback((clientX: number, clientY: number) => {
    const videoEl = videoRef.current;
    const rect = (videoEl || viewportRef.current)?.getBoundingClientRect();
    if (!rect) return { x: 0.5, y: 0.5 };

    let contentLeft = rect.left;
    let contentTop = rect.top;
    let contentWidth = rect.width;
    let contentHeight = rect.height;

    if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      const videoRatio = videoEl.videoWidth / videoEl.videoHeight;
      const boxRatio = rect.width / rect.height;
      if (boxRatio > videoRatio) {
        contentWidth = rect.height * videoRatio;
        contentLeft = rect.left + (rect.width - contentWidth) / 2;
      } else {
        contentHeight = rect.width / videoRatio;
        contentTop = rect.top + (rect.height - contentHeight) / 2;
      }
    }

    return {
      x: Math.max(0, Math.min(1, (clientX - contentLeft) / Math.max(1, contentWidth))),
      y: Math.max(0, Math.min(1, (clientY - contentTop) / Math.max(1, contentHeight))),
    };
  }, []);

  const flushStreamScroll = () => {
    const g = gestureRef.current;
    g.rafId = null;
    if (Math.abs(g.accumScrollX) >= 0.2 || Math.abs(g.accumScrollY) >= 0.2) {
      const dx = g.accumScrollX;
      const dy = g.accumScrollY;
      g.accumScrollX = 0;
      g.accumScrollY = 0;
      sendFast('mouse.scroll', { dx, dy });
    }
  };

  const exitLandscapeFullscreen = useCallback(() => {
    setIsFullscreen(false);
    setNativeLandscapeMode(false);
    try {
      const ori = screen.orientation as ScreenOrientation & { unlock?: () => void };
      ori?.unlock?.();
    } catch {
      // ignore
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  const enterLandscapeFullscreen = useCallback(() => {
    setIsFullscreen(true);
    setNativeLandscapeMode(true);
    const el = viewportRef.current;
    if (el && el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    }
    try {
      const ori = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      ori?.lock?.('landscape')?.catch?.(() => {});
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const closer = () => {
      exitLandscapeFullscreen();
      return true;
    };
    window.__controlxCloseModal = closer;
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        // Keep landscape overlay on iOS Safari where fullscreenElement is always null,
        // only sync exit on browsers that actually entered native Fullscreen API
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (window.__controlxCloseModal === closer) {
        window.__controlxCloseModal = null;
      }
    };
  }, [isFullscreen, exitLandscapeFullscreen]);

  useEffect(() => {
    return () => {
      if (gestureRef.current.rafId !== null) {
        cancelAnimationFrame(gestureRef.current.rafId);
      }
      setNativeLandscapeMode(false);
      try {
        const ori = screen.orientation as ScreenOrientation & { unlock?: () => void };
        ori?.unlock?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const clampPan = (nx: number, ny: number, z: number) => {
    const el = viewportRef.current;
    if (!el || z <= 1.01) return { x: 0, y: 0 };
    const maxX = ((z - 1) * el.clientWidth) / 2;
    const maxY = ((z - 1) * el.clientHeight) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
  };

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const adjustZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.max(1, Math.min(3.5, Math.round((prev + delta) * 10) / 10));
      setPan((p) => clampPan(p.x, p.y, next));
      return next;
    });
  };

  const handleStreamTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!streaming) return;
    const g = gestureRef.current;
    if (e.touches.length === 2) {
      g.mode = 'two_pending';
      g.moved = true;
      g.scrollPositioned = false;
      const dist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
      g.startDist = dist;
      g.lastDist = dist;
      g.startZoom = zoom;
      g.lastMidX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      g.lastMidY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    } else if (e.touches.length === 1 && zoom > 1.02) {
      g.mode = 'pan';
      g.moved = false;
      g.startX = e.touches[0].clientX;
      g.startY = e.touches[0].clientY;
      g.startPanX = pan.x;
      g.startPanY = pan.y;
    } else {
      g.mode = 'none';
      g.moved = false;
    }
  };

  const handleStreamTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!streaming) return;
    const g = gestureRef.current;
    if (
      (g.mode === 'two_pending' || g.mode === 'pinch' || g.mode === 'scroll') &&
      e.touches.length === 2
    ) {
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
      const dx = midX - g.lastMidX;
      const dy = midY - g.lastMidY;
      const distDelta = dist - g.lastDist;
      g.lastMidX = midX;
      g.lastMidY = midY;
      g.lastDist = dist;

      const moveMag = Math.hypot(dx, dy);

      if (g.mode === 'two_pending') {
        if (Math.abs(distDelta) > moveMag * 1.15 && Math.abs(distDelta) > 2.2) {
          g.mode = 'pinch';
        } else if (moveMag > 2.0) {
          g.mode = 'scroll';
        }
      }

      if (g.mode === 'pinch' && g.startDist > 0) {
        const nextZoom = Math.max(1, Math.min(3.5, g.startZoom * (dist / g.startDist)));
        setZoom(nextZoom);
        setPan((p) => clampPan(p.x, p.y, nextZoom));
      } else if (g.mode === 'scroll' && moveMag > 0.8) {
        // Place laptop cursor under the 2-finger midpoint once so scroll targets the touched window
        if (!g.scrollPositioned && touchInputEnabled) {
          g.scrollPositioned = true;
          const pos = mapClientToNormalized(midX, midY);
          sendFast('screen.input', { action: 'move', x: pos.x, y: pos.y, monitor_id: selectedMonitor });
        }
        const vDir = touchpadPrefs.naturalScroll ? 1 : -1;
        const hDir = touchpadPrefs.naturalScroll ? -1 : 1;
        g.accumScrollX += dx * 0.65 * hDir;
        g.accumScrollY += dy * 0.85 * vDir;
        if (g.rafId === null) {
          g.rafId = requestAnimationFrame(flushStreamScroll);
        }
      }
    } else if (g.mode === 'pan' && e.touches.length === 1) {
      const dx = e.touches[0].clientX - g.startX;
      const dy = e.touches[0].clientY - g.startY;
      if (Math.hypot(dx, dy) > 6) g.moved = true;
      if (g.moved) {
        setPan(clampPan(g.startPanX + dx, g.startPanY + dy, zoom));
      }
    }
  };

  const handleStreamTouchEnd = () => {
    gestureRef.current.mode = 'none';
    gestureRef.current.scrollPositioned = false;
  };

  const sendQuickText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickText) {
      await sendCommand('keyboard.key', { key: 'enter', modifiers: [] }).catch(() => {});
      return;
    }
    await sendCommand('keyboard.text', { text: quickText }).catch(() => {});
    setQuickText('');
  };

  const stopStream = useCallback(async () => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreaming(false);
    setConnecting(false);
    setIsFullscreen(false);
    setNativeLandscapeMode(false);
    await sendCommand('screen.stop', {}).catch(() => {});
  }, [sendCommand]);

  useEffect(() => {
    if (connectionState !== 'connected') return;
    sendCommand<{ monitors: MonitorInfo[]; available: boolean }>('screen.monitors', {})
      .then((res) => {
        setMonitors(res.monitors || []);
        if (res.monitors?.length) setSelectedMonitor(res.monitors[0].id);
      })
      .catch(() => {});

    return () => {
      stopStream();
    };
  }, [connectionState, sendCommand, stopStream]);

  const startStream = async () => {
    setError(null);
    setConnecting(true);
    try {
      await stopStream();

      const pc = new RTCPeerConnection({ iceServers: [] });
      pcRef.current = pc;
      pc.addTransceiver('video', { direction: 'recvonly' });

      let offerAccepted = false;
      const queuedIce: RTCIceCandidateInit[] = [];

      pc.ontrack = (event) => {
        if (videoRef.current && event.streams[0]) {
          videoRef.current.srcObject = event.streams[0];
          videoRef.current.play().catch(() => {});
        }
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const json = event.candidate.toJSON();
        if (offerAccepted) {
          sendCommand('screen.ice', { candidate: json }).catch(() => {});
        } else {
          queuedIce.push(json);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStreaming(true);
          setConnecting(false);
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setStreaming(false);
          setConnecting(false);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, 1200);

      const answer = await sendCommand<{ sdp: string; type: RTCSdpType }>('screen.offer', {
        sdp: pc.localDescription?.sdp || offer.sdp,
        type: pc.localDescription?.type || offer.type,
        monitor_id: selectedMonitor,
        resolution,
        fps,
        quality,
      });

      offerAccepted = true;
      await pc.setRemoteDescription(new RTCSessionDescription({ sdp: answer.sdp, type: answer.type }));
      for (const cand of queuedIce) {
        sendCommand('screen.ice', { candidate: cand }).catch(() => {});
      }
      setStreaming(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start WebRTC stream');
      await stopStream();
    } finally {
      setConnecting(false);
    }
  };

  const applyQualityChange = async (patch: {
    monitor_id?: number;
    resolution?: '480p' | '720p' | '1080p';
    quality?: 'low' | 'medium' | 'high';
    fps?: 15 | 30 | 60;
  }) => {
    if (patch.monitor_id !== undefined) setSelectedMonitor(patch.monitor_id);
    if (patch.resolution) setResolution(patch.resolution);
    if (patch.quality) setQuality(patch.quality);
    if (patch.fps) setFps(patch.fps);

    if (streaming) {
      await sendCommand('screen.quality', patch).catch(() => {});
    }
  };

  const handleVideoClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!streaming || !touchInputEnabled) return;
    if (gestureRef.current.moved) {
      gestureRef.current.moved = false;
      return;
    }
    const { x, y } = mapClientToNormalized(e.clientX, e.clientY);

    let action: string = touchAction;
    if (touchAction === 'click') {
      const now = Date.now();
      const isDouble = now - lastTapRef.current < 300;
      lastTapRef.current = isDouble ? 0 : now;
      action = isDouble ? 'double_click' : 'click';
    }

    sendFast('screen.input', { action, x, y, monitor_id: selectedMonitor });
  };

  const toggleFullscreen = () => {
    if (isFullscreen) {
      exitLandscapeFullscreen();
    } else {
      enterLandscapeFullscreen();
    }
  };

  return (
    <div className="space-y-4">
      <section className="ios-card-elevated overflow-hidden">
        <div
          ref={viewportRef}
          onClick={handleVideoClick}
          onTouchStart={handleStreamTouchStart}
          onTouchMove={handleStreamTouchMove}
          onTouchEnd={handleStreamTouchEnd}
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 flex h-[100dvh] w-[100vw] touch-none items-center justify-center overflow-hidden bg-black'
              : 'relative flex aspect-video w-full touch-none items-center justify-center overflow-hidden bg-[#0B0B0D]'
          }
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className={`h-full w-full object-contain will-change-transform ${streaming ? 'block' : 'hidden'}`}
          />

          {/* Compact Floating HUD when in Landscape Fullscreen */}
          {streaming && isFullscreen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="ios-glass-pill absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full px-2 py-1.5 backdrop-blur-md"
            >
              <button
                type="button"
                onClick={() => setTouchAction((a) => (a === 'click' ? 'right_click' : 'click'))}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  touchAction === 'right_click' ? 'bg-[#FF9F0A]/25 text-[#FFD60A]' : 'bg-white/10 text-white'
                }`}
              >
                {touchAction === 'right_click' ? 'Right Click' : 'Left Click'}
              </button>
              <button
                type="button"
                onClick={() => setShowQuickKeyboard((v) => !v)}
                className={`flex h-7 w-7 items-center justify-center rounded-full ${
                  showQuickKeyboard ? 'bg-[#0A84FF] text-white' : 'bg-white/10 text-white'
                }`}
                aria-label="Toggle quick keyboard"
              >
                <KeyboardIcon className="h-3.5 w-3.5" />
              </button>
              {zoom > 1.02 && (
                <button
                  type="button"
                  onClick={resetZoom}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-white/10 px-2 text-[11px] font-semibold text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span className="font-mono-num">{zoom.toFixed(1)}x</span>
                </button>
              )}
              <button
                type="button"
                onClick={exitLandscapeFullscreen}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#FF453A]/25 text-[#FF6961]"
                aria-label="Exit landscape fullscreen"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Floating Quick Keyboard inside Landscape Fullscreen */}
          {streaming && isFullscreen && showQuickKeyboard && (
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={sendQuickText}
              className="ios-glass-pill absolute bottom-3 left-1/2 z-20 flex w-[min(92vw,460px)] -translate-x-1/2 items-center gap-2 rounded-full p-1.5 backdrop-blur-md"
            >
              <input
                type="text"
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Type directly into mirrored screen..."
                className="min-h-[36px] min-w-0 flex-1 bg-transparent px-3 text-[13.5px] text-white outline-none placeholder:text-white/45"
              />
              <button
                type="submit"
                className="ios-btn-primary ios-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                aria-label="Send text"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          {streaming && !isFullscreen && zoom > 1.02 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetZoom();
              }}
              className="ios-glass-pill absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="font-mono-num">{zoom.toFixed(1)}x</span>
            </button>
          )}
          {!streaming && (
            <div className="flex flex-col items-center gap-2.5 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#5E5CE6]/18 text-[#8E8CFF]">
                <Monitor className="h-5 w-5" />
              </div>
              <div className="text-[16px] font-semibold tracking-[-0.015em] text-white">
                {connecting ? 'Connecting Display Stream...' : 'Remote Display Ready'}
              </div>
              <p className="max-w-xs text-[12.5px] leading-relaxed text-white/50">
                Mirror your Windows monitor over direct WebRTC with live touch control.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] p-3">
          {!streaming ? (
            <button
              type="button"
              onClick={startStream}
              disabled={connecting || connectionState !== 'connected'}
              className="ios-btn-primary ios-press flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[13px] text-[13.5px] font-semibold disabled:opacity-45"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>{connecting ? 'Starting...' : 'Start Mirroring'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopStream}
              className="ios-press flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[13px] bg-[#FF453A]/18 text-[13.5px] font-semibold text-[#FF453A]"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>Stop Stream</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setTouchInputEnabled((v) => !v)}
            className={`ios-press inline-flex min-h-[44px] items-center gap-1.5 rounded-[13px] px-3.5 text-[12.5px] font-semibold ${
              touchInputEnabled ? 'bg-[#0A84FF]/18 text-[#0A84FF]' : 'bg-[#2C2C2E] text-white/60'
            }`}
          >
            <MousePointer2 className="h-4 w-4" />
            <span>Touch</span>
          </button>

          {streaming && (
            <>
              <button
                type="button"
                onClick={() => adjustZoom(-0.5)}
                disabled={zoom <= 1}
                className="ios-press inline-flex min-h-[44px] w-10 items-center justify-center rounded-[13px] bg-[#2C2C2E] text-white disabled:opacity-35"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(0.5)}
                disabled={zoom >= 3.5}
                className="ios-press inline-flex min-h-[44px] w-10 items-center justify-center rounded-[13px] bg-[#2C2C2E] text-white disabled:opacity-35"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowQuickKeyboard((v) => !v)}
                className={`ios-press inline-flex min-h-[44px] w-10 items-center justify-center rounded-[13px] ${
                  showQuickKeyboard ? 'bg-[#0A84FF]/20 text-[#0A84FF]' : 'bg-[#2C2C2E] text-white'
                }`}
                aria-label="Toggle quick keyboard"
              >
                <KeyboardIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                className="ios-press inline-flex min-h-[44px] w-10 items-center justify-center rounded-[13px] bg-[#2C2C2E] text-white"
                aria-label="Fullscreen stream"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        {streaming && showQuickKeyboard && (
          <form onSubmit={sendQuickText} className="flex items-center gap-2 border-t border-white/[0.08] p-2.5">
            <input
              type="text"
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder="Type directly into mirrored screen..."
              className="min-h-[38px] min-w-0 flex-1 rounded-full border border-white/10 bg-[#1C1C1E] px-3.5 text-[13.5px] text-white outline-none placeholder:text-white/35 focus:border-[#0A84FF]"
            />
            <button
              type="submit"
              className="ios-btn-primary ios-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              aria-label="Send text"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}

        {touchInputEnabled && (
          <div className="border-t border-white/[0.08] p-2.5">
            <IOSSegmentedControl
              size="sm"
              value={touchAction}
              onChange={setTouchAction}
              options={[
                { id: 'click', label: 'Left Click' },
                { id: 'right_click', label: 'Right Click' },
                { id: 'move', label: 'Move Only' },
              ]}
            />
          </div>
        )}
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-[15px] border border-[#FF453A]/30 bg-[#FF453A]/14 p-3.5 text-[12.5px] text-red-100">
          <AlertCircle className="h-4 w-4 shrink-0 text-[#FF453A]" />
          <span>{error}</span>
        </div>
      )}

      <section className="ios-card space-y-4 p-4">
        <h2 className="ios-section-label">Display &amp; Quality</h2>

        {monitors.length > 0 && (
          <div>
            <label className="mb-2 block text-[12px] font-medium text-white/55">Monitor</label>
            <div className="grid grid-cols-2 gap-2">
              {monitors.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => applyQualityChange({ monitor_id: m.id })}
                  className={`ios-press min-h-[48px] rounded-[13px] border px-3.5 py-2 text-left text-[12.5px] font-semibold ${
                    selectedMonitor === m.id
                      ? 'border-[#0A84FF] bg-[#0A84FF]/15 text-white'
                      : 'border-transparent bg-[#2C2C2E] text-white/75'
                  }`}
                >
                  <div className="truncate">{m.name}</div>
                  <div className="font-mono-num text-[10.5px] font-normal text-white/50">
                    {m.width}×{m.height}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="mb-1.5 block text-[11.5px] font-medium text-white/50">Resolution</label>
            <select
              value={resolution}
              onChange={(e) => applyQualityChange({ resolution: e.target.value as '480p' | '720p' | '1080p' })}
              className="min-h-[42px] w-full rounded-[11px] border border-white/[0.06] bg-[#262629] px-2.5 text-[12.5px] font-semibold text-white outline-none focus:border-[#0A84FF]"
            >
              <option value="480p">480p</option>
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-[11.5px] font-medium text-white/50">Quality</label>
            <select
              value={quality}
              onChange={(e) => applyQualityChange({ quality: e.target.value as 'low' | 'medium' | 'high' })}
              className="min-h-[42px] w-full rounded-[11px] border border-white/[0.06] bg-[#262629] px-2.5 text-[12.5px] font-semibold text-white outline-none focus:border-[#0A84FF]"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-[11.5px] font-medium text-white/50">Frame Rate</label>
            <select
              value={fps}
              onChange={(e) => applyQualityChange({ fps: Number(e.target.value) as 15 | 30 | 60 })}
              className="min-h-[42px] w-full rounded-[11px] border border-white/[0.06] bg-[#262629] px-2.5 text-[12.5px] font-semibold text-white outline-none focus:border-[#0A84FF]"
            >
              <option value={15}>15 FPS</option>
              <option value={30}>30 FPS</option>
              <option value={60}>60 FPS</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
};
