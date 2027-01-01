import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, Play, Square, MousePointer2, AlertCircle } from 'lucide-react';
import { MonitorInfo } from '../../../../shared/protocol/types';
import { useControlX } from '../contexts/ControlXContext';

export const RemoteScreenPage: React.FC = () => {
  const { sendCommand, sendFast, connectionState } = useControlX();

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

      const pc = new RTCPeerConnection({
        iceServers: [], // Direct LAN / Tailscale peer-to-peer
      });
      pcRef.current = pc;
      pc.addTransceiver('video', { direction: 'recvonly' });

      pc.ontrack = (event) => {
        if (videoRef.current && event.streams[0]) {
          videoRef.current.srcObject = event.streams[0];
          videoRef.current.play().catch(() => {});
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendCommand('screen.ice', { candidate: event.candidate.toJSON() }).catch(() => {});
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

      const answer = await sendCommand<{ sdp: string; type: RTCSdpType }>('screen.offer', {
        sdp: pc.localDescription?.sdp || offer.sdp,
        type: pc.localDescription?.type || offer.type,
        monitor_id: selectedMonitor,
        resolution,
        fps,
        quality,
      });

      await pc.setRemoteDescription(new RTCSessionDescription({ sdp: answer.sdp, type: answer.type }));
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
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    const now = Date.now();
    const isDouble = now - lastTapRef.current < 300;
    lastTapRef.current = isDouble ? 0 : now;

    sendFast('screen.input', {
      action: isDouble ? 'double_click' : 'click',
      x,
      y,
      monitor_id: selectedMonitor,
    });
  };

  return (
    <div className="space-y-4">
      {/* WebRTC Video Viewport */}
      <section className="surface-panel overflow-hidden">
        <div
          onClick={handleVideoClick}
          className="relative flex aspect-video w-full items-center justify-center bg-[#060807]"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-contain ${streaming ? 'block' : 'hidden'}`}
          />
          {!streaming && (
            <div className="flex flex-col items-center gap-2.5 p-6 text-center">
              <Monitor className="h-8 w-8 text-emerald-400/70" />
              <div className="text-sm font-semibold text-[#F2F5F3]">
                {connecting ? 'Negotiating WebRTC Stream...' : 'Remote Screen Inactive'}
              </div>
              <p className="max-w-xs text-xs text-[#9BA8A2]">
                Start streaming to view your laptop display over low-latency WebRTC with direct touch input.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] p-3">
          {!streaming ? (
            <button
              type="button"
              onClick={startStream}
              disabled={connecting || connectionState !== 'connected'}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 text-xs font-semibold text-[#06120D] disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              <span>{connecting ? 'Starting...' : 'Start Stream'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopStream}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 text-xs font-semibold text-red-300"
            >
              <Square className="h-4 w-4" />
              <span>Stop Stream</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setTouchInputEnabled((v) => !v)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
              touchInputEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-white/10 bg-[#181F1C] text-[#9BA8A2]'
            }`}
          >
            <MousePointer2 className="h-4 w-4" />
            <span>Touch Input</span>
          </button>
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Stream Configuration */}
      <section className="surface-panel space-y-4 p-4">
        <h2 className="text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">Stream Settings</h2>

        {monitors.length > 0 && (
          <div>
            <label className="mb-1.5 block text-xs text-[#9BA8A2]">Display Monitor</label>
            <div className="grid grid-cols-2 gap-2">
              {monitors.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => applyQualityChange({ monitor_id: m.id })}
                  className={`min-h-[42px] rounded-xl border px-3 text-left text-xs font-medium ${
                    selectedMonitor === m.id
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/10 bg-[#181F1C] text-[#F2F5F3]'
                  }`}
                >
                  <div className="truncate">{m.name}</div>
                  <div className="font-mono-num text-[10px] text-[#9BA8A2]">
                    {m.width}×{m.height}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="mb-1 block text-[11px] text-[#9BA8A2]">Resolution</label>
            <select
              value={resolution}
              onChange={(e) => applyQualityChange({ resolution: e.target.value as '480p' | '720p' | '1080p' })}
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#181F1C] px-2.5 text-xs text-[#F2F5F3]"
            >
              <option value="480p">480p</option>
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[#9BA8A2]">Quality</label>
            <select
              value={quality}
              onChange={(e) => applyQualityChange({ quality: e.target.value as 'low' | 'medium' | 'high' })}
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#181F1C] px-2.5 text-xs text-[#F2F5F3]"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[#9BA8A2]">Frame Rate</label>
            <select
              value={fps}
              onChange={(e) => applyQualityChange({ fps: Number(e.target.value) as 15 | 30 | 60 })}
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#181F1C] px-2.5 text-xs text-[#F2F5F3]"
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
