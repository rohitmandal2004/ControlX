import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { X, Camera, AlertCircle, RefreshCw } from 'lucide-react';
import { QrPairingPrefill } from '../contexts/ControlXContext';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScanned: (data: QrPairingPrefill) => void;
}

export function parseControlXQr(raw: string): QrPairingPrefill | null {
  const text = raw.trim();
  if (!text) return null;

  try {
    const url = new URL(text);
    const params = url.searchParams;
    const host = params.get('host')?.trim() || url.hostname;
    const portRaw = params.get('port') || url.port || (url.protocol === 'https:' ? '443' : '8765');
    const pin = params.get('pin')?.replace(/\D/g, '').slice(0, 6);
    const tlsRaw = params.get('tls');
    const modeRaw = params.get('mode');
    const remoteRaw = params.get('remote')?.trim();
    const lanRaw = params.get('lan')?.trim();

    if (!host) return null;
    const portNum = Number(portRaw);
    const resolvedHost = host;
    const alternateHosts = [remoteRaw, lanRaw].filter(
      (v): v is string => Boolean(v && v !== resolvedHost && v !== url.origin)
    );
    return {
      host: resolvedHost,
      port: Number.isFinite(portNum) && portNum > 0 ? portNum : 8765,
      pin: pin && pin.length === 6 ? pin : undefined,
      useTls: tlsRaw === '1' ? true : tlsRaw === '0' ? false : url.protocol === 'https:',
      mode: modeRaw === 'remote' ? 'remote' : 'local',
      alternateHosts: alternateHosts.length > 0 ? alternateHosts : undefined,
    };
  } catch {
    // Support JSON QR payload fallback
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      if (typeof obj.host === 'string' && obj.host.trim()) {
        return {
          host: obj.host.trim(),
          port: typeof obj.port === 'number' ? obj.port : 8765,
          pin: typeof obj.pin === 'string' ? obj.pin.replace(/\D/g, '').slice(0, 6) : undefined,
          useTls: Boolean(obj.useTls ?? obj.tls),
          mode: obj.mode === 'remote' ? 'remote' : 'local',
        };
      }
    } catch {
      return null;
    }
    return null;
  }
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({ open, onClose, onScanned }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const handledRef = useRef(false);

  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  // Let Android Back button close the QR scanner modal cleanly
  useEffect(() => {
    if (!open) return;
    window.__controlxCloseModal = () => {
      onClose();
      return true;
    };
    return () => {
      window.__controlxCloseModal = null;
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    handledRef.current = false;
    setStatus('starting');
    setErrorMsg(null);

    let cancelled = false;

    const stopCamera = () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatus('error');
        setErrorMsg(
          'Camera access requires the installed Click-It Android app or an HTTPS connection. You can also enter the IP and 6-digit PIN manually.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStatus('scanning');

        const canvas = canvasRef.current || document.createElement('canvas');
        canvasRef.current = canvas;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        timerRef.current = window.setInterval(() => {
          if (handledRef.current || !video || video.readyState < 2 || !ctx) return;
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          if (!vw || !vh) return;

          const targetW = Math.min(vw, 640);
          const scale = targetW / vw;
          const targetH = Math.round(vh * scale);

          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }

          ctx.drawImage(video, 0, 0, targetW, targetH);
          const imgData = ctx.getImageData(0, 0, targetW, targetH);
          const code = jsQR(imgData.data, targetW, targetH, {
            inversionAttempts: 'dontInvert',
          });

          if (code && code.data) {
            const parsed = parseControlXQr(code.data);
            if (parsed) {
              handledRef.current = true;
              if (navigator.vibrate) {
                try {
                  navigator.vibrate([15, 30, 15]);
                } catch {
                  // ignore
                }
              }
              stopCamera();
              onScanned(parsed);
            }
          }
        }, 120);
      } catch (err) {
        if (cancelled) return;
        setStatus('error');
        const msg = err instanceof Error ? err.message : '';
        if (/permission|denied|notallowed/i.test(msg)) {
          setErrorMsg('Camera permission was denied. Please allow Camera access for Click-It and tap Retry.');
        } else {
          setErrorMsg(msg || 'Unable to start camera. Check camera permissions or enter the PIN manually.');
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, retryTick, onScanned]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      {/* Top Bar */}
      <div className="safe-pt z-20 flex items-center justify-between bg-black/75 px-4 pb-3">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <Camera className="h-4.5 w-4.5 text-[#0A84FF]" />
          <span>Scan Laptop QR Code</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ios-press flex h-9 w-9 items-center justify-center rounded-full bg-[#2C2C2E] text-white"
          aria-label="Close scanner"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Camera Viewport */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="h-full w-full object-cover"
        />

        {/* Minimal Apple-Style Viewfinder Reticle */}
        {status !== 'error' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div className="relative h-64 w-64">
              <span className="absolute top-0 left-0 h-9 w-9 rounded-tl-2xl border-t-[3px] border-l-[3px] border-white" />
              <span className="absolute top-0 right-0 h-9 w-9 rounded-tr-2xl border-t-[3px] border-r-[3px] border-white" />
              <span className="absolute bottom-0 left-0 h-9 w-9 rounded-bl-2xl border-b-[3px] border-l-[3px] border-white" />
              <span className="absolute right-0 bottom-0 h-9 w-9 rounded-br-2xl border-r-[3px] border-b-[3px] border-white" />
            </div>
            <p className="mt-6 rounded-full bg-black/70 px-4 py-2 text-[13px] font-medium text-white">
              {status === 'starting' ? 'Opening camera...' : 'Point at the QR code on your Windows laptop'}
            </p>
          </div>
        )}

        {/* Error Fallback */}
        {status === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/95 px-6 text-center">
            <div className="ios-card w-full max-w-sm space-y-4 p-5">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#FF453A]/15 text-[#FF453A]">
                <AlertCircle className="h-6 w-6" />
              </div>
              <div className="text-[16px] font-semibold text-white">Camera Unavailable</div>
              <p className="text-[13px] leading-relaxed text-white/60">{errorMsg}</p>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="ios-press inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="ios-press min-h-[44px] rounded-[12px] bg-[#0A84FF] text-[13px] font-semibold text-white"
                >
                  Enter Manually
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
