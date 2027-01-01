import { useEffect } from 'react';
import { setNativeKeepScreenOn } from '../services/nativeBridge';

export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      setNativeKeepScreenOn(false);
      return;
    }

    setNativeKeepScreenOn(true);
    let wakeLock: { release: () => Promise<void> } | null = null;
    let disposed = false;

    const acquire = async () => {
      if (disposed) return;
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Optional on browsers without Screen Wake Lock support
      }
    };

    acquire();

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setNativeKeepScreenOn(true);
        acquire();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      setNativeKeepScreenOn(false);
      if (wakeLock) {
        wakeLock.release().catch(() => {});
      }
    };
  }, [enabled]);
}
