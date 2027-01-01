import React, { useEffect, useState } from 'react';
import { Wifi, Shield, CheckCircle2, AlertCircle, Loader2, ChevronLeft, Lock, QrCode } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { AgentDiagnostics, confirmPairing, fetchDiagnostics } from '../services/controlxClient';
import { IOSSwitch } from '../components/IOSControls';

function detectSmartphoneName(): string {
  if (typeof navigator === 'undefined') return 'Smartphone';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Pixel/i.test(ua)) return 'Google Pixel';
  if (/SM-|Samsung/i.test(ua)) return 'Samsung Galaxy';
  if (/OnePlus/i.test(ua)) return 'OnePlus Phone';
  if (/Android/i.test(ua)) return 'Android Phone';
  return 'Smartphone';
}

export const PairingPage: React.FC = () => {
  const { setScreen, saveAndConnect, connectionConfig, qrPrefill } = useControlX();

  const defaultHost =
    qrPrefill?.host ||
    connectionConfig?.host ||
    (typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : '192.168.1.100');
  const defaultPort =
    qrPrefill?.port ||
    connectionConfig?.port ||
    (typeof window !== 'undefined' && window.location.port && window.location.port !== '5173'
      ? Number(window.location.port)
      : 8765);

  const [mode, setMode] = useState<'local' | 'remote'>(
    qrPrefill?.mode || connectionConfig?.networkPreference || 'local'
  );
  const [host, setHost] = useState(defaultHost);
  const [port, setPort] = useState(String(defaultPort));
  const [useTls, setUseTls] = useState(
    qrPrefill?.useTls ??
      connectionConfig?.useTls ??
      (typeof window !== 'undefined' && window.location.protocol === 'https:')
  );
  const [pin, setPin] = useState(qrPrefill?.pin || '');
  const [deviceName, setDeviceName] = useState(connectionConfig?.deviceName || detectSmartphoneName());

  const [checking, setChecking] = useState(false);
  const [diagnostics, setDiagnostics] = useState<AgentDiagnostics | null>(null);
  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!host) return;
    let cancelled = false;
    setChecking(true);
    fetchDiagnostics(host, Number(port) || 8765, useTls)
      .then((diag) => {
        if (!cancelled) {
          setDiagnostics(diag);
          setError(null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTestConnection = async () => {
    setChecking(true);
    setError(null);
    setDiagnostics(null);
    try {
      const diag = await fetchDiagnostics(host, Number(port) || 8765, useTls);
      setDiagnostics(diag);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach ControlX Agent.');
    } finally {
      setChecking(false);
    }
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(pin.trim())) {
      setError('Enter the 6-digit pairing PIN displayed on your Windows laptop.');
      return;
    }
    setPairing(true);
    setError(null);
    try {
      const portNum = Number(port) || 8765;
      const res = await confirmPairing(host, portNum, useTls, pin.trim(), deviceName.trim() || 'Smartphone');
      saveAndConnect({
        host: host.trim(),
        port: portNum,
        useTls,
        networkPreference: mode,
        token: res.token,
        tokenId: res.token_id,
        deviceName: res.device_name,
        laptopName: res.laptop_name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing failed.');
    } finally {
      setPairing(false);
    }
  };

  return (
    <div className="safe-pt safe-pb min-h-full px-5 py-6">
      <div className="mb-5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setScreen(connectionConfig ? 'dashboard' : 'welcome')}
          className="ios-press inline-flex min-h-[44px] items-center gap-0.5 text-[15px] font-medium text-[#0A84FF]"
        >
          <ChevronLeft className="h-5 w-5" />
          <span>Back</span>
        </button>
        <span className="text-[13px] font-semibold text-white/55">Pair Device</span>
      </div>

      <div className="space-y-5">
        <div>
          <h1 className="ios-title-lg text-[28px] text-white">Pair Laptop</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-white/55">
            {qrPrefill?.pin
              ? 'QR code detected — tap Pair & Connect below to link this phone.'
              : 'Enter the 6-digit PIN shown on your Windows ControlX Hub.'}
          </p>
        </div>

        {qrPrefill?.pin && (
          <div className="flex items-center gap-3 rounded-[14px] border border-[#30D158]/30 bg-[#30D158]/12 px-4 py-3 text-[13px] text-emerald-100">
            <QrCode className="h-5 w-5 shrink-0 text-[#30D158]" />
            <span>QR ready — tap <strong>Pair &amp; Connect</strong> below.</span>
          </div>
        )}

        {/* Native iOS Segmented Control */}
        <div className="grid grid-cols-2 rounded-[10px] bg-[#1C1C1E] p-[3px]">
          {(
            [
              { id: 'local', label: 'Local Wi-Fi', icon: Wifi },
              { id: 'remote', label: 'Tailscale / WG', icon: Shield },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-[8px] text-[13px] font-semibold transition-colors ${
                  active ? 'bg-[#3A3A3C] text-white' : 'text-white/55'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handlePair} className="space-y-4">
          <div className="ios-card space-y-4 p-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="ios-section-label mb-1.5 block">
                  {mode === 'local' ? 'Laptop IP' : 'Tailscale / VPN Host'}
                </label>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder={mode === 'local' ? '192.168.1.42' : '100.88.12.34'}
                  className="font-mono-num min-h-[44px] w-full rounded-[12px] bg-[#2C2C2E] px-3.5 text-[15px] text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
                  required
                />
              </div>
              <div>
                <label className="ios-section-label mb-1.5 block">Port</label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="font-mono-num min-h-[44px] w-full rounded-[12px] bg-[#2C2C2E] px-3 text-[15px] text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.08] pt-3.5">
              <div>
                <div className="text-[14px] font-medium text-white">HTTPS / WSS (TLS)</div>
                <div className="text-[11px] text-white/45">Enable for Tailscale HTTPS</div>
              </div>
              <IOSSwitch checked={useTls} onChange={setUseTls} ariaLabel="Use TLS" />
            </div>

            <button
              type="button"
              onClick={handleTestConnection}
              disabled={checking}
              className="ios-press flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#2C2C2E] text-[13px] font-semibold text-white"
            >
              {checking ? <Loader2 className="h-4 w-4 animate-spin text-[#0A84FF]" /> : null}
              <span>{checking ? 'Checking...' : 'Test Reachability'}</span>
            </button>

            {diagnostics && (
              <div className="rounded-[12px] border border-[#30D158]/30 bg-[#30D158]/10 p-3 text-xs text-emerald-100">
                <div className="flex items-center gap-2 font-semibold text-[#30D158]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Found {diagnostics.hostname}</span>
                </div>
                <div className="font-mono-num mt-1 space-y-0.5 text-[11px] text-white/70">
                  <div>Mode: {diagnostics.client_network_mode}</div>
                  {diagnostics.interfaces.primary_lan_ip && <div>LAN: {diagnostics.interfaces.primary_lan_ip}</div>}
                  {diagnostics.interfaces.primary_tailscale_ip && (
                    <div>Tailscale: {diagnostics.interfaces.primary_tailscale_ip}</div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="ios-card space-y-4 p-4">
            <div>
              <label className="ios-section-label mb-1.5 block">Device Name</label>
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                maxLength={64}
                placeholder="iPhone / Android"
                className="min-h-[44px] w-full rounded-[12px] bg-[#2C2C2E] px-3.5 text-[15px] text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
                required
              />
            </div>

            <div>
              <label className="ios-section-label mb-1.5 block">6-Digit Pairing PIN</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="font-mono-num min-h-[56px] w-full rounded-[14px] bg-[#2C2C2E] px-4 text-center text-[26px] font-bold tracking-[0.4em] text-[#0A84FF] outline-none focus:ring-2 focus:ring-[#0A84FF]"
                required
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-[14px] border border-[#FF453A]/30 bg-[#FF453A]/15 p-3.5 text-xs text-red-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF453A]" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={pairing}
            className="ios-press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#0A84FF] px-6 text-[16px] font-semibold text-white disabled:opacity-55"
          >
            {pairing ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Lock className="h-4.5 w-4.5" />}
            <span>{pairing ? 'Verifying PIN...' : 'Pair & Connect'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
