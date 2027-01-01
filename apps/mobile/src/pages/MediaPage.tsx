import React, { useEffect, useState } from 'react';
import {
  Play,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
  Volume1,
  Sun,
  Maximize2,
} from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';

interface MediaState {
  volume: number | null;
  muted: boolean | null;
  brightness: number | null;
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
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (connectionState !== 'connected') return;
    sendCommand<MediaState>('media.state', {})
      .then((st) => {
        if (st.volume !== null) setVolume(st.volume);
        if (st.muted !== null) setMuted(st.muted);
        if (st.brightness !== null) setBrightness(st.brightness);
      })
      .catch(() => {});
  }, [connectionState, sendCommand]);

  const act = async (action: string) => {
    haptic(12);
    const res = await sendCommand<{ muted?: boolean }>('media.action', { action }).catch(() => null);
    if (action === 'mute') {
      setMuted((m) => (res?.muted !== undefined ? res.muted : !m));
    }
  };

  const handleVolumeChange = async (val: number) => {
    setVolume(val);
    const res = await sendCommand<{ note?: string }>('media.volume', { level: val }).catch(() => null);
    if (res?.note) setNote(res.note);
  };

  const handleBrightnessChange = async (val: number) => {
    setBrightness(val);
    const res = await sendCommand<{ note?: string }>('media.brightness', { level: val }).catch(() => null);
    if (res?.note) setNote(res.note);
  };

  return (
    <div className="space-y-4">
      {/* Playback Transport */}
      <section className="surface-panel p-5">
        <h2 className="mb-4 text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">Media Transport</h2>
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => act('previous')}
            className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#181F1C] text-[#F2F5F3] active:bg-[#26322D]"
            aria-label="Previous track"
          >
            <SkipBack className="h-6 w-6" />
          </button>

          <button
            type="button"
            onClick={() => act('play_pause')}
            className="flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-500 text-[#06120D] shadow-[0_8px_24px_rgba(16,185,129,0.28)] active:bg-emerald-600"
            aria-label="Play or pause"
          >
            <Play className="h-8 w-8 fill-current" />
          </button>

          <button
            type="button"
            onClick={() => act('next')}
            className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#181F1C] text-[#F2F5F3] active:bg-[#26322D]"
            aria-label="Next track"
          >
            <SkipForward className="h-6 w-6" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => act('stop')}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#181F1C] text-xs font-semibold text-[#F2F5F3] active:bg-[#26322D]"
          >
            <Square className="h-4 w-4 text-[#9BA8A2]" />
            <span>Stop</span>
          </button>
          <button
            type="button"
            onClick={() => act('fullscreen')}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#181F1C] text-xs font-semibold text-[#F2F5F3] active:bg-[#26322D]"
          >
            <Maximize2 className="h-4 w-4 text-emerald-400" />
            <span>Fullscreen (F11)</span>
          </button>
        </div>
      </section>

      {/* Master Volume */}
      <section className="surface-panel space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F2F5F3]">
            {muted ? <VolumeX className="h-4.5 w-4.5 text-red-400" /> : <Volume2 className="h-4.5 w-4.5 text-emerald-400" />}
            <span>Volume</span>
          </div>
          <span className="font-mono-num text-sm font-semibold text-emerald-400">{muted ? 'Muted' : `${volume}%`}</span>
        </div>

        <input
          type="range"
          min="0"
          max="100"
          value={volume}
          onChange={(e) => handleVolumeChange(Number(e.target.value))}
          className="cx-slider w-full"
        />

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => act('volume_down')}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#181F1C] text-xs font-semibold text-[#F2F5F3]"
          >
            <Volume1 className="h-4 w-4" />
            <span>Vol -</span>
          </button>
          <button
            type="button"
            onClick={() => act('mute')}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
              muted
                ? 'border-red-500/40 bg-red-500/15 text-red-300'
                : 'border-white/10 bg-[#181F1C] text-[#F2F5F3]'
            }`}
          >
            <VolumeX className="h-4 w-4" />
            <span>{muted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button
            type="button"
            onClick={() => act('volume_up')}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#181F1C] text-xs font-semibold text-[#F2F5F3]"
          >
            <Volume2 className="h-4 w-4" />
            <span>Vol +</span>
          </button>
        </div>
      </section>

      {/* Display Brightness */}
      <section className="surface-panel space-y-3 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F2F5F3]">
            <Sun className="h-4.5 w-4.5 text-emerald-400" />
            <span>Display Brightness</span>
          </div>
          <span className="font-mono-num text-sm font-semibold text-emerald-400">{brightness}%</span>
        </div>

        <input
          type="range"
          min="0"
          max="100"
          value={brightness}
          onChange={(e) => handleBrightnessChange(Number(e.target.value))}
          className="cx-slider w-full"
        />

        {note && <p className="text-[11px] leading-relaxed text-[#9BA8A2]">{note}</p>}
      </section>
    </div>
  );
};
