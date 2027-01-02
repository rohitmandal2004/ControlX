import React from 'react';
import { RefreshCw, Shield } from 'lucide-react';
import { ConnectionState } from '../services/controlxClient';
import { TailscaleLogo } from './BrandIcons';

interface StatusBadgeProps {
  state: ConnectionState;
  latencyMs: number | null;
  networkMode?: string | null;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ state, latencyMs, networkMode }) => {
  const isConnected = state === 'connected';
  const isBusy = state === 'connecting' || state === 'reconnecting';

  const modeLabel =
    networkMode === 'tailscale'
      ? 'Tailscale'
      : networkMode === 'wireguard'
        ? 'WireGuard'
        : networkMode === 'local'
          ? 'Wi-Fi'
          : networkMode === 'remote'
            ? 'Remote'
            : null;

  return (
    <div
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold tracking-[-0.01em] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] ${
        isConnected
          ? 'border-[#30D158]/30 bg-gradient-to-b from-[#30D158]/16 to-[#30D158]/8 text-white'
          : isBusy
            ? 'border-[#FF9F0A]/30 bg-[#FF9F0A]/12 text-[#FF9F0A]'
            : 'border-white/12 bg-white/[0.06] text-white/55'
      }`}
    >
      {isBusy ? (
        <RefreshCw className="h-3 w-3 animate-spin text-[#FF9F0A]" />
      ) : (
        <span
          className={`h-2 w-2 rounded-full ${
            isConnected ? 'bg-[#30D158]' : 'bg-white/30'
          }`}
        />
      )}
      <span>
        {isConnected
          ? modeLabel || 'Live'
          : state === 'reconnecting'
            ? 'Reconnecting'
            : state === 'connecting'
              ? 'Connecting'
              : 'Offline'}
      </span>
      {isConnected && networkMode === 'tailscale' && (
        <TailscaleLogo className="h-3.5 w-3.5 text-[#64D2FF]" />
      )}
      {isConnected && networkMode === 'wireguard' && (
        <Shield className="h-3 w-3 text-[#0A84FF]" />
      )}
      {isConnected && latencyMs !== null && (
        <span className="font-mono-num border-l border-white/15 pl-1.5 text-[11px] font-medium text-white/65">
          {latencyMs}ms
        </span>
      )}
    </div>
  );
};
