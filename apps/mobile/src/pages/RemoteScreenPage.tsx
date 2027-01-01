import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, Play, Square, MousePointer2, AlertCircle, Maximize2 } from 'lucide-react';
import { MonitorInfo } from '../../../../shared/protocol/types';
import { useControlX } from '../contexts/ControlXContext';
import { useWakeLock } from '../hooks/useWakeLock';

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
  const [error, setError] = useState<string | null>(null);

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
    const videoEl = videoRef.current;
    const rect = (videoEl || e.currentTarget).getBoundingClientRect();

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

    const x = Math.max(0, Math.min(1, (e.clientX - contentLeft) / Math.max(1, contentWidth)));
    const y = Math.max(0, Math.min(1, (e.clientY - contentTop) / Math.max(1, contentHeight)));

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
    const el = viewportRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div className="space-y-4">
      <section className="ios-card overflow-hidden">
        <div
          ref={viewportRef}
          onClick={handleVideoClick}
          className="relative flex aspect-video w-full items-center justify-center bg-[#0B0B0C]"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-contain ${streaming ? 'block' : 'hidden'}`}
          />
          {!streaming && (
            <div className="flex flex-col items-center gap-2 p-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#2C2C2E] text-[#0A84FF]">
                <Monitor className="h-5 w-5" />
              </div>
              <div className="text-[15px] font-semibold text-white">
                {connecting ? 'Connecting Display Stream...' : 'Remote Display Ready'}
              </div>
              <p className="max-w-xs text-[12px] text-white/50">
                Mirror your Windows monitor over direct WebRTC with touch input.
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
              className="ios-press flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#0A84FF] text-[13px] font-semibold text-white disabled:opacity-45"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>{connecting ? 'Starting...' : 'Start Mirroring'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopStream}
              className="ios-press flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#FF453A]/18 text-[13px] font-semibold text-[#FF453A]"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>Stop Stream</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setTouchInputEnabled((v) => !v)}
            className={`ios-press inline-flex min-h-[42px] items-center gap-1.5 rounded-[12px] px-3.5 text-[12px] font-semibold ${
              touchInputEnabled ? 'bg-[#0A84FF]/20 text-[#0A84FF]' : 'bg-[#2C2C2E] text-white/60'
            }`}
          >
            <MousePointer2 className="h-4 w-4" />
            <span>Touch</span>
          </button>

          {streaming && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="ios-press inline-flex min-h-[42px] w-10 items-center justify-center rounded-[12px] bg-[#2C2C2E] text-white"
              aria-label="Fullscreen stream"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {touchInputEnabled && (
          <div className="border-t border-white/[0.08] p-2">
            <div className="grid grid-cols-3 rounded-[10px] bg-[#2C2C2E] p-[3px]">
              {(
                [
                  { id: 'click', label: 'Left Click' },
                  { id: 'right_click', label: 'Right Click' },
                  { id: 'move', label: 'Move Only' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTouchAction(opt.id)}
                  className={`min-h-[32px] rounded-[7px] text-[11px] font-semibold transition-colors ${
                    touchAction === opt.id ? 'bg-[#3A3A3C] text-white' : 'text-white/55'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-[14px] border border-[#FF453A]/30 bg-[#FF453A]/15 p-3.5 text-xs text-red-100">
          <AlertCircle className="h-4 w-4 shrink-0 text-[#FF453A]" />
          <span>{error}</span>
        </div>
      )}

      <section className="ios-card space-y-4 p-4">
        <h2 className="ios-section-label">Display &amp; Quality</h2>

        {monitors.length > 0 && (
          <div>
            <label className="mb-2 block text-[12px] text-white/55">Monitor</label>
            <div className="grid grid-cols-2 gap-2">
              {monitors.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => applyQualityChange({ monitor_id: m.id })}
                  className={`ios-press min-h-[46px] rounded-[12px] border px-3 py-2 text-left text-[12px] font-semibold ${
                    selectedMonitor === m.id
                      ? 'border-[#0A84FF] bg-[#0A84FF]/15 text-white'
                      : 'border-transparent bg-[#2C2C2E] text-white/75'
                  }`}
                >
                  <div className="truncate">{m.name}</div>
                  <div className="font-mono-num text-[10px] font-normal text-white/50">
                    {m.width}×{m.height}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="mb-1 block text-[11px] text-white/50">Resolution</label>
            <select
              value={resolution}
              onChange={(e) => applyQualityChange({ resolution: e.target.value as '480p' | '720p' | '1080p' })}
              className="min-h-[40px] w-full rounded-[10px] bg-[#2C2C2E] px-2.5 text-xs font-medium text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
            >
              <option value="480p">480p</option>
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-white/50">Quality</label>
            <select
              value={quality}
              onChange={(e) => applyQualityChange({ quality: e.target.value as 'low' | 'medium' | 'high' })}
              className="min-h-[40px] w-full rounded-[10px] bg-[#2C2C2E] px-2.5 text-xs font-medium text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-white/50">Frame Rate</label>
            <select
              value={fps}
              onChange={(e) => applyQualityChange({ fps: Number(e.target.value) as 15 | 30 | 60 })}
              className="min-h-[40px] w-full rounded-[10px] bg-[#2C2C2E] px-2.5 text-xs font-medium text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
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
