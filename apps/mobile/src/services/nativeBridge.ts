export interface DiscoveredLaptop {
  hostname: string;
  lan_ip: string | null;
  tailscale_ip: string | null;
  port: number;
  version?: string;
}

interface ControlXNativeBridge {
  setKeepScreenOn?: (enabled: boolean) => void;
  discoverLaptops?: (timeoutMs: number) => string;
}

declare global {
  interface Window {
    ControlXNative?: ControlXNativeBridge;
  }
}

export function hasNativeAndroidBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.ControlXNative);
}

export function setNativeKeepScreenOn(enabled: boolean): void {
  try {
    window.ControlXNative?.setKeepScreenOn?.(enabled);
  } catch {
    // ignore outside Android APK
  }
}

export async function discoverLaptopsOnLan(timeoutMs = 950): Promise<DiscoveredLaptop[]> {
  if (typeof window === 'undefined' || !window.ControlXNative?.discoverLaptops) {
    return [];
  }
  return new Promise((resolve) => {
    window.setTimeout(() => {
      try {
        const raw = window.ControlXNative!.discoverLaptops!(timeoutMs);
        const parsed = JSON.parse(raw) as DiscoveredLaptop[];
        resolve(Array.isArray(parsed) ? parsed : []);
      } catch {
        resolve([]);
      }
    }, 0);
  });
}
