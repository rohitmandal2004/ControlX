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
          ? 'Local Wi-Fi'
          : networkMode === 'remote'
            ? 'Remote'
            : null;

  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#181F1C] px-3 py-1.5 text-xs font-medium">
      <span
        className={`h-2 w-2 rounded-full ${
          isConnected
            ? 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.8)]'
            : isBusy
              ? 'animate-pulse bg-amber-400'
              : 'bg-zinc-500'
        }`}
      />
      {isConnected ? (
        <Wifi className="h-3.5 w-3.5 text-emerald-400" />
      ) : isBusy ? (
        <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-400" />
      ) : (
        <WifiOff className="h-3.5 w-3.5 text-zinc-400" />
      )}
      <span className={isConnected ? 'text-emerald-300' : isBusy ? 'text-amber-300' : 'text-zinc-400'}>
        {isConnected ? 'Connected' : state === 'reconnecting' ? 'Reconnecting' : state === 'connecting' ? 'Connecting' : 'Offline'}
      </span>
      {isConnected && modeLabel && (
        <span className="inline-flex items-center gap-1 border-l border-white/10 pl-2 text-[#9BA8A2]">
          {networkMode === 'tailscale' || networkMode === 'wireguard' ? (
            <Shield className="h-3 w-3 text-emerald-400" />
          ) : null}
          {modeLabel}
        </span>
      )}
      {isConnected && latencyMs !== null && (
        <span className="font-mono-num border-l border-white/10 pl-2 text-[#9BA8A2]">{latencyMs}ms</span>
      )}
    </div>
  );
};
