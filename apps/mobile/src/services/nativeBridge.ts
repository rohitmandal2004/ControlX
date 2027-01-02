export interface DiscoveredLaptop {
  hostname: string;
  lan_ip: string | null;
  lan_ips?: string[];
  tailscale_ip: string | null;
  wireguard_ip?: string | null;
  public_url?: string | null;
  use_tls?: boolean;
  port: number;
  version?: string;
}

interface ControlXNativeBridge {
  setKeepScreenOn?: (enabled: boolean) => void;
  setVolumeKeysEnabled?: (enabled: boolean) => void;
  setLandscapeMode?: (landscape: boolean) => void;
  finishApp?: () => void;
  downloadFile?: (url: string, filename: string, token: string) => boolean;
  sendWakeOnLan?: (macAddress: string) => boolean;
  discoverLaptops?: (timeoutMs: number) => string;
}

declare global {
  interface Window {
    ControlXNative?: ControlXNativeBridge;
    __controlxHandleBack?: () => boolean;
    __controlxCloseModal?: (() => boolean) | null;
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

export function setNativeVolumeKeysEnabled(enabled: boolean): void {
  try {
    window.ControlXNative?.setVolumeKeysEnabled?.(enabled);
  } catch {
    // ignore outside Android APK
  }
}

export function setNativeLandscapeMode(landscape: boolean): void {
  try {
    window.ControlXNative?.setLandscapeMode?.(landscape);
  } catch {
    // ignore outside Android APK
  }
}

export function nativeDownloadFile(url: string, filename: string, token: string): boolean {
  try {
    return Boolean(window.ControlXNative?.downloadFile?.(url, filename, token));
  } catch {
    return false;
  }
}

export function sendNativeWakeOnLan(macAddress: string): boolean {
  try {
    return Boolean(window.ControlXNative?.sendWakeOnLan?.(macAddress));
  } catch {
    return false;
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
