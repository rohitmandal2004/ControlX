import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Wifi, MousePointer2, Monitor, ArrowRight } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';

const FEATURES = [
  {
    icon: MousePointer2,
    title: 'Precision Input',
    desc: 'Smooth multi-touch trackpad, full keyboard, shortcuts, and presentation laser.',
  },
  {
    icon: Wifi,
    title: 'Local & Remote Mesh',
    desc: 'Works over local Wi-Fi or across networks via private Tailscale / WireGuard.',
  },
  {
    icon: Monitor,
    title: 'WebRTC Remote View',
    desc: 'Optional low-latency screen stream with multi-monitor switching and direct touch.',
  },
  {
    icon: ShieldCheck,
    title: 'Zero-Trust Security',
    desc: 'One-time pairing PIN, SHA-256 hashed tokens, replay guard, and allowlisted controls.',
  },
];

export const WelcomePage: React.FC = () => {
  const { setScreen } = useControlX();

  return (
    <div className="safe-pt safe-pb flex min-h-full flex-col justify-between px-6 py-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/40 bg-[#111614]">
            <span className="h-3.5 w-3.5 rounded-full bg-emerald-400" />
          </div>
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] text-emerald-400 uppercase">ControlX</p>
            <p className="text-xs text-[#9BA8A2]">Wireless Laptop Remote System</p>
          </div>
        </div>

        <h1 className="text-3xl font-semibold tracking-tight text-[#F2F5F3]">
          Complete control of your Windows laptop, right from your hand.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#9BA8A2]">
          Pair securely with your Windows 10/11 ControlX Agent in seconds. Control cursor, keyboard,
          media, presentations, system telemetry, and live screen over local Wi-Fi or Tailscale.
        </p>

        <div className="mt-8 space-y-3">
          {FEATURES.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <motion.div
                key={feat.title}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 * (idx + 1), duration: 0.35 }}
                className="surface-elevated flex items-start gap-3.5 p-4"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#F2F5F3]">{feat.title}</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#9BA8A2]">{feat.desc}</p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </motion.div>

      <div className="mt-8 space-y-3">
        <button
          type="button"
          onClick={() => setScreen('pair')}
          className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 text-sm font-semibold text-[#06120D] transition-colors hover:bg-emerald-400 active:bg-emerald-600"
        >
          <span>Pair with Windows Laptop</span>
          <ArrowRight className="h-4 w-4" />
        </button>
        <p className="text-center text-[11px] text-[#64726C]">
          Requires ControlX Agent running on your Windows 10/11 laptop.
        </p>
      </div>
    </div>
  );
};
