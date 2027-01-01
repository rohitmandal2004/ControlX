import React from 'react';
import { ShieldCheck, Wifi, MousePointer2, Monitor, ArrowRight } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';

const FEATURES = [
  {
    icon: MousePointer2,
    title: 'Trackpad & Keyboard',
    desc: 'Multi-touch cursor, scroll, drag, live native typing, and custom shortcuts.',
  },
  {
    icon: Wifi,
    title: 'Local Wi-Fi & Tailscale',
    desc: 'Instant LAN connection or private encrypted control across networks.',
  },
  {
    icon: Monitor,
    title: 'Remote Display',
    desc: 'Low-latency WebRTC screen view with monitor switching and touch input.',
  },
  {
    icon: ShieldCheck,
    title: 'One-Time PIN Security',
    desc: 'QR pairing, SHA-256 hashed tokens, replay guard, and instant revocation.',
  },
];

export const WelcomePage: React.FC = () => {
  const { setScreen } = useControlX();

  return (
    <div className="safe-pt safe-pb flex min-h-full flex-col justify-between px-6 py-8">
      <div>
        <div className="mb-7 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-[#1C1C1E] border border-white/10">
            <span className="h-3.5 w-3.5 rounded-full bg-[#0A84FF]" />
          </div>
          <div>
            <p className="text-[14px] font-semibold text-white">ControlX</p>
            <p className="text-[12px] text-white/50">Windows Laptop Remote</p>
          </div>
        </div>

        <h1 className="ios-title-lg text-[30px] text-white">
          Control your laptop directly from your phone.
        </h1>
        <p className="mt-2.5 text-[15px] leading-relaxed text-white/60">
          Scan the QR code from your Windows ControlX Hub to link this device over Wi-Fi or Tailscale.
        </p>

        <div className="ios-card mt-7 divide-y divide-white/[0.08] overflow-hidden">
          {FEATURES.map((feat) => {
            const Icon = feat.icon;
            return (
              <div key={feat.title} className="flex items-center gap-3.5 px-4 py-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#0A84FF]/15 text-[#0A84FF]">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[14px] font-semibold text-white">{feat.title}</h2>
                  <p className="mt-0.5 text-[12px] leading-snug text-white/55">{feat.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-8 space-y-3">
        <button
          type="button"
          onClick={() => setScreen('pair')}
          className="ios-press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#0A84FF] px-6 text-[16px] font-semibold text-white"
        >
          <span>Pair Laptop</span>
          <ArrowRight className="h-4.5 w-4.5" />
        </button>
        <p className="text-center text-[11px] text-white/40">
          Requires ControlX running on your Windows 10/11 laptop.
        </p>
      </div>
    </div>
  );
};
