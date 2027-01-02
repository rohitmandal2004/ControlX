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
import { renderAppBrandIcon } from '../components/BrandIcons';
import { hasNativeAndroidBridge, setNativeVolumeKeysEnabled } from '../services/nativeBridge';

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
  const isNativeAndroid = hasNativeAndroidBridge();

  useEffect(() => {
    if (!isNativeAndroid) return;
    setNativeVolumeKeysEnabled(true);
    const onHwVolume = (ev: Event) => {
      const dir = (ev as CustomEvent<'up' | 'down'>).detail;
      haptic(10);
      sendCommand('media.action', { action: dir === 'up' ? 'volume_up' : 'volume_down' })
        .then(() =>
          sendCommand<MediaState>('media.state', {}).then((st) => {
            if (st.volume !== null) setVolume(st.volume);
            if (st.muted !== null) setMuted(st.muted);
          })
        )
        .catch(() => {});
    };
    window.addEventListener('controlx-hw-volume', onHwVolume);
    return () => {
      window.removeEventListener('controlx-hw-volume', onHwVolume);
      setNativeVolumeKeysEnabled(false);
    };
  }, [isNativeAndroid, haptic, sendCommand]);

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
      {/* Now Playing Transport — Apple Music Lock Screen Craft */}
      <section className="ios-card-elevated p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="ios-section-label">Now Playing</h2>
          <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-white/55">
            {nowPlaying?.app || 'Media Keys'}
          </span>
        </div>

        <div className="mb-6 flex items-center gap-3.5 rounded-[18px] border border-white/[0.08] bg-gradient-to-b from-white/[0.08] to-white/[0.03] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[13px] bg-gradient-to-br from-[#2C2C32] to-[#1A1A1E] border border-white/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]">
            {nowPlaying?.app ? renderAppBrandIcon(nowPlaying.app, 'h-6 w-6') : <Music2 className="h-5 w-5 text-[#FF375F]" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold tracking-[-0.015em] text-white">
              {nowPlaying?.title || 'Nothing Playing'}
            </div>
            <div className="mt-0.5 truncate text-[12.5px] text-white/55">
              {nowPlaying?.artist || 'Play audio or video on your laptop'}
            </div>
          </div>
          {nowPlaying && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-semibold capitalize ${
                nowPlaying.status === 'playing'
                  ? 'bg-[#30D158]/16 text-[#30D158]'
                  : 'bg-white/10 text-white/60'
              }`}
            >
              {nowPlaying.status === 'playing' && (
                <span className="ios-eq" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              )}
              <span>{nowPlaying.status}</span>
            </span>
          )}
        </div>

        <div className="flex items-center justify-center gap-7">
          <button
            type="button"
            onClick={() => act('previous')}
            className="ios-press-strong flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.08] text-white"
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
            className="ios-press-strong flex h-[74px] w-[74px] items-center justify-center rounded-full bg-white text-black shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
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
            className="ios-press-strong flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.08] text-white"
            aria-label="Next track"
          >
            <SkipForward className="h-6 w-6 fill-current" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => act('stop')}
            className="ios-glass-pill ios-press flex min-h-[44px] items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold text-white"
          >
            <Square className="h-4 w-4 text-white/65" />
            <span>Stop</span>
          </button>
          <button
            type="button"
            onClick={() => act('fullscreen')}
            className="ios-glass-pill ios-press flex min-h-[44px] items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold text-white"
          >
            <Maximize2 className="h-4 w-4 text-[#0A84FF]" />
            <span>Fullscreen</span>
          </button>
        </div>
      </section>

      {/* Sound & Display Control Center Sliders */}
      <section className="ios-card space-y-3.5 p-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="ios-section-label">Sound &amp; Display</h2>
          {isNativeAndroid && (
            <span className="text-[11px] font-semibold text-[#0A84FF]">Phone Vol Keys Active</span>
          )}
        </div>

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
            className="ios-press flex min-h-[44px] items-center justify-center gap-1.5 rounded-[13px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
          >
            <Volume1 className="h-4 w-4 text-white/75" />
            <span>Vol −</span>
          </button>
          <button
            type="button"
            onClick={() => act('mute')}
            className={`ios-press flex min-h-[44px] items-center justify-center gap-1.5 rounded-[13px] text-[13px] font-semibold ${
              muted ? 'bg-[#FF453A]/20 text-[#FF453A]' : 'bg-[#2C2C2E] text-white'
            }`}
          >
            <VolumeX className="h-4 w-4" />
            <span>{muted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button
            type="button"
            onClick={() => act('volume_up')}
            className="ios-press flex min-h-[44px] items-center justify-center gap-1.5 rounded-[13px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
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

        {note && <p className="px-1 text-[11.5px] leading-relaxed text-white/50">{note}</p>}
      </section>
    </div>
  );
};
