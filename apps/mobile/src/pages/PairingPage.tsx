import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Wifi, Shield, CheckCircle2, AlertCircle, Loader2, ArrowLeft, Lock } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { AgentDiagnostics, confirmPairing, fetchDiagnostics } from '../services/controlxClient';

export const PairingPage: React.FC = () => {
  const { setScreen, saveAndConnect, connectionConfig } = useControlX();

  const defaultHost =
    connectionConfig?.host ||
    (typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : '192.168.1.100');
  const defaultPort =
    connectionConfig?.port ||
    (typeof window !== 'undefined' && window.location.port && window.location.port !== '5173'
      ? Number(window.location.port)
      : 8765);

  const [mode, setMode] = useState<'local' | 'remote'>(connectionConfig?.networkPreference || 'local');
  const [host, setHost] = useState(defaultHost);
  const [port, setPort] = useState(String(defaultPort));
  const [useTls, setUseTls] = useState(
    connectionConfig?.useTls ?? (typeof window !== 'undefined' && window.location.protocol === 'https:')
  );
  const [pin, setPin] = useState('');
  const [deviceName, setDeviceName] = useState(connectionConfig?.deviceName || 'Android Phone');

  const [checking, setChecking] = useState(false);
  const [diagnostics, setDiagnostics] = useState<AgentDiagnostics | null>(null);
  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      const res = await confirmPairing(host, portNum, useTls, pin.trim(), deviceName.trim() || 'Android Device');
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
      <div className="mb-6 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setScreen(connectionConfig ? 'dashboard' : 'welcome')}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-sm text-[#9BA8A2] hover:text-[#F2F5F3]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>
        <span className="text-xs font-medium text-[#9BA8A2]">Secure Pairing</span>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="space-y-5"
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#F2F5F3]">Pair Laptop</h1>
          <p className="mt-1 text-xs leading-relaxed text-[#9BA8A2]">
            Choose your network mode and enter the one-time 6-digit PIN from your Windows ControlX tray.
          </p>
        </div>

        {/* Network Mode Selector */}
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/[0.08] bg-[#111614] p-1.5">
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors ${
              mode === 'local' ? 'bg-emerald-500/15 text-emerald-400' : 'text-[#9BA8A2]'
            }`}
          >
            <Wifi className="h-4 w-4" />
            <span>Local Wi-Fi</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('remote')}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors ${
              mode === 'remote' ? 'bg-emerald-500/15 text-emerald-400' : 'text-[#9BA8A2]'
            }`}
          >
            <Shield className="h-4 w-4" />
            <span>Tailscale / WG</span>
          </button>
        </div>

        <form onSubmit={handlePair} className="space-y-4">
          <div className="surface-panel space-y-4 p-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#9BA8A2] uppercase">
                  {mode === 'local' ? 'Laptop LAN IP' : 'Tailscale / WG IP or Host'}
                </label>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder={mode === 'local' ? '192.168.1.42' : '100.88.12.34'}
                  className="font-mono-num min-h-[46px] w-full rounded-xl border border-white/10 bg-[#0A0D0C] px-3.5 text-sm text-[#F2F5F3] outline-none focus:border-emerald-500"
                  required
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#9BA8A2] uppercase">
                  Port
                </label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="font-mono-num min-h-[46px] w-full rounded-xl border border-white/10 bg-[#0A0D0C] px-3 text-sm text-[#F2F5F3] outline-none focus:border-emerald-500"
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-[#9BA8A2]">
                <input
                  type="checkbox"
                  checked={useTls}
                  onChange={(e) => setUseTls(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-500"
                />
                <span>Use HTTPS / WSS (TLS)</span>
              </label>
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={checking}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#181F1C] px-3 text-xs font-medium text-[#F2F5F3] hover:border-emerald-500/40"
              >
                {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>Test Reachability</span>
              </button>
            </div>

            {diagnostics && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>Found {diagnostics.hostname}</span>
                </div>
                <div className="font-mono-num mt-1.5 space-y-0.5 text-[11px] text-emerald-200/80">
                  <div>Mode: {diagnostics.client_network_mode}</div>
                  {diagnostics.interfaces.primary_lan_ip && <div>LAN: {diagnostics.interfaces.primary_lan_ip}</div>}
                  {diagnostics.interfaces.primary_tailscale_ip && (
                    <div>Tailscale: {diagnostics.interfaces.primary_tailscale_ip}</div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="surface-panel space-y-4 p-4">
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#9BA8A2] uppercase">
                Device Name
              </label>
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                maxLength={64}
                placeholder="Pixel 9 Pro"
                className="min-h-[46px] w-full rounded-xl border border-white/10 bg-[#0A0D0C] px-3.5 text-sm text-[#F2F5F3] outline-none focus:border-emerald-500"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#9BA8A2] uppercase">
                One-Time 6-Digit Pairing PIN
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="font-mono-num min-h-[54px] w-full rounded-xl border border-white/10 bg-[#0A0D0C] px-4 text-center text-2xl font-semibold tracking-[0.45em] text-emerald-400 outline-none focus:border-emerald-500"
                required
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={pairing}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 text-sm font-semibold text-[#06120D] transition-colors hover:bg-emerald-400 disabled:opacity-60"
          >
            {pairing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
            <span>{pairing ? 'Verifying PIN...' : 'Pair & Connect'}</span>
          </button>
        </form>
      </motion.div>
    </div>
  );
};
