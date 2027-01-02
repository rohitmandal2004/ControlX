import React, { useState } from 'react';
import { QrCode, Wifi, MousePointer2 } from 'lucide-react';
import { QrPairingPrefill, useControlX } from '../contexts/ControlXContext';
import { QrScannerModal } from '../components/QrScannerModal';
import { ControlXLogo } from '../components/ControlXLogo';
import {
  collectEndpointsList,
  confirmPairingWithFailover,
  endpointsFromAgentInfo,
  formatEndpointSpec,
  mergeCandidateHosts,
  parseEndpointSpec,
} from '../services/controlxClient';

const STEPS = [
  {
    icon: Wifi,
    iconBg: 'bg-[#0A84FF]',
    title: 'Join the same Wi-Fi',
    desc: 'Connect your phone and Windows laptop to the same network.',
  },
  {
    icon: QrCode,
    iconBg: 'bg-[#5E5CE6]',
    title: 'Open Click-It on your laptop',
    desc: 'Launch Click-It on your laptop to display your pairing QR code.',
  },
  {
    icon: MousePointer2,
    iconBg: 'bg-[#30D158]',
    title: 'Scan & control immediately',
    desc: 'Trackpad, keyboard, media, clipboard, files, and live display.',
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
        const primary = parseEndpointSpec(data.host, port, useTls) || {
          host: data.host,
          port,
          useTls,
          mode: data.mode || 'local',
        };
        const candidates = collectEndpointsList(primary, data.alternateHosts || []);
        const { response: res, endpoint } = await confirmPairingWithFailover(
          candidates,
          data.pin,
          detectDeviceLabel()
        );
        const primarySpec = formatEndpointSpec(endpoint);
        const alternateHosts = mergeCandidateHosts(
          primarySpec,
          [
            ...(data.alternateHosts || []),
            formatEndpointSpec(primary),
            ...endpointsFromAgentInfo(res.endpoints, endpoint.port, endpoint.useTls),
          ],
          endpoint.port,
          endpoint.useTls
        );
        saveAndConnect({
          host: endpoint.host,
          port: endpoint.port,
          useTls: endpoint.useTls,
          networkPreference: endpoint.mode || data.mode || 'local',
          token: res.token,
          tokenId: res.token_id,
          deviceName: res.device_name,
          laptopName: res.laptop_name,
          alternateHosts,
        });
        return;
      } catch (err) {
        setConnectingMsg(null);
        setScanError(
          err instanceof Error ? err.message : 'Could not connect automatically. Try again or enter manually.'
        );
      }
    }

    applyQrPrefill(data);
    setScreen('pair');
  };

  return (
    <div className="safe-pt safe-pb flex min-h-full flex-col justify-between px-6 py-9">
      <div>
        {/* Flagship Apple-style App Icon Hero */}
        <div className="mb-8 flex flex-col items-start">
          <div className="mb-6 flex items-center gap-4">
            <ControlXLogo className="h-[88px] w-[88px] shrink-0 drop-shadow-[0_14px_30px_rgba(0,0,0,0.68)]" />
            <div>
              <div className="font-brand-italic pr-1 text-[34px] leading-tight text-white">
                Click-It
              </div>
              <div className="mt-1 text-[13px] font-medium text-white/55">
                Control Your Laptop Remotely
              </div>
            </div>
          </div>

          <h1 className="ios-title-xl text-[32px] text-white">
            Connect to your laptop in seconds.
          </h1>
          <p className="mt-2.5 text-[15px] leading-[1.45] text-white/58">
            Scan the QR code on your computer screen — instant, encrypted, and local to your network.
          </p>
        </div>

        {/* Native iOS Inset Grouped Feature Card */}
        <div className="ios-card overflow-hidden">
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="flex items-center gap-3.5 px-4">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-white shadow-[inset_0_0.5px_0_rgba(255,255,255,0.28)] ${step.iconBg}`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </div>
                <div
                  className={`min-w-0 flex-1 py-4 ${
                    index < STEPS.length - 1 ? 'border-b border-white/[0.08]' : ''
                  }`}
                >
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-white">
                    {step.title}
                  </h2>
                  <p className="mt-0.5 text-[13px] leading-snug text-white/55">{step.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-8 space-y-2.5">
        {connectingMsg && (
          <div className="rounded-[14px] border border-[#0A84FF]/25 bg-[#0A84FF]/14 px-4 py-2.5 text-center text-[13px] font-medium text-[#64D2FF]">
            {connectingMsg}
          </div>
        )}
        {scanError && (
          <div className="rounded-[14px] border border-[#FF453A]/25 bg-[#FF453A]/14 px-4 py-2.5 text-center text-[12.5px] text-red-200">
            {scanError}
          </div>
        )}

        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="ios-btn-primary ios-press flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-full px-6 text-[16px] font-semibold tracking-[-0.015em]"
        >
          <QrCode className="h-5 w-5" />
          <span>Scan QR Code</span>
        </button>

        <button
          type="button"
          onClick={() => setScreen('pair')}
          className="ios-press flex min-h-[44px] w-full items-center justify-center rounded-[14px] text-[15px] font-medium text-[#0A84FF]"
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
