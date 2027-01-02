import React from 'react';
import { RefreshCw, Shield } from 'lucide-react';
import { ConnectionState } from '../services/controlxClient';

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
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold tracking-[-0.01em] ${
        isConnected
          ? 'border-[#30D158]/25 bg-[#30D158]/10 text-white'
          : isBusy
            ? 'border-[#FF9F0A]/30 bg-[#FF9F0A]/12 text-[#FF9F0A]'
            : 'border-white/10 bg-[#1C1C1E] text-white/55'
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
      {isConnected && (networkMode === 'tailscale' || networkMode === 'wireguard') && (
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
