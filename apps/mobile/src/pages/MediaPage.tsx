import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
  Volume1,
  Sun,
  Maximize2,
  Music2,
} from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';
import { IOSControlSlider } from '../components/IOSControls';

interface NowPlayingInfo {
  title: string;
  artist: string;
  album: string;
  status: 'playing' | 'paused' | 'stopped' | 'idle';
  app: string;
}

interface MediaState {
  volume: number | null;
  muted: boolean | null;
  brightness: number | null;
  now_playing?: NowPlayingInfo | null;
  capabilities?: {
    media_keys: boolean;
    volume_exact: boolean;
    brightness: boolean;
  };
}

export const MediaPage: React.FC = () => {
  const { sendCommand, connectionState, touchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);

  const [volume, setVolume] = useState(50);
  const [muted, setMuted] = useState(false);
  const [brightness, setBrightness] = useState(75);
  const [nowPlaying, setNowPlaying] = useState<NowPlayingInfo | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Throttle timers so dragging sliders smoothly never clogs Windows COM/WMI queue
  const lastVolSentAt = useRef(0);
  const lastBrightSentAt = useRef(0);

  useEffect(() => {
    if (connectionState !== 'connected') return;
    let active = true;
    const poll = () => {
      sendCommand<MediaState>('media.state', {})
        .then((st) => {
          if (!active) return;
          if (st.volume !== null) setVolume(st.volume);
          if (st.muted !== null) setMuted(st.muted);
          if (st.brightness !== null) setBrightness(st.brightness);
          setNowPlaying(st.now_playing ?? null);
        })
        .catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, 4000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [connectionState, sendCommand]);

  const act = async (action: string) => {
    haptic(12);
    const res = await sendCommand<{ muted?: boolean }>('media.action', { action }).catch(() => null);
    if (action === 'mute') {
      setMuted((m) => (res?.muted !== undefined ? res.muted : !m));
    }
  };

  const commitVolume = async (val: number) => {
    lastVolSentAt.current = Date.now();
    const res = await sendCommand<{ note?: string }>('media.volume', { level: val }).catch(() => null);
    if (res?.note) setNote(res.note);
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    if (val > 0 && muted) setMuted(false);
    const now = Date.now();
    if (now - lastVolSentAt.current >= 70) {
      commitVolume(val);
    }
  };

  const commitBrightness = async (val: number) => {
    lastBrightSentAt.current = Date.now();
    const res = await sendCommand<{ note?: string }>('media.brightness', { level: val }).catch(() => null);
    if (res?.note) setNote(res.note);
  };

  const handleBrightnessChange = (val: number) => {
    setBrightness(val);
    const now = Date.now();
    if (now - lastBrightSentAt.current >= 130) {
      commitBrightness(val);
    }
  };

  return (
    <div className="space-y-4">
      {/* Now Playing Transport */}
      <section className="ios-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="ios-section-label">Now Playing</h2>
          <span className="text-[11px] font-medium text-white/45">
            {nowPlaying?.app || 'Media Keys'}
          </span>
        </div>

        <div className="mb-5 flex items-center gap-3 rounded-[14px] bg-[#2C2C2E] p-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[#1C1C1E] text-[#FF375F]">
            <Music2 className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-semibold text-white">
              {nowPlaying?.title || 'Nothing Playing'}
            </div>
            <div className="truncate text-[12px] text-white/55">
              {nowPlaying?.artist || 'Play audio or video on your laptop'}
            </div>
          </div>
          {nowPlaying && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                nowPlaying.status === 'playing'
                  ? 'bg-[#30D158]/20 text-[#30D158]'
                  : 'bg-white/10 text-white/60'
              }`}
            >
              {nowPlaying.status}
            </span>
          )}
        </div>

        <div className="flex items-center justify-center gap-6">
          <button
            type="button"
            onClick={() => act('previous')}
            className="ios-press flex h-14 w-14 items-center justify-center rounded-full bg-[#2C2C2E] text-white"
            aria-label="Previous track"
          >
            <SkipBack className="h-6 w-6 fill-current" />
          </button>

          <button
            type="button"
            onClick={() => {
              act('play_pause');
              setNowPlaying((prev) =>
                prev ? { ...prev, status: prev.status === 'playing' ? 'paused' : 'playing' } : prev
              );
            }}
            className="ios-press flex h-18 w-18 items-center justify-center rounded-full bg-white text-black"
            aria-label="Play or pause"
          >
            {nowPlaying?.status === 'playing' ? (
              <Pause className="h-8 w-8 fill-current" />
            ) : (
              <Play className="ml-0.5 h-8 w-8 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={() => act('next')}
            className="ios-press flex h-14 w-14 items-center justify-center rounded-full bg-[#2C2C2E] text-white"
            aria-label="Next track"
          >
            <SkipForward className="h-6 w-6 fill-current" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => act('stop')}
            className="ios-press flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
          >
            <Square className="h-4 w-4 text-white/70" />
            <span>Stop</span>
          </button>
          <button
            type="button"
            onClick={() => act('fullscreen')}
            className="ios-press flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
          >
            <Maximize2 className="h-4 w-4 text-[#0A84FF]" />
            <span>Fullscreen</span>
          </button>
        </div>
      </section>

      {/* Sound & Display Sliders */}
      <section className="ios-card space-y-3.5 p-4">
        <h2 className="ios-section-label px-1">Sound &amp; Display</h2>

        <IOSControlSlider
          value={muted ? 0 : volume}
          onChange={handleVolumeChange}
          onCommit={commitVolume}
          label="Master Volume"
          valueLabel={muted ? 'Muted' : `${volume}%`}
          icon={muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          fillClassName="bg-white"
        />

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => act('volume_down')}
            className="ios-press flex min-h-[42px] items-center justify-center gap-1.5 rounded-[12px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
          >
            <Volume1 className="h-4 w-4 text-white/75" />
            <span>Vol −</span>
          </button>
          <button
            type="button"
            onClick={() => act('mute')}
            className={`ios-press flex min-h-[42px] items-center justify-center gap-1.5 rounded-[12px] text-[13px] font-semibold ${
              muted ? 'bg-[#FF453A]/20 text-[#FF453A]' : 'bg-[#2C2C2E] text-white'
            }`}
          >
            <VolumeX className="h-4 w-4" />
            <span>{muted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button
            type="button"
            onClick={() => act('volume_up')}
            className="ios-press flex min-h-[42px] items-center justify-center gap-1.5 rounded-[12px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
          >
            <Volume2 className="h-4 w-4 text-white/75" />
            <span>Vol +</span>
          </button>
        </div>

        <IOSControlSlider
          value={brightness}
          onChange={handleBrightnessChange}
          onCommit={commitBrightness}
          label="Brightness"
          valueLabel={`${brightness}%`}
          icon={<Sun className="h-5 w-5" />}
          fillClassName="bg-[#FFD60A]"
        />

        {note && <p className="text-[11px] leading-relaxed text-white/50">{note}</p>}
      </section>
    </div>
  );
};
