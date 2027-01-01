import { useCallback } from 'react';

export function useHaptics(enabled: boolean) {
  return useCallback(
    (pattern: number | number[] = 12) => {
      if (!enabled) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(pattern);
        } catch {
          // ignore unsupported devices
        }
      }
    },
    [enabled]
  );
}
