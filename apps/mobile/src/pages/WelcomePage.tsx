import React, { useState } from 'react';
import { QrCode, Wifi, MousePointer2 } from 'lucide-react';
import { QrPairingPrefill, useControlX } from '../contexts/ControlXContext';
import { QrScannerModal } from '../components/QrScannerModal';
import { ControlXLogo } from '../components/ControlXLogo';
import { confirmPairing } from '../services/controlxClient';

const STEPS = [
  {
    icon: Wifi,
    title: '1. Join the same Wi-Fi',
    desc: 'Connect your phone and Windows laptop to the same Wi-Fi.',
  },
  {
    icon: QrCode,
    title: '2. Open ControlX on your laptop',
    desc: 'Double-click ControlX on your laptop to show the QR code.',
  },
  {
    icon: MousePointer2,
    title: '3. Scan & control instantly',
    desc: 'Use your phone as a trackpad, keyboard, media remote, or screen.',
  },
];

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Smartphone';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/Pixel/i.test(ua)) return 'Google Pixel';
  if (/SM-|Samsung/i.test(ua)) return 'Samsung Galaxy';
  if (/OnePlus/i.test(ua)) return 'OnePlus Phone';
  if (/Android/i.test(ua)) return 'Android Phone';
  return 'Smartphone';
}

export const WelcomePage: React.FC = () => {
  const { setScreen, saveAndConnect, applyQrPrefill } = useControlX();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [connectingMsg, setConnectingMsg] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const handleQrScanned = async (data: QrPairingPrefill) => {
    setScannerOpen(false);
    setScanError(null);

    if (data.host && data.pin) {
      setConnectingMsg('Connecting to your laptop...');
      try {
        const port = data.port || 8765;
        const useTls = Boolean(data.useTls);
        const res = await confirmPairing(data.host, port, useTls, data.pin, detectDeviceLabel());
        saveAndConnect({
          host: data.host,
          port,
          useTls,
          networkPreference: data.mode || 'local',
          token: res.token,
          tokenId: res.token_id,
          deviceName: res.device_name,
          laptopName: res.laptop_name,
        });
        return;
      } catch (err) {
        setConnectingMsg(null);
        setScanError(err instanceof Error ? err.message : 'Could not connect automatically. Try again or enter manually.');
      }
    }

    applyQrPrefill(data);
    setScreen('pair');
  };

  return (
    <div className="safe-pt safe-pb flex min-h-full flex-col justify-between px-6 py-8">
      <div>
        <div className="mb-8 flex items-center gap-3">
          <ControlXLogo className="h-12 w-12 shrink-0" />
          <div>
            <p className="text-[15px] font-semibold text-white">ControlX</p>
            <p className="text-[12px] text-white/50">Laptop Remote</p>
          </div>
        </div>

        <h1 className="ios-title-lg text-[30px] text-white">
          Connect to your laptop in seconds.
        </h1>
        <p className="mt-2.5 text-[15px] leading-relaxed text-white/60">
          Just scan the QR code on your computer screen — no passwords or technical setup needed.
        </p>

        <div className="ios-card mt-7 divide-y divide-white/[0.08] overflow-hidden">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="flex items-center gap-3.5 px-4 py-4">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#0A84FF]/15 text-[#0A84FF]">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[14px] font-semibold text-white">{step.title}</h2>
                  <p className="mt-0.5 text-[12px] leading-snug text-white/55">{step.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-8 space-y-3">
        {connectingMsg && (
          <div className="rounded-[12px] bg-[#0A84FF]/15 px-4 py-2.5 text-center text-[13px] font-medium text-[#64D2FF]">
            {connectingMsg}
          </div>
        )}
        {scanError && (
          <div className="rounded-[12px] bg-[#FF453A]/15 px-4 py-2.5 text-center text-[12px] text-red-200">
            {scanError}
          </div>
        )}

        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="ios-press flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-[#0A84FF] px-6 text-[16px] font-semibold text-white"
        >
          <QrCode className="h-5 w-5" />
          <span>Scan QR Code</span>
        </button>

        <button
          type="button"
          onClick={() => setScreen('pair')}
          className="ios-press flex min-h-[42px] w-full items-center justify-center text-[14px] font-medium text-[#0A84FF]"
        >
          Enter code manually
        </button>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleQrScanned}
      />
    </div>
  );
};
