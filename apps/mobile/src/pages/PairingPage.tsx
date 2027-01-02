import React, { useEffect, useState } from 'react';
import {
  Wifi,
  Shield,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronLeft,
  Lock,
  QrCode,
  Camera,
  Radar,
} from 'lucide-react';
import { QrPairingPrefill, useControlX } from '../contexts/ControlXContext';
import {
  AgentDiagnostics,
  collectEndpointsList,
  confirmPairingWithFailover,
  endpointsFromAgentInfo,
  fetchDiagnostics,
  formatEndpointSpec,
  mergeCandidateHosts,
  parseEndpointSpec,
} from '../services/controlxClient';
import { IOSSegmentedControl, IOSSwitch } from '../components/IOSControls';
import { QrScannerModal } from '../components/QrScannerModal';
import { ControlXLogo } from '../components/ControlXLogo';
import { DiscoveredLaptop, discoverLaptopsOnLan, hasNativeAndroidBridge } from '../services/nativeBridge';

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

  const browserHost =
    typeof window !== 'undefined' &&
    window.location.hostname &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
      ? window.location.hostname
      : '';

  const defaultHost = qrPrefill?.host || connectionConfig?.host || browserHost || '';
  const defaultPort =
    qrPrefill?.port ||
    connectionConfig?.port ||
    (typeof window !== 'undefined' &&
    browserHost &&
    window.location.port &&
    window.location.port !== '5173'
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
      (typeof window !== 'undefined' && browserHost ? window.location.protocol === 'https:' : false)
  );
  const [pin, setPin] = useState(qrPrefill?.pin || '');
  const [deviceName, setDeviceName] = useState(connectionConfig?.deviceName || detectSmartphoneName());

  const [scannerOpen, setScannerOpen] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredLaptop[]>([]);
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

  const performPair = async (
    targetHost: string,
    targetPort: number,
    targetTls: boolean,
    targetPin: string,
    targetMode: 'local' | 'remote',
    extraAlts?: string[]
  ) => {
    setPairing(true);
    setError(null);
    try {
      const primary = parseEndpointSpec(targetHost, targetPort, targetTls) || {
        host: targetHost.trim(),
        port: targetPort,
        useTls: targetTls,
        mode: targetMode,
      };
      const allAlts = [...(extraAlts || []), ...(qrPrefill?.alternateHosts || [])];
      const candidates = collectEndpointsList(primary, allAlts);
      const { response: res, endpoint } = await confirmPairingWithFailover(
        candidates,
        targetPin,
        deviceName.trim() || 'Smartphone'
      );
      const primarySpec = formatEndpointSpec(endpoint);
      const alternateHosts = mergeCandidateHosts(
        primarySpec,
        [
          ...allAlts,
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
        networkPreference: endpoint.mode || targetMode,
        token: res.token,
        tokenId: res.token_id,
        deviceName: res.device_name,
        laptopName: res.laptop_name,
        alternateHosts,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing failed.');
    } finally {
      setPairing(false);
    }
  };

  const handleQrScanned = async (data: QrPairingPrefill) => {
    setScannerOpen(false);
    const nextHost = data.host || host;
    const nextPort = data.port || Number(port) || 8765;
    const nextTls = data.useTls ?? false;
    const nextMode = data.mode || 'local';
    const nextPin = data.pin || '';

    setHost(nextHost);
    setPort(String(nextPort));
    setUseTls(nextTls);
    setMode(nextMode);
    if (nextPin) setPin(nextPin);

    if (nextHost && /^\d{6}$/.test(nextPin)) {
      await performPair(nextHost, nextPort, nextTls, nextPin, nextMode, data.alternateHosts);
    } else if (nextHost) {
      setChecking(true);
      fetchDiagnostics(nextHost, nextPort, nextTls)
        .then((diag) => setDiagnostics(diag))
        .catch(() => {})
        .finally(() => setChecking(false));
    }
  };

  const handleDiscoverLan = async () => {
    setDiscovering(true);
    setError(null);
    try {
      const list = await discoverLaptopsOnLan(1100);
      setDiscovered(list);
      if (list.length === 0) {
        setError('No laptops found automatically on this Wi-Fi. Scan the QR code or enter the IP manually.');
      }
    } finally {
      setDiscovering(false);
    }
  };

  const handleTestConnection = async () => {
    if (!host.trim()) {
      setError('Enter your laptop IP address or scan the QR code.');
      return;
    }
    setChecking(true);
    setError(null);
    setDiagnostics(null);
    try {
      const diag = await fetchDiagnostics(host, Number(port) || 8765, useTls);
      setDiagnostics(diag);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Click-It Agent.');
    } finally {
      setChecking(false);
    }
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim()) {
      setError('Enter your laptop IP address or scan the QR code.');
      return;
    }
    if (!/^\d{6}$/.test(pin.trim())) {
      setError('Enter the 6-digit pairing PIN displayed on your Windows laptop.');
      return;
    }
    await performPair(host.trim(), Number(port) || 8765, useTls, pin.trim(), mode);
  };

  return (
    <div className="safe-pt safe-pb min-h-full px-5 py-6">
      {/* Native iOS Top Navigation */}
      <div className="mb-5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setScreen(connectionConfig ? 'dashboard' : 'welcome')}
          className="ios-press -ml-1.5 inline-flex min-h-[44px] items-center gap-0.5 text-[16px] font-medium text-[#0A84FF]"
        >
          <ChevronLeft className="h-5 w-5" />
          <span>Back</span>
        </button>
        <div className="flex items-center gap-2.5">
          <ControlXLogo className="h-9 w-9" />
          <span className="font-display text-[16px] font-bold tracking-[-0.02em] text-white/85">Click-It</span>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <h1 className="ios-title-lg text-[30px] text-white">Pair Laptop</h1>
          <p className="mt-1 text-[14px] leading-relaxed text-white/55">
            Scan the QR code from your Click-It Laptop Hub or enter the IP and 6-digit PIN.
          </p>
        </div>

        {/* Primary Scan QR Button */}
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="ios-btn-primary ios-press flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-[15px] px-4 text-[15px] font-semibold"
          >
            <Camera className="h-5 w-5" />
            <span>Scan QR Code</span>
          </button>
          {hasNativeAndroidBridge() && (
            <button
              type="button"
              onClick={handleDiscoverLan}
              disabled={discovering}
              className="ios-card ios-press inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-[15px] px-4 text-[13.5px] font-semibold text-white"
            >
              {discovering ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0A84FF]" />
              ) : (
                <Radar className="h-4 w-4 text-[#0A84FF]" />
              )}
              <span>Find</span>
            </button>
          )}
        </div>

        {discovered.length > 0 && (
          <div className="ios-card divide-y divide-white/[0.08] overflow-hidden">
            {discovered.map((item) => (
              <button
                key={`${item.hostname}_${item.lan_ip}`}
                type="button"
                onClick={() => {
                  if (item.lan_ip) {
                    setHost(item.lan_ip);
                    setPort(String(item.port || 8765));
                    setMode('local');
                    setUseTls(false);
                  }
                }}
                className="ios-press flex w-full items-center justify-between px-4 py-3.5 text-left"
              >
                <div>
                  <div className="text-[15px] font-semibold text-white">{item.hostname}</div>
                  <div className="font-mono-num text-[12px] text-white/50">
                    {item.lan_ip}:{item.port}
                  </div>
                </div>
                <span className="rounded-full bg-[#0A84FF]/15 px-3 py-1 text-[12px] font-semibold text-[#0A84FF]">
                  Select
                </span>
              </button>
            ))}
          </div>
        )}

        {qrPrefill?.pin && (
          <div className="flex items-center gap-3 rounded-[16px] border border-[#30D158]/30 bg-[#30D158]/12 px-4 py-3 text-[13px] text-emerald-100">
            <QrCode className="h-5 w-5 shrink-0 text-[#30D158]" />
            <span>
              QR ready — tap <strong>Pair &amp; Connect</strong> below.
            </span>
          </div>
        )}

        {/* Native iOS Segmented Control */}
        <IOSSegmentedControl
          value={mode}
          onChange={setMode}
          options={[
            { id: 'local', label: 'Local Wi-Fi', icon: <Wifi className="h-3.5 w-3.5" /> },
            { id: 'remote', label: 'Remote / 4G-5G', icon: <Shield className="h-3.5 w-3.5" /> },
          ]}
        />

        <form onSubmit={handlePair} className="space-y-4">
          <div className="ios-card space-y-4 p-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="ios-section-label mb-1.5 block">
                  {mode === 'local' ? 'Laptop IP' : 'Remote URL / Tailscale Host'}
                </label>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (/^https?:\/\//i.test(val.trim())) {
                      const parsed = parseEndpointSpec(val.trim(), Number(port) || 8765, useTls);
                      if (parsed) {
                        setHost(parsed.host);
                        setPort(String(parsed.port));
                        setUseTls(parsed.useTls);
                        setMode(parsed.mode || 'remote');
                        return;
                      }
                    }
                    setHost(val);
                  }}
                  placeholder={mode === 'local' ? '192.168.1.42' : 'xxx.trycloudflare.com'}
                  className="font-mono-num min-h-[44px] w-full rounded-[12px] border border-white/[0.06] bg-[#262629] px-3.5 text-[15px] text-white outline-none placeholder:text-white/30 focus:border-[#0A84FF] focus:ring-2 focus:ring-[#0A84FF]/35"
                  required
                />
              </div>
              <div>
                <label className="ios-section-label mb-1.5 block">Port</label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="font-mono-num min-h-[44px] w-full rounded-[12px] border border-white/[0.06] bg-[#262629] px-3 text-[15px] text-white outline-none focus:border-[#0A84FF] focus:ring-2 focus:ring-[#0A84FF]/35"
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.08] pt-3.5">
              <div>
                <div className="text-[14.5px] font-medium text-white">HTTPS / WSS (TLS)</div>
                <div className="text-[12px] text-white/45">Enable for Tailscale HTTPS</div>
              </div>
              <IOSSwitch checked={useTls} onChange={setUseTls} ariaLabel="Use TLS" />
            </div>

            <button
              type="button"
              onClick={handleTestConnection}
              disabled={checking}
              className="ios-press flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#2C2C2E] text-[13.5px] font-semibold text-white"
            >
              {checking ? <Loader2 className="h-4 w-4 animate-spin text-[#0A84FF]" /> : null}
              <span>{checking ? 'Checking...' : 'Test Reachability'}</span>
            </button>

            {diagnostics && (
              <div className="rounded-[14px] border border-[#30D158]/28 bg-[#30D158]/10 p-3 text-xs text-emerald-100">
                <div className="flex items-center gap-2 font-semibold text-[#30D158]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Found {diagnostics.hostname}</span>
                </div>
                <div className="font-mono-num mt-1 space-y-0.5 text-[11px] text-white/70">
                  <div>Mode: {diagnostics.client_network_mode}</div>
                  {diagnostics.interfaces.primary_lan_ip && (
                    <div>LAN: {diagnostics.interfaces.primary_lan_ip}</div>
                  )}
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
                className="min-h-[44px] w-full rounded-[12px] border border-white/[0.06] bg-[#262629] px-3.5 text-[15px] text-white outline-none placeholder:text-white/30 focus:border-[#0A84FF] focus:ring-2 focus:ring-[#0A84FF]/35"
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
                className="font-mono-num min-h-[58px] w-full rounded-[14px] border border-white/[0.08] bg-[#262629] px-4 text-center text-[28px] font-bold tracking-[0.42em] text-[#0A84FF] outline-none placeholder:text-white/18 focus:border-[#0A84FF] focus:ring-2 focus:ring-[#0A84FF]/35"
                required
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-[14px] border border-[#FF453A]/30 bg-[#FF453A]/14 p-3.5 text-[12.5px] text-red-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF453A]" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={pairing}
            className="ios-card ios-press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[15px] px-6 text-[15.5px] font-semibold text-white disabled:opacity-55"
          >
            {pairing ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin text-[#0A84FF]" />
            ) : (
              <Lock className="h-4 w-4 text-[#0A84FF]" />
            )}
            <span>{pairing ? 'Verifying PIN...' : 'Pair & Connect'}</span>
          </button>
        </form>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleQrScanned}
      />
    </div>
  );
};
