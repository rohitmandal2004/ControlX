import React from 'react';
import { Wifi, WifiOff, RefreshCw, Shield } from 'lucide-react';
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
    <div className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1C1E] border border-white/10 px-2.5 py-1 text-[11px] font-medium">
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isConnected ? 'bg-[#30D158]' : isBusy ? 'bg-[#FF9F0A]' : 'bg-white/30'
        }`}
      />
      {isConnected ? (
        <Wifi className="h-3 w-3 text-[#30D158]" />
      ) : isBusy ? (
        <RefreshCw className="h-3 w-3 animate-spin text-[#FF9F0A]" />
      ) : (
        <WifiOff className="h-3 w-3 text-white/40" />
      )}
      <span className={isConnected ? 'text-white' : isBusy ? 'text-[#FF9F0A]' : 'text-white/50'}>
        {isConnected ? (modeLabel || 'Connected') : state === 'reconnecting' ? 'Reconnecting' : state === 'connecting' ? 'Connecting' : 'Offline'}
      </span>
      {isConnected && (networkMode === 'tailscale' || networkMode === 'wireguard') && (
        <Shield className="h-3 w-3 text-[#0A84FF]" />
      )}
      {isConnected && latencyMs !== null && (
        <span className="font-mono-num border-l border-white/12 pl-1.5 text-white/55">{latencyMs}ms</span>
      )}
    </div>
  );
};
